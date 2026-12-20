import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../ctx.js';
import { call } from '../api.js';
import writeExcelFile from 'write-excel-file/browser';
import { Field, Modal, PilihPegawai, Progress } from '../components.jsx';
import { downloadBlob } from '../lib/files.js';

export default function Pengguna() {
  const { user, notify } = useApp();
  const [pw, setPw] = useState({ oldPassword: '', newPassword: '', ulang: '' });

  const ganti = async (e) => {
    e.preventDefault();
    if (pw.newPassword !== pw.ulang) return notify('Ulangi password tidak sama', 'err');
    try { await call('password.change', pw); notify('Password diganti'); setPw({ oldPassword: '', newPassword: '', ulang: '' }); } catch (x) { notify(x.message, 'err'); }
  };

  return (
    <section>
      <div className="head"><h2>{user.role === 'pegawai' ? 'Akun Saya' : 'Pengguna & Akun'}</h2></div>
      <form className="card form narrow" onSubmit={ganti}>
        <h3>Ganti password saya</h3>
        <Field label="Password lama"><input type="password" value={pw.oldPassword} onChange={(e) => setPw({ ...pw, oldPassword: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="Password baru (min. 8 karakter)"><input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" /></Field>
        <Field label="Ulangi password baru"><input type="password" value={pw.ulang} onChange={(e) => setPw({ ...pw, ulang: e.target.value })} autoComplete="new-password" /></Field>
        <button className="primary" disabled={!pw.oldPassword || pw.newPassword.length < 8}>Simpan password</button>
      </form>
      {user.role === 'admin' ? <KelolaUser /> : user.role === 'operator' ? <p className="muted">Pengelolaan pengguna hanya untuk admin.</p> : null}
    </section>
  );
}

function KelolaUser() {
  const { notify, user, pegawaiByNip, pegawai } = useApp();
  const [list, setList] = useState([]);
  const [massal, setMassal] = useState(null);
  const [edit, setEdit] = useState(null);
  const [log, setLog] = useState(null);
  const load = useCallback(() => call('user.list').then(setList).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { load(); }, [load]);

  const buatMassal = async () => {
    const belum = pegawai.filter((p) => !list.some((u) => u.nip === p.nip || u.username === p.nip)).length;
    if (!belum) return notify('Semua pegawai sudah punya akun');
    if (!confirm(`Buat akun untuk ${belum} pegawai? Username = NIP, password acak. Daftar password diunduh sebagai Excel — simpan baik-baik, password tidak bisa dilihat lagi.`)) return;
    const hasil = [];
    setMassal({ jalan: true, v: 0, m: belum });
    try {
      for (;;) {
        const r = await call('user.bulk');
        hasil.push(...r.dibuat);
        setMassal({ jalan: true, v: hasil.length, m: belum });
        if (!r.sisa || !r.dibuat.length) break;
      }
    } catch (e) { notify(e.message, 'err'); }
    setMassal(null);
    if (hasil.length) {
      const head = ['Nama', 'Username', 'Password'].map((v) => ({ value: v, fontWeight: 'bold' }));
      const rows = hasil.map((h) => [{ value: h.nama }, { value: h.username, type: String }, { value: h.password, type: String }]);
      const blob = await writeExcelFile([head, ...rows], { columns: [{ width: 34 }, { width: 22 }, { width: 16 }] }).toBlob();
      downloadBlob(blob, 'akun_pegawai_SISATPOLPP.xlsx', blob.type);
      notify(`${hasil.length} akun dibuat. File password sudah diunduh.`);
    }
    load();
  };

  const simpan = async (e) => {
    e.preventDefault();
    try {
      const u = { ...edit }; if (!u.password) delete u.password;
      await call('user.save', { user: u }); notify('Pengguna tersimpan'); setEdit(null); load();
    } catch (x) { notify(x.message, 'err'); }
  };

  return (
    <>
      <div className="toolbar">
        <h3 className="grow">Daftar pengguna</h3>
        <button onClick={() => call('log.list').then(setLog).catch((e) => notify(e.message, 'err'))}>Log aktivitas</button>
        <button onClick={buatMassal} disabled={!!massal?.jalan}>Buat akun semua pegawai</button>
        <button className="primary" onClick={() => setEdit({ username: '', nama: '', role: 'pegawai', nip: '', password: '', _baru: true })}>+ Pengguna</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Username</th><th>Nama</th><th>Role</th><th>NIP terhubung</th><th>Status</th><th></th></tr></thead>
          <tbody>{list.map((u) => (
            <tr key={u.username}>
              <td className="mono">{u.username}</td><td>{u.nama}</td><td>{u.role}</td><td className="small">{u.nip ? (pegawaiByNip(u.nip)?.nama || u.nip) : '—'}</td>
              <td>{u.active ? <span className="tag ok">Aktif</span> : <span className="tag warn">Nonaktif</span>}</td>
              <td className="actions">
                <button className="sm" onClick={() => setEdit({ ...u, password: '' })}>Ubah</button>
                {u.username !== user.username && (
                  <button className="sm" onClick={() => call('user.save', { user: { username: u.username, active: !u.active } }).then(load).catch((e) => notify(e.message, 'err'))}>
                    {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                )}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {massal && <Progress value={massal.v} max={massal.m} label={`Membuat akun ${massal.v} / ${massal.m}…`} />}
      {edit && (
        <Modal title={edit._baru ? 'Tambah pengguna' : 'Ubah ' + edit.username} onClose={() => setEdit(null)}>
          <form onSubmit={simpan} className="form">
            <Field label="Username"><input value={edit.username} disabled={!edit._baru} onChange={(e) => setEdit({ ...edit, username: e.target.value.toLowerCase() })} /></Field>
            <Field label="Nama"><input value={edit.nama} onChange={(e) => setEdit({ ...edit, nama: e.target.value })} /></Field>
            <Field label="Role">
              <select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                <option value="pegawai">pegawai — isi e-Kinerja sendiri, setujui bawahan</option>
                <option value="operator">operator — kelola pegawai, surat, arsip</option>
                <option value="admin">admin — + hapus data & kelola pengguna</option>
              </select>
            </Field>
            <Field label={edit.role === 'pegawai' ? 'Pegawai (wajib)' : 'Hubungkan ke pegawai (opsional, agar bisa isi e-Kinerja)'}>
              <PilihPegawai value={edit.nip || ''} onChange={(v) => setEdit({ ...edit, nip: v, nama: edit.nama || pegawaiByNip(v)?.nama || '' })} />
            </Field>
            <Field label={edit._baru ? 'Password (min. 8)' : 'Reset password (kosongkan jika tidak diubah)'}>
              <input type="text" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} autoComplete="off" />
            </Field>
            <div className="row end"><button type="button" onClick={() => setEdit(null)}>Batal</button><button className="primary">Simpan</button></div>
          </form>
        </Modal>
      )}
      {log && (
        <Modal title="Log aktivitas (300 terakhir)" onClose={() => setLog(null)} wide>
          <div className="table-wrap short"><table><thead><tr><th>Waktu</th><th>User</th><th>Aksi</th><th>Detail</th></tr></thead>
            <tbody>{log.map((l, i) => <tr key={i}><td className="small nowrap">{l.waktu}</td><td>{l.username}</td><td>{l.aksi}</td><td className="small">{l.detail}</td></tr>)}</tbody></table></div>
        </Modal>
      )}
    </>
  );
}
