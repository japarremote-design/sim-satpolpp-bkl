import { useEffect, useMemo, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeExcelFile from 'write-excel-file/browser';
import { useApp } from '../ctx.js';
import { call, getTtd, forgetTtd, uploadFile } from '../api.js';
import { dataUrlToBytes } from '../lib/stamp.js';
import { Modal, PilihPegawai, Field, Progress, SignPad } from '../components.jsx';
import { prosesTtd } from '../lib/ttd.js';

const KOLOM = ['nip', 'nama', 'pangkat', 'golongan', 'jabatan', 'unit_kerja', 'nip_atasan'];
const KOSONG = { nip: '', nama: '', pangkat: '', golongan: '', jabatan: '', unit_kerja: '', nip_atasan: '' };

export default function Pegawai() {
  const { pegawai, reloadPegawai, notify, user, pegawaiByNip } = useApp();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [ttdFor, setTtdFor] = useState(null);
  const [imp, setImp] = useState(null);

  const list = useMemo(() => {
    const s = q.toLowerCase().trim();
    return pegawai.filter((p) => !s || (p.nama + ' ' + p.nip + ' ' + p.jabatan).toLowerCase().includes(s));
  }, [q, pegawai]);

  const hapus = async (p) => {
    if (!confirm(`Hapus ${p.nama} (${p.nip})?\n\nPegawai dipindah ke Sampah dan akun loginnya dinonaktifkan. Masih bisa dipulihkan.`)) return;
    try { await call('pegawai.delete', { nip: p.nip }); notify('Pegawai dihapus'); reloadPegawai(); } catch (e) { notify(e.message, 'err'); }
  };

  const template = async () => {
    const head = KOLOM.map((k) => ({ value: k, fontWeight: 'bold' }));
    const contoh = ['198302212025211078', 'MOH. SIDIK', '', '', 'OPERATOR LAYANAN OPERASIONAL', 'Seksi Operasi dan Pengendalian', '197608312006041014']
      .map((v) => ({ value: v, type: String }));
    const blob = await writeExcelFile([head, contoh], { columns: KOLOM.map((k) => ({ width: k === 'nama' || k === 'jabatan' || k === 'unit_kerja' ? 35 : 22 })) }).toBlob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'template_pegawai.xlsx'; a.click();
  };

  const bacaExcel = async (file) => {
    try {
      const rows = await readSheet(file);
      const head = (rows[0] || []).map((h) => String(h || '').trim().toLowerCase().replace(/\s+/g, '_'));
      if (!head.includes('nip') || !head.includes('nama')) throw new Error('Baris pertama harus berisi judul kolom, minimal "nip" dan "nama". Pakai template.');
      const errors = [];
      const data = rows.slice(1).filter((r) => r.some((c) => c != null && String(c).trim())).map((r, i) => {
        const o = {};
        head.forEach((h, c) => { if (KOLOM.includes(h)) o[h] = r[c]; });
        ['nip', 'nip_atasan'].forEach((k) => {
          if (typeof o[k] === 'number') errors.push(`Baris ${i + 2}: ${k} tersimpan sebagai angka (digit terakhir bisa rusak). Ubah kolom jadi format Teks.`);
          o[k] = String(o[k] ?? '').replace(/\D/g, '');
        });
        KOLOM.forEach((k) => (o[k] = String(o[k] ?? '').trim()));
        if (!o.nip || !o.nama) errors.push(`Baris ${i + 2}: NIP / nama kosong`);
        return o;
      });
      setImp({ data, errors });
    } catch (e) { notify(e.message, 'err'); }
  };

  const kirimImpor = async () => {
    try {
      const r = await call('pegawai.import', { rows: imp.data });
      notify(`Impor selesai: ${r.baru} baru, ${r.ubah} diperbarui`);
      setImp(null); reloadPegawai();
    } catch (e) { notify(e.message, 'err'); }
  };

  const tanpaTtd = pegawai.filter((p) => !p.ada_ttd).length;

  return (
    <section>
      <div className="head">
        <h2>Data Pegawai</h2>
        <p className="muted">{pegawai.length} pegawai · {tanpaTtd} belum punya TTD</p>
      </div>
      <div className="toolbar">
        <input className="grow" placeholder="Cari nama / NIP / jabatan…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" onClick={() => setEdit({ ...KOSONG, _baru: true })}>+ Tambah</button>
        <label className="btn">Impor Excel<input type="file" hidden accept=".xlsx" onChange={(e) => { e.target.files[0] && bacaExcel(e.target.files[0]); e.target.value = ''; }} /></label>
        <button onClick={template}>Unduh template</button>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>NIP</th><th>Nama</th><th>Jabatan</th><th>Atasan langsung</th><th>TTD</th><th></th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.nip}>
                <td className="mono">{p.nip}</td>
                <td><b>{p.nama}</b><div className="muted small">{[p.pangkat, p.golongan].filter(Boolean).join(' / ')}</div></td>
                <td className="small">{p.jabatan}<div className="muted">{p.unit_kerja}</div></td>
                <td className="small">{pegawaiByNip(p.nip_atasan)?.nama || (p.nip_atasan ? <span className="muted">{p.nip_atasan}</span> : '—')}</td>
                <td>{p.ada_ttd ? <span className="tag ok">Ada</span> : <span className="tag warn">Belum</span>}</td>
                <td className="actions">
                  <button className="sm" onClick={() => setTtdFor(p)}>TTD</button>
                  <button className="sm" onClick={() => setEdit({ ...p, _old: p.nip })}>Ubah</button>
                  {user.role === 'admin' && <button className="sm danger" onClick={() => hapus(p)}>Hapus</button>}
                </td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan="6" className="muted center pad">Belum ada data. Klik "Impor Excel" atau "+ Tambah".</td></tr>}
          </tbody>
        </table>
      </div>

      {edit && <FormPegawai init={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadPegawai(); }} />}
      {ttdFor && <FormTtd p={ttdFor} onClose={() => setTtdFor(null)} onSaved={() => { setTtdFor(null); reloadPegawai(); }} />}
      {imp && (
        <Modal title={`Impor ${imp.data.length} pegawai`} onClose={() => setImp(null)} wide>
          {imp.errors.length > 0 && <div className="alert err">{imp.errors.slice(0, 8).map((e, i) => <div key={i}>{e}</div>)}{imp.errors.length > 8 && <div>…dan {imp.errors.length - 8} lagi</div>}</div>}
          <div className="table-wrap short"><table><thead><tr>{KOLOM.map((k) => <th key={k}>{k}</th>)}</tr></thead>
            <tbody>{imp.data.slice(0, 50).map((r, i) => <tr key={i}>{KOLOM.map((k) => <td key={k} className="small">{r[k]}</td>)}</tr>)}</tbody></table></div>
          <p className="muted small">NIP yang sudah ada akan diperbarui; gambar TTD tidak berubah.</p>
          <div className="row end"><button onClick={() => setImp(null)}>Batal</button><button className="primary" disabled={imp.errors.length > 0} onClick={kirimImpor}>Simpan semua</button></div>
        </Modal>
      )}
    </section>
  );
}

function FormPegawai({ init, onClose, onSaved }) {
  const { notify } = useApp();
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      await call('pegawai.save', { pegawai: f, oldNip: init._old });
      notify('Data pegawai tersimpan'); onSaved();
    } catch (x) { notify(x.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={init._baru ? 'Tambah pegawai' : 'Ubah pegawai'} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label="NIP / NI PPPK *"><input value={f.nip} onChange={set('nip')} inputMode="numeric" required /></Field>
        <Field label="Nama lengkap + gelar *"><input value={f.nama} onChange={set('nama')} required /></Field>
        <Field label="Pangkat"><input value={f.pangkat} onChange={set('pangkat')} placeholder="Penata Muda Tk. I" /></Field>
        <Field label="Golongan"><input value={f.golongan} onChange={set('golongan')} placeholder="III/b" /></Field>
        <Field label="Jabatan"><input value={f.jabatan} onChange={set('jabatan')} /></Field>
        <Field label="Unit kerja"><input value={f.unit_kerja} onChange={set('unit_kerja')} /></Field>
        <div className="span2"><Field label="Atasan langsung"><PilihPegawai value={f.nip_atasan} exclude={f.nip} onChange={(v) => setF({ ...f, nip_atasan: v })} /></Field></div>
        <div className="span2 row end"><button type="button" onClick={onClose}>Batal</button><button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>
      </form>
    </Modal>
  );
}

export function FormTtd({ p, onClose, onSaved }) {
  const { notify, user } = useApp();
  const [lama, setLama] = useState(undefined);
  const [file, setFile] = useState(null);
  const [ambang, setAmbang] = useState(185);
  const [hasil, setHasil] = useState(null);
  const [busy, setBusy] = useState(0);
  const [gambar, setGambar] = useState(false);

  useEffect(() => {
    if (p.ada_ttd) getTtd([p.nip]).then((m) => setLama(m[p.nip])).catch(() => setLama(null));
    else setLama(null);
  }, [p]);

  const proses = async (fl = file, a = ambang) => {
    if (!fl) return;
    try { setHasil(await prosesTtd(fl, { ambang: a })); } catch (e) { setHasil(null); notify(e.message, 'err'); }
  };
  const simpan = async () => {
    setBusy(1);
    try {
      const file_id = await uploadFile(dataUrlToBytes(hasil), { name: `ttd_${p.nip}.png`, mime: 'image/png', kind: 'ttd', owner_nip: p.nip });
      await call('ttd.save', { nip: p.nip, file_id });
      forgetTtd(p.nip); notify('TTD tersimpan'); onSaved();
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(0); }
  };
  const hapus = async () => {
    if (!confirm('Hapus gambar TTD ' + p.nama + '?')) return;
    try { await call('ttd.delete', { nip: p.nip }); forgetTtd(p.nip); notify('TTD dihapus'); onSaved(); } catch (e) { notify(e.message, 'err'); }
  };

  return (
    <Modal title={'Tanda tangan — ' + p.nama} onClose={onClose}>
      <div className="ttd-grid">
        <div>
          <div className="muted small">TTD tersimpan</div>
          <div className="ttd-box">{lama === undefined ? <span className="muted">Memuat…</span> : lama ? <img src={lama} alt="" /> : <span className="muted">Belum ada</span>}</div>
          {lama && user.role === 'admin' && <button className="sm danger" onClick={hapus}>Hapus TTD</button>}
        </div>
        <div>
          <div className="muted small">TTD baru</div>
          <div className="ttd-box checker">{hasil ? <img src={hasil} alt="" /> : <span className="muted">Gambar atau pilih foto TTD</span>}</div>
        </div>
      </div>
      {gambar ? <SignPad onDone={(d) => { setHasil(d); setFile(null); setGambar(false); }} onCancel={() => setGambar(false)} /> : (
        <div className="grid2">
          <button type="button" className="block" onClick={() => setGambar(true)}>✍️ Tanda tangan langsung di layar</button>
          <label className="btn block">📷 Foto / scan TTD di kertas
            <input type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files[0]; setFile(f); proses(f); e.target.value = ''; }} />
          </label>
        </div>
      )}
      {file && (
        <Field label={`Kepekaan pembersih latar: ${ambang}`} hint="Geser ke kiri kalau latar masih kotor, ke kanan kalau goresan TTD hilang.">
          <input type="range" min="120" max="235" value={ambang} onChange={(e) => setAmbang(+e.target.value)} onPointerUp={() => proses(file, ambang)} onKeyUp={() => proses(file, ambang)} />
        </Field>
      )}
      <Progress value={busy} max={busy ? 1 : 0} label="Mengunggah…" />
      <div className="row end"><button onClick={onClose}>Tutup</button><button className="primary" disabled={!hasil || busy} onClick={simpan}>Simpan TTD</button></div>
    </Modal>
  );
}
