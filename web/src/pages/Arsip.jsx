import { useCallback, useEffect, useState } from 'react';
import { useApp, JENIS_DOKUMEN } from '../ctx.js';
import { call, getFileBytes, simpanDokumen, MAX_UPLOAD } from '../api.js';
import { Modal, PilihPegawai, Field, Progress } from '../components.jsx';
import { downloadBlob, openBlob, fmtSize, mimeOf } from '../lib/files.js';
import { todayISO, tanggalPanjang } from '../lib/terbilang.js';

export default function Arsip() {
  const { notify, user, openStamp } = useApp();
  const staff = user.role === 'admin' || user.role === 'operator';
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [jenis, setJenis] = useState('');
  const [nip, setNip] = useState('');
  const [up, setUp] = useState(false);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setList(null);
    try { setList(await call('dokumen.list', { q, jenis, nip })); } catch (e) { notify(e.message, 'err'); setList([]); }
  }, [q, jenis, nip, notify]);
  useEffect(() => { const t = setTimeout(load, 350); return () => clearTimeout(t); }, [load]);

  const ambil = async (d) => {
    setBusyId(d.id);
    try { return await getFileBytes(d.file_id); }
    finally { setBusyId(''); }
  };
  const aksi = (fn) => async (d) => { try { await fn(d); } catch (e) { notify(e.message, 'err'); } };
  const lihat = aksi(async (d) => openBlob(await ambil(d), d.mime));
  const unduh = aksi(async (d) => downloadBlob(await ambil(d), d.file_name, d.mime));
  const ttd = aksi(async (d) => openStamp({ bytes: await ambil(d), meta: d }));
  const hapus = aksi(async (d) => {
    if (!confirm(`Hapus "${d.judul}"?\n\nDokumen dipindah ke Sampah dan masih bisa dipulihkan.`)) return;
    await call('dokumen.delete', { id: d.id }); notify('Dokumen dihapus'); load();
  });

  return (
    <section>
      <div className="head">
        <h2>{staff ? 'Arsip Dokumen' : 'Dokumen Saya'}</h2>
        <p className="muted">{staff ? 'Cari per nama / NIP, lalu lihat, unduh, atau tempel TTD.' : 'Dokumen kepegawaian atas nama Anda (SK, surat, dll.).'}</p>
      </div>
      <div className="toolbar">
        <input className="grow" placeholder="Cari judul, nama, NIP, keterangan…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={jenis} onChange={(e) => setJenis(e.target.value)}>
          <option value="">Semua jenis</option>
          {JENIS_DOKUMEN.map((j) => <option key={j}>{j}</option>)}
        </select>
        {staff && <div className="picker-w"><PilihPegawai value={nip} onChange={setNip} placeholder="Filter pegawai…" /></div>}
        {staff && <button className="primary" onClick={() => setUp(true)}>+ Unggah</button>}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Tanggal</th><th>Jenis</th><th>Judul</th><th>Pegawai</th><th>Ukuran</th><th></th></tr></thead>
          <tbody>
            {list === null && <tr><td colSpan="6" className="center muted pad">Memuat…</td></tr>}
            {list?.length === 0 && <tr><td colSpan="6" className="center muted pad">Tidak ada dokumen</td></tr>}
            {list?.map((d) => (
              <tr key={d.id}>
                <td className="small nowrap">{d.tanggal ? tanggalPanjang(d.tanggal) : '—'}</td>
                <td><span className="tag">{d.jenis}</span></td>
                <td><b>{d.judul}</b><div className="muted small">{d.keterangan || d.file_name}</div></td>
                <td className="small">{d.nama}<div className="muted mono">{d.nip}</div></td>
                <td className="small nowrap">{fmtSize(+d.size)}</td>
                <td className="actions">
                  {busyId === d.id ? <span className="muted small">Mengambil…</span> : <>
                    <button className="sm" onClick={() => lihat(d)}>Lihat</button>
                    <button className="sm" onClick={() => unduh(d)}>Unduh</button>
                    {staff && d.mime === 'application/pdf' && <button className="sm" onClick={() => ttd(d)}>TTD</button>}
                    {user.role === 'admin' && <button className="sm danger" onClick={() => hapus(d)}>Hapus</button>}
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {up && <Unggah onClose={() => setUp(false)} onDone={() => { setUp(false); load(); }} />}
    </section>
  );
}

function Unggah({ onClose, onDone }) {
  const { notify, pegawaiByNip } = useApp();
  const [files, setFiles] = useState([]);
  const [m, setM] = useState({ jenis: JENIS_DOKUMEN[0], judul: '', nip: '', tanggal: todayISO(), keterangan: '' });
  const [prog, setProg] = useState(null);

  const pilih = (fl) => {
    const ok = [...fl].filter((f) => mimeOf(f.name));
    if (ok.length < fl.length) notify('Sebagian file dilewati: hanya PDF, JPG, PNG, Word, Excel', 'err');
    if (ok.some((f) => f.size > MAX_UPLOAD)) return notify('Maksimal 10 MB per file', 'err');
    setFiles(ok);
    if (ok.length === 1 && !m.judul) setM({ ...m, judul: ok[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
  };

  const kirim = async () => {
    const p = pegawaiByNip(m.nip);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setProg({ v: i + 1, m: files.length, l: `Mengunggah ${f.name}` });
      try {
        await simpanDokumen(f, f.name, mimeOf(f.name),
          { ...m, judul: files.length > 1 ? `${m.judul || ''} ${f.name}`.trim() : m.judul || f.name, nama: p?.nama || '' });
      } catch (e) { setProg(null); return notify(`${f.name}: ${e.message}`, 'err'); }
    }
    setProg(null); notify(`${files.length} file tersimpan`); onDone();
  };

  return (
    <Modal title="Unggah dokumen" onClose={onClose}>
      <label className="drop-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pilih(e.dataTransfer.files); }}>
        <input type="file" hidden multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" onChange={(e) => pilih(e.target.files)} />
        {files.length ? <b>{files.map((f) => f.name).join(', ')}</b> : <><b>Pilih / tarik file</b><span className="muted">PDF, JPG, PNG, Word, Excel · maks 10 MB</span></>}
      </label>
      <div className="grid2">
        <Field label="Jenis"><select value={m.jenis} onChange={(e) => setM({ ...m, jenis: e.target.value })}>{JENIS_DOKUMEN.map((j) => <option key={j}>{j}</option>)}</select></Field>
        <Field label="Tanggal dokumen"><input type="date" value={m.tanggal} onChange={(e) => setM({ ...m, tanggal: e.target.value })} /></Field>
        <div className="span2"><Field label="Judul"><input value={m.judul} onChange={(e) => setM({ ...m, judul: e.target.value })} /></Field></div>
        <div className="span2"><Field label="Pegawai terkait (opsional)"><PilihPegawai value={m.nip} onChange={(v) => setM({ ...m, nip: v })} /></Field></div>
        <div className="span2"><Field label="Keterangan"><input value={m.keterangan} onChange={(e) => setM({ ...m, keterangan: e.target.value })} /></Field></div>
      </div>
      {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}
      <div className="row end"><button onClick={onClose}>Batal</button><button className="primary" disabled={!files.length || !!prog} onClick={kirim}>Unggah</button></div>
    </Modal>
  );
}
