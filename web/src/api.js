const API = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const KEY = 'sisatpolpp_token';

// localStorage bisa diblokir saat app disematkan (iframe) → fallback ke memori
const mem = {};
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { mem[k] = v; } },
  del: (k) => { try { localStorage.removeItem(k); } catch { delete mem[k]; } }
};

let onAuthLost = () => {};
export const setAuthLostHandler = (fn) => (onAuthLost = fn);
export const getToken = () => store.get(KEY);
export const clearSession = () => { store.del(KEY); store.del(KEY + '_user'); };
export const savedUser = () => { try { return JSON.parse(store.get(KEY + '_user') || 'null'); } catch { return null; } };

export async function call(action, data = {}) {
  if (!API) throw new Error('VITE_API_URL belum diisi (URL Worker Cloudflare)');
  let res;
  try {
    res = await fetch(API + '/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (getToken() || '') },
      body: JSON.stringify({ action, ...data })
    });
  } catch {
    throw new Error('Tidak bisa terhubung ke server. Cek internet.');
  }
  let j;
  try { j = await res.json(); } catch { throw new Error('Respons server tidak valid (cek deployment Worker)'); }
  if (!j.ok) {
    if (j.error === 'AUTH') { clearSession(); onAuthLost(); throw new Error(j.message || 'Sesi habis'); }
    throw new Error(j.error || 'Terjadi kesalahan');
  }
  return j.data;
}

export async function login(username, password) {
  const d = await call('login', { username, password });
  store.set(KEY, d.token);
  store.set(KEY + '_user', JSON.stringify(d.user));
  return d.user;
}

// cache TTD di memori selama sesi (tidak disimpan ke disk)
const ttdCache = {};
export async function getTtd(nips) {
  const need = [...new Set(nips.filter((n) => n && !(n in ttdCache)))];
  for (let i = 0; i < need.length; i += 20) {
    const part = need.slice(i, i + 20);
    const m = await call('ttd.get', { nips: part });
    part.forEach((n) => { if (m[n]) ttdCache[n] = m[n]; }); // yang belum punya TTD tidak di-cache, agar TTD baru langsung terbaca
  }
  const out = {};
  nips.forEach((n) => (out[n] = ttdCache[n] || null));
  return out;
}
export const forgetTtd = (nip) => { delete ttdCache[nip]; };
export const clearTtdCache = () => Object.keys(ttdCache).forEach((k) => delete ttdCache[k]);

export const MAX_UPLOAD = 10 * 1024 * 1024;

/**
 * Unggah file langsung dari browser ke Cloudinary (tanda tangan dari Worker), lalu daftarkan.
 * @returns {Promise<number>} file_id
 */
export async function uploadFile(data, { name, mime, kind, owner_nip = '' }) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  if (blob.size > MAX_UPLOAD) throw new Error(`${name}: ukuran ${(blob.size / 1048576).toFixed(1)} MB, maksimal 10 MB`);
  const sig = await call('upload.sign', { kind, mime, size: blob.size });
  const fd = new FormData();
  Object.entries(sig.fields).forEach(([k, v]) => fd.append(k, String(v)));
  fd.append('file', blob, name);
  let r;
  try {
    const res = await fetch(sig.url, { method: 'POST', body: fd });
    r = await res.json();
    if (!res.ok || r.error) throw new Error(r.error?.message || 'HTTP ' + res.status);
  } catch (e) {
    throw new Error('Gagal unggah ke penyimpanan: ' + e.message);
  }
  const { id } = await call('file.register', { upload: r, kind, mime, name, owner_nip });
  return id;
}

/** Ambil isi file (lewat Worker, dicek hak aksesnya) */
export async function getFileBytes(id) {
  let res;
  try {
    res = await fetch(`${API}/file/${id}`, { headers: { Authorization: 'Bearer ' + (getToken() || '') } });
  } catch { throw new Error('Tidak bisa terhubung ke server.'); }
  if (res.status === 401) { clearSession(); onAuthLost(); throw new Error('Sesi habis'); }
  if (!res.ok) {
    let m = 'Gagal mengambil file';
    try { m = (await res.json()).error || m; } catch { /* */ }
    throw new Error(m);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export const buktiUrl = (token) => `${API}/b/${token}`;

/** Simpan file sebagai dokumen arsip */
export async function simpanDokumen(data, fileName, mime, meta) {
  const file_id = await uploadFile(data, { name: fileName, mime, kind: 'dokumen', owner_nip: meta.nip || '' });
  return call('dokumen.save', { meta, file_id });
}

export async function setup(key, password, nama) {
  return call('setup', { key, password, nama });
}
