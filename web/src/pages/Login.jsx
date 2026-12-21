import { useState } from 'react';
import { login, setup } from '../api.js';

export default function Login({ onLogin }) {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('login');
  const [key, setKey] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (mode === 'setup') { await setup(key, p, 'Administrator'); onLogin(await login('admin', p)); }
      else onLogin(await login(u, p));
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form onSubmit={submit} className="card">
        <div className="brand big"><img className="logo" src="/logo.png" alt="Logo Satpol PP" /><div><b>SISATPOLPP</b><small>Sistem Administrasi Dokumen<br />Satpol PP Kabupaten Bangkalan</small></div></div>
        {mode === 'login' ? (
          <label className="field"><span>Username / NIP</span><input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoFocus /></label>
        ) : (
          <>
            <div className="alert">Pemasangan pertama: buat akun <b>admin</b>. Kode setup = nilai SETUP_KEY di Worker.</div>
            <label className="field"><span>Kode setup</span><input value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /></label>
          </>
        )}
        <label className="field"><span>{mode === 'setup' ? 'Password admin baru (min. 8)' : 'Password'}</span><input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} /></label>
        {err && <div className="alert err">{err}</div>}
        <button className="primary" disabled={busy || !p || (mode === 'login' ? !u : !key || p.length < 8)}>{busy ? 'Memeriksa…' : mode === 'setup' ? 'Buat admin & masuk' : 'Masuk'}</button>
        <button type="button" className="ghost sm" onClick={() => { setMode(mode === 'login' ? 'setup' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'Pemasangan pertama? Buat admin' : '← Kembali ke login'}
        </button>
      </form>
    </div>
  );
}
