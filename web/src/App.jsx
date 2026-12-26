import { useCallback, useEffect, useState } from 'react';
import { Ctx } from './ctx.js';
import { call, savedUser, clearSession, setAuthLostHandler, getToken, clearTtdCache } from './api.js';
import Login from './pages/Login.jsx';
import Arsip from './pages/Arsip.jsx';
import Pecah from './pages/Pecah.jsx';
import Surat from './pages/Surat.jsx';
import Tempel from './pages/Tempel.jsx';
import Pegawai from './pages/Pegawai.jsx';
import Pengguna from './pages/Pengguna.jsx';
import Kinerja from './pages/Kinerja.jsx';
import Penyimpanan from './pages/Penyimpanan.jsx';
import Sampah from './pages/Sampah.jsx';
import Berkas from './pages/Berkas.jsx';

const MENU = [
  { id: 'kinerja', label: 'E-Kinerja Harian', icon: '📊', C: Kinerja, roles: ['admin', 'operator', 'pegawai'] },
  { id: 'berkas', label: 'Berkas Bulanan & QR', icon: '🎫', C: Berkas, roles: ['admin', 'operator', 'pegawai'] },
  { id: 'arsip', label: 'Arsip Dokumen', icon: '🗂️', C: Arsip, roles: ['admin', 'operator'] },
  { id: 'arsip', label: 'Dokumen Saya', icon: '🗂️', C: Arsip, roles: ['pegawai'] },
  { id: 'pecah', label: 'Pecah PDF BKD', icon: '✂️', C: Pecah, roles: ['admin', 'operator'] },
  { id: 'surat', label: 'Pembuatan Surat', icon: '📝', C: Surat, roles: ['admin', 'operator'] },
  { id: 'tempel', label: 'Tempel TTD', icon: '✍️', C: Tempel, roles: ['admin', 'operator'] },
  { id: 'pegawai', label: 'Data Pegawai', icon: '👥', C: Pegawai, roles: ['admin', 'operator'] },
  { id: 'pengguna', label: 'Pengguna & Akun', icon: '🔐', C: Pengguna, roles: ['admin', 'operator'] },
  { id: 'sampah', label: 'Sampah', icon: '🗑️', C: Sampah, roles: ['admin'] },
  { id: 'simpan', label: 'Penyimpanan', icon: '💾', C: Penyimpanan, roles: ['admin'] },
  { id: 'pengguna', label: 'Akun Saya', icon: '🔐', C: Pengguna, roles: ['pegawai'] }
];

const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? savedUser() : null));
  // tiket dari pindai QR (?tiket=KODE) → langsung buka menu Berkas Bulanan setelah login
  const [tiketAwal, setTiketAwal] = useState(() => (new URLSearchParams(window.location.search).get('tiket') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [page, setPage] = useState(() => (tiketAwal ? 'berkas' : 'kinerja'));
  const [pegawai, setPegawai] = useState([]);
  const [toast, setToast] = useState(null);
  const [stampDoc, setStampDoc] = useState(null);

  const notify = useCallback((msg, type = 'ok') => {
    setToast({ msg, type, t: Date.now() });
    setTimeout(() => setToast((x) => (x && Date.now() - x.t > 3500 ? null : x)), 4000);
  }, []);

  const logout = useCallback(() => { clearSession(); clearTtdCache(); setUser(null); setPegawai([]); }, []);
  useEffect(() => setAuthLostHandler(() => { setUser(null); notify('Sesi habis, silakan login lagi', 'err'); }), [notify]);

  const reloadPegawai = useCallback(async () => {
    try {
      const l = await call('pegawai.list');
      l.sort((a, b) => a.nama.localeCompare(b.nama));
      setPegawai(l);
    } catch (e) { notify(e.message, 'err'); }
  }, [notify]);
  useEffect(() => { if (user) reloadPegawai(); }, [user, reloadPegawai]);
  // perbarui info akun (mis. status punya bawahan) setiap app dibuka
  useEffect(() => { if (getToken()) call('me').then((u) => setUser((x) => (x ? { ...x, ...u } : x))).catch(() => {}); }, []);

  if (!user) return <Login onLogin={setUser} />;

  const ctx = {
    user, pegawai, reloadPegawai, notify,
    pegawaiByNip: (nip) => pegawai.find((p) => p.nip === nip),
    openStamp: (doc) => { setStampDoc(doc); setPage('tempel'); },
    stampDoc, setStampDoc, go: setPage, tiketAwal, setTiketAwal
  };
  const menu = MENU.filter((m) => m.roles.includes(user.role));
  const Cur = menu.find((m) => m.id === page)?.C || menu[0].C;

  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        <header>
          <div className="brand"><img className="logo" src="/logo.png" alt="Logo Satpol PP" /><div><b>SISATPOLPP</b><small>Satpol PP Kab. Bangkalan</small></div></div>
          <div className="who">
            {inFrame && <button className="ghost sm" onClick={() => window.open(window.location.href, '_blank', 'noopener')} title="Buka di tab baru">⤢ Layar penuh</button>}
            <span className="muted">{user.nama} · {user.role}</span>
            <button className="ghost sm" onClick={logout}>Keluar</button>
          </div>
        </header>
        <nav>
          {menu.map((m) => (
            <button key={m.id} className={page === m.id ? 'active' : ''} onClick={() => setPage(m.id)}>
              <span>{m.icon}</span>{m.label}
            </button>
          ))}
        </nav>
        <main><Cur /></main>
        {toast && <div className={'toast ' + toast.type} onClick={() => setToast(null)}>{toast.msg}</div>}
      </div>
    </Ctx.Provider>
  );
}
