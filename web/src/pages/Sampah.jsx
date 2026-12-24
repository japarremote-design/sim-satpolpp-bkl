import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../ctx.js';
import { call, getFileBytes } from '../api.js';
import { openBlob, fmtSize } from '../lib/files.js';
import { tanggalPanjang } from '../lib/terbilang.js';

const TABS = [['dokumen', 'Dokumen'], ['jurnal', 'Kegiatan e-Kinerja'], ['pegawai', 'Pegawai']];

export default function Sampah() {
  const { notify, reloadPegawai } = useApp();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('dokumen');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => { setData(null); call('sampah.list').then(setData).catch((e) => { notify(e.message, 'err'); setData({ pegawai: [], dokumen: [], jurnal: [] }); }); }, [notify]);
  useEffect(() => { load(); }, [load]);

  const aksi = async (type, id, purge) => {
    if (purge && !confirm('Hapus PERMANEN? Data dan file-nya tidak bisa dikembalikan lagi.')) return;
    setBusy(type + id);
    try {
      await call(purge ? 'sampah.purge' : 'sampah.restore', { type, id });
      notify(purge ? 'Dihapus permanen' : 'Dipulihkan');
      if (type === 'pegawai') reloadPegawai();
      load();
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };
  const lihat = async (d) => { try { openBlob(await getFileBytes(d.file_id), d.mime); } catch (e) { notify(e.message, 'err'); } };
  const list = data?.[tab] || [];
  const tombol = (type, id) => (
    <td className="actions">
      {busy === type + id ? <span className="muted small">Memproses…</span> : <>
        <button className="sm" onClick={() => aksi(type, id, false)}>Pulihkan</button>
        <button className="sm danger" onClick={() => aksi(type, id, true)}>Hapus permanen</button>
      </>}
    </td>
  );
  const oleh = (r) => <td className="small nowrap">{r.deleted_at}<div className="muted">oleh {r.deleted_by}</div></td>;

  return (
    <section>
      <div className="head">
        <h2>Sampah</h2>
        <p className="muted">Data yang dihapus disimpan di sini. Pulihkan bila terhapus tidak sengaja, atau hapus permanen untuk mengosongkan ruang.</p>
      </div>
      <div className="tabs">
        {TABS.map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l} {data ? `(${data[id].length})` : ''}</button>)}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            {tab === 'dokumen' && <tr><th>Dokumen</th><th>Pegawai</th><th>Ukuran</th><th>Dihapus</th><th></th></tr>}
            {tab === 'jurnal' && <tr><th>Tanggal</th><th>Pegawai</th><th>Kegiatan</th><th>Dihapus</th><th></th></tr>}
            {tab === 'pegawai' && <tr><th>NIP</th><th>Nama</th><th>Jabatan</th><th>Dihapus</th><th></th></tr>}
          </thead>
          <tbody>
            {!data && <tr><td colSpan="5" className="center muted pad">Memuat…</td></tr>}
            {data && !list.length && <tr><td colSpan="5" className="center muted pad">Sampah kosong</td></tr>}
            {tab === 'dokumen' && list.map((d) => (
              <tr key={d.id}>
                <td><b>{d.judul}</b><div className="muted small">{d.jenis} · <a href="#" onClick={(e) => { e.preventDefault(); lihat(d); }}>lihat</a></div></td>
                <td className="small">{d.nama}<div className="muted mono">{d.nip}</div></td>
                <td className="small nowrap">{fmtSize(+d.size)}</td>
                {oleh(d)}{tombol('dokumen', d.id)}
              </tr>
            ))}
            {tab === 'jurnal' && list.map((j) => (
              <tr key={j.id}>
                <td className="small nowrap">{tanggalPanjang(j.tanggal)}</td>
                <td className="small">{j.nama}<div className="muted mono">{j.nip}</div></td>
                <td><b>{j.kegiatan}</b><div className="muted small">{j.uraian}{j.lampiran ? ` · ${j.lampiran} lampiran` : ''}</div></td>
                {oleh(j)}{tombol('jurnal', j.id)}
              </tr>
            ))}
            {tab === 'pegawai' && list.map((p) => (
              <tr key={p.id}>
                <td className="mono">{p.id}</td><td><b>{p.nama}</b></td><td className="small">{p.jabatan}</td>
                {oleh(p)}{tombol('pegawai', p.id)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
