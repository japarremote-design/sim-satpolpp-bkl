import { useCallback, useEffect, useState } from 'react';
import JSZip from 'jszip';
import writeExcelFile from 'write-excel-file/browser';
import { useApp } from '../ctx.js';
import { call, getFileBytes } from '../api.js';
import { Progress } from '../components.jsx';
import { downloadBlob, fmtSize } from '../lib/files.js';
import { namaBulan } from '../lib/laporan.js';

const KIND = { ttd: 'Tanda tangan', dokumen: 'Arsip dokumen', lampiran: 'Lampiran e-Kinerja', bukti: 'Laporan bukti dukung' };
const safe = (s) => String(s || '').replace(/[^\w.\- ]/g, '_').replace(/\s+/g, '_').slice(0, 60);

function Bar({ v, max, label }) {
  const pct = max ? Math.min(100, (v / max) * 100) : 0;
  return (
    <div className="meter">
      <div className="meter-h"><span>{label}</span><b>{pct.toFixed(1)}%</b></div>
      <div className="meter-b"><div style={{ width: pct + '%' }} className={pct > 80 ? 'hi' : pct > 60 ? 'mid' : ''} /></div>
    </div>
  );
}

export default function Penyimpanan() {
  const { notify } = useApp();
  const [u, setU] = useState(null);
  const load = useCallback(() => { setU(null); call('storage.usage').then(setU).catch((e) => notify(e.message, 'err')); }, [notify]);
  useEffect(() => { load(); }, [load]);
  const c = u?.cloudinary;

  return (
    <section>
      <div className="head">
        <h2>Penyimpanan</h2>
        <p className="muted">Pantau jatah gratis Cloudinary & D1, lalu arsipkan dan bersihkan lampiran lama supaya tetap gratis.</p>
      </div>
      <div className="grid2 top">
        <div className="card form">
          <div className="row between"><h3>Pemakaian</h3><button className="sm" onClick={load}>Muat ulang</button></div>
          {!u && <div className="muted">Memuat…</div>}
          {u && (
            <>
              {c?.credits ? (
                <Bar v={c.credits.usage} max={c.credits.limit} label={`Cloudinary: ${(+c.credits.usage).toFixed(2)} dari ${c.credits.limit} kredit/bulan`} />
              ) : (
                <div className="alert err small">Data Cloudinary tidak terbaca{u.cloudinaryError ? `: ${u.cloudinaryError}` : ''}</div>
              )}
              {c && <div className="muted small">Penyimpanan {fmtSize(c.storage || 0)} · bandwidth {fmtSize(c.bandwidth || 0)} · {c.objects ?? '-'} file · paket {c.plan || '-'}</div>}
              {u.d1Bytes != null && <Bar v={u.d1Bytes} max={u.d1Limit} label={`Database D1: ${fmtSize(u.d1Bytes)} dari 500 MB`} />}
              <table className="mini">
                <tbody>
                  {u.files.map((f) => <tr key={f.kind}><td>{KIND[f.kind] || f.kind}</td><td>{f.jumlah} file</td><td>{fmtSize(f.bytes)}</td></tr>)}
                  {!u.files.length && <tr><td className="muted">Belum ada file</td></tr>}
                </tbody>
              </table>
              <p className="muted small">1 kredit Cloudinary ≈ 1 GB penyimpanan atau 1 GB unduhan. Jika mendekati penuh: arsipkan & bersihkan lampiran lama (di samping), atau ganti ke akun Cloudinary baru.</p>
            </>
          )}
        </div>
        <Arsip onDone={load} />
      </div>
    </section>
  );
}

function Arsip({ onDone }) {
  const { notify } = useApp();
  const d = new Date(); d.setMonth(d.getMonth() - 3);
  const [bulan, setBulan] = useState(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  const [data, setData] = useState(null);
  const [prog, setProg] = useState(null);
  const [terunduh, setTerunduh] = useState(false);

  const siapkan = async () => {
    setData(null); setTerunduh(false);
    try { setData(await call('arsip.list', { bulan })); } catch (e) { notify(e.message, 'err'); }
  };
  const total = data ? data.lampiran.reduce((s, l) => s + (l.bytes || 0), 0) : 0;

  const unduh = async () => {
    try {
      const zip = new JSZip();
      const head = ['Tanggal', 'NIP', 'Nama', 'Kegiatan Tugas Jabatan', 'Uraian', 'Output', 'Volume', 'Satuan', 'Jam', 'Keterangan', 'Status', 'Catatan atasan'];
      const rows = data.jurnal.map((j) => [j.tanggal, j.nip, j.nama, j.kegiatan, j.uraian, j.output, Number(j.volume) || 0, j.satuan, Number(j.jam) || 0, j.keterangan, j.status, j.catatan]
        .map((v) => ({ value: v ?? '', type: typeof v === 'number' ? Number : String })));
      zip.file(`jurnal_${bulan}.xlsx`, await writeExcelFile([head.map((v) => ({ value: v, fontWeight: 'bold' })), ...rows]).toBlob());
      for (let i = 0; i < data.lampiran.length; i++) {
        const l = data.lampiran[i];
        setProg({ v: i + 1, m: data.lampiran.length, l: `Mengunduh ${i + 1} / ${data.lampiran.length}` });
        const ext = (l.name.split('.').pop() || 'bin').toLowerCase();
        zip.file(`${safe(l.nip + '_' + l.nama)}/${l.tanggal}_${l.jenis}_${l.file_id}.${ext}`, await getFileBytes(l.file_id));
      }
      setProg({ v: 1, m: 1, l: 'Membuat ZIP…' });
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `Arsip_E-Kinerja_${bulan}.zip`, 'application/zip');
      setTerunduh(true);
      notify('ZIP terunduh. Pastikan file tersimpan sebelum menghapus dari Cloudinary.');
    } catch (e) { notify(e.message, 'err'); } finally { setProg(null); }
  };

  const bersihkan = async () => {
    if (!confirm(`Hapus ${data.lampiran.length} lampiran ${namaBulan(bulan)} dari Cloudinary?\n\nData teks jurnal, laporan & link bukti dukung TETAP ada. Lampiran hanya tersisa di ZIP yang sudah diunduh.`)) return;
    const ids = data.lampiran.map((l) => l.file_id);
    let n = 0;
    try {
      for (let i = 0; i < ids.length; i += 90) {
        setProg({ v: Math.min(i + 90, ids.length), m: ids.length, l: 'Menghapus…' });
        n += (await call('arsip.purge', { bulan, file_ids: ids.slice(i, i + 90) })).dihapus;
      }
      notify(`${n} lampiran dihapus dari Cloudinary`);
      setData(null); onDone();
    } catch (e) { notify(e.message, 'err'); } finally { setProg(null); }
  };

  return (
    <div className="card form">
      <h3>Arsip & bersihkan lampiran</h3>
      <p className="muted small">Per bulan: unduh ZIP (Excel jurnal + semua SPT & foto, dikelompokkan per pegawai), lalu hapus lampirannya dari Cloudinary. Disarankan untuk bulan yang laporannya sudah selesai dinilai.</p>
      <div className="row">
        <input type="month" value={bulan} onChange={(e) => { setBulan(e.target.value); setData(null); }} style={{ width: 170 }} />
        <button onClick={siapkan} disabled={!bulan || !!prog}>Periksa</button>
      </div>
      {data && (
        <div className="alert">
          {namaBulan(bulan)}: <b>{data.jurnal.length}</b> kegiatan, <b>{data.lampiran.length}</b> lampiran ({fmtSize(total)}).
        </div>
      )}
      {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}
      {data && (
        <div className="row">
          <button className="primary" disabled={!!prog || !data.jurnal.length} onClick={unduh}>1. Unduh ZIP arsip</button>
          <button className="danger" disabled={!!prog || !terunduh || !data.lampiran.length} onClick={bersihkan}>2. Hapus lampiran dari Cloudinary</button>
        </div>
      )}
      {data && !terunduh && data.lampiran.length > 0 && <small className="muted">Tombol hapus aktif setelah ZIP diunduh.</small>}
    </div>
  );
}
