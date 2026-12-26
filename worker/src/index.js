// SISATPOLPP API — Cloudflare Worker + D1 + Cloudinary
import { hashPass, safeEq, signToken, readToken, randomToken, randomPass } from './auth.js';
import { SCHEMA } from './schema.js';
import { signUpload, verifyUpload, fetchFile, destroy, bulkDestroy, usage, RAW_MIME, IMAGE_MIME } from './cld.js';

const MAX_BYTES = 10 * 1024 * 1024; // batas ukuran per file
const KINDS = ['ttd', 'dokumen', 'lampiran', 'bukti'];

class HttpError extends Error {
  constructor(msg, code = 'ERR') { super(msg); this.code = code; }
}
const fail = (m, code) => { throw new HttpError(m, code); };

const now = () => new Date(Date.now() + 7 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
const cleanNip = (v) => String(v ?? '').replace(/\D/g, '');
const str = (v, n = 500) => String(v ?? '').trim().slice(0, n);
const isMonth = (s) => /^\d{4}-\d{2}$/.test(String(s));
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));

/* ---------------- DB helpers ---------------- */
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();

async function log(env, username, aksi, detail = '') {
  try { await run(env, 'INSERT INTO log (waktu, username, aksi, detail) VALUES (?,?,?,?)', now(), username, aksi, str(detail, 300)); } catch { /* */ }
}

/* ---------------- CORS ---------------- */
function corsHeaders(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes('*') || allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin || '*' : allowed[0] || '',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
const json = (env, req, data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders(env, req) } });

/* ---------------- Auth & akses ---------------- */
async function loadUser(env, token) {
  const p = await readToken(env, token);
  if (!p) return null;
  const u = await one(env, 'SELECT username, nama, role, nip, active FROM users WHERE username = ?', p.u);
  if (!u || !u.active) return null;
  return u;
}

async function publicUser(env, u) {
  const b = u.nip ? await one(env, 'SELECT COUNT(*) AS n FROM pegawai WHERE nip_atasan = ? AND deleted_at IS NULL', u.nip) : { n: 0 };
  return { username: u.username, nama: u.nama, role: u.role, nip: u.nip || '', punya_bawahan: b.n > 0 };
}

const isStaff = (u) => u.role === 'admin' || u.role === 'operator';
const needStaff = (u) => { if (!isStaff(u)) fail('Hanya admin/operator'); };
const needAdmin = (u) => { if (u.role !== 'admin') fail('Hanya admin'); };

async function isAtasanOf(env, u, nip) {
  if (!u.nip || !nip) return false;
  const p = await one(env, 'SELECT nip_atasan FROM pegawai WHERE nip = ?', nip);
  return !!p && p.nip_atasan === u.nip;
}
async function canRead(env, u, nip) {
  return isStaff(u) || (u.nip && u.nip === nip) || (await isAtasanOf(env, u, nip));
}
const canWrite = (u, nip) => isStaff(u) || (u.nip && u.nip === nip);

async function canReadFile(env, u, f) {
  if (isStaff(u)) return true;
  if (!f.owner_nip) return false;
  if (f.kind === 'dokumen' && !(await one(env, 'SELECT 1 FROM dokumen WHERE file_id = ? AND deleted_at IS NULL', f.id))) return false;
  if (u.nip === f.owner_nip) return true;
  if (f.kind === 'ttd' || f.kind === 'dokumen') return false;
  return isAtasanOf(env, u, f.owner_nip);
}

async function getFile(env, id) {
  const f = await one(env, 'SELECT * FROM files WHERE id = ?', Number(id) || 0);
  if (!f) fail('File tidak ditemukan');
  return f;
}
async function removeFile(env, id) {
  const f = await one(env, 'SELECT * FROM files WHERE id = ?', Number(id) || 0);
  if (!f) return;
  await destroy(env, f);
  await run(env, 'DELETE FROM files WHERE id = ?', f.id);
}

/** Hapus banyak file: 1 query baca, 1 panggilan Cloudinary, 1 query hapus (hemat batas 50 subrequest/invocation) */
async function removeFiles(env, ids) {
  ids = [...new Set(ids.map(Number).filter(Boolean))].slice(0, 90);
  if (!ids.length) return 0;
  const ph = ids.map(() => '?').join(',');
  const files = await all(env, `SELECT * FROM files WHERE id IN (${ph})`, ...ids);
  if (!files.length) return 0;
  await bulkDestroy(env, files);
  await run(env, `DELETE FROM files WHERE id IN (${files.map(() => '?').join(',')})`, ...files.map((f) => f.id));
  return files.length;
}

async function toDataUrl(env, f) {
  const res = await fetchFile(env, f);
  const buf = new Uint8Array(await res.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${f.mime};base64,${btoa(s)}`;
}

/* ---------------- Handlers ---------------- */
const H = {};

H['login'] = async (env, b) => {
  const username = str(b.username, 40).toLowerCase();
  const password = String(b.password || '');
  if (!username || !password) fail('Username dan password wajib diisi');
  const t = Date.now();
  const lf = await one(env, 'SELECT n, until FROM login_fail WHERE username = ?', username);
  if (lf && lf.n >= 5 && lf.until > t) fail('Terlalu banyak percobaan gagal. Coba lagi 15 menit lagi.');
  const u = await one(env, 'SELECT * FROM users WHERE username = ?', username);
  if (!u || !u.active || !safeEq(await hashPass(password, u.salt), u.hash)) {
    const n = lf && lf.until > t ? lf.n + 1 : 1;
    await run(env, 'INSERT INTO login_fail (username, n, until) VALUES (?,?,?) ON CONFLICT(username) DO UPDATE SET n = excluded.n, until = excluded.until', username, n, t + 15 * 60e3);
    fail('Username atau password salah');
  }
  await run(env, 'DELETE FROM login_fail WHERE username = ?', username);
  await log(env, username, 'login');
  return { token: await signToken(env, u), user: await publicUser(env, u) };
};

H['setup'] = async (env, b) => {
  if (!env.SETUP_KEY || !safeEq(String(b.key || ''), env.SETUP_KEY)) fail('Kode setup salah');
  // buat semua tabel bila belum ada (tidak perlu menjalankan schema.sql manual)
  await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
  await run(env, "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(SCHEMA_VERSION));
  const c = await one(env, 'SELECT COUNT(*) AS n FROM users');
  if (c.n > 0) fail('Setup sudah pernah dilakukan');
  const pass = String(b.password || '');
  if (pass.length < 8) fail('Password minimal 8 karakter');
  const salt = randomToken(12);
  await run(env, 'INSERT INTO users (username, nama, role, nip, salt, hash, active, created_at) VALUES (?,?,?,?,?,?,1,?)',
    'admin', str(b.nama, 80) || 'Administrator', 'admin', '', salt, await hashPass(pass, salt), now());
  return { username: 'admin' };
};

H['me'] = async (env, b, u) => publicUser(env, u);

H['password.change'] = async (env, b, u) => {
  const row = await one(env, 'SELECT salt, hash FROM users WHERE username = ?', u.username);
  if (!safeEq(await hashPass(String(b.oldPassword || ''), row.salt), row.hash)) fail('Password lama salah');
  if (String(b.newPassword || '').length < 8) fail('Password baru minimal 8 karakter');
  const salt = randomToken(12);
  await run(env, 'UPDATE users SET salt = ?, hash = ? WHERE username = ?', salt, await hashPass(String(b.newPassword), salt), u.username);
  await log(env, u.username, 'password.ganti');
  return true;
};

/* ---- Pegawai ---- */
function normPegawai(o) {
  const nip = cleanNip(o.nip);
  if (nip.length < 8) fail('NIP tidak valid: ' + (o.nip || '(kosong)'));
  const nama = str(o.nama, 120);
  if (!nama) fail('Nama wajib diisi (NIP ' + nip + ')');
  return {
    nip, nama, pangkat: str(o.pangkat, 80), golongan: str(o.golongan, 20), jabatan: str(o.jabatan, 200),
    unit_kerja: str(o.unit_kerja, 200), nip_atasan: cleanNip(o.nip_atasan)
  };
}
const UPSERT_PEGAWAI = `INSERT INTO pegawai (nip, nama, pangkat, golongan, jabatan, unit_kerja, nip_atasan, updated_at, updated_by)
  VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(nip) DO UPDATE SET nama=excluded.nama, pangkat=excluded.pangkat, golongan=excluded.golongan,
  jabatan=excluded.jabatan, unit_kerja=excluded.unit_kerja, nip_atasan=excluded.nip_atasan, updated_at=excluded.updated_at, updated_by=excluded.updated_by,
  deleted_at=NULL, deleted_by=NULL`;
const upsertStmt = (env, p, u) => env.DB.prepare(UPSERT_PEGAWAI).bind(p.nip, p.nama, p.pangkat, p.golongan, p.jabatan, p.unit_kerja, p.nip_atasan, now(), u.username);

H['pegawai.list'] = (env) => all(env, `SELECT nip, nama, pangkat, golongan, jabatan, unit_kerja, nip_atasan,
  (ttd_file_id IS NOT NULL) AS ada_ttd FROM pegawai WHERE deleted_at IS NULL ORDER BY nama`);

H['pegawai.save'] = async (env, b, u) => {
  needStaff(u);
  const p = normPegawai(b.pegawai || {});
  if (p.nip_atasan === p.nip) fail('Atasan tidak boleh diri sendiri');
  const old = cleanNip(b.oldNip);
  if (old && old !== p.nip) {
    if (await one(env, 'SELECT 1 FROM pegawai WHERE nip = ?', p.nip)) fail('NIP ' + p.nip + ' sudah dipakai pegawai lain');
    await env.DB.batch([
      env.DB.prepare('UPDATE pegawai SET nip = ? WHERE nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE pegawai SET nip_atasan = ? WHERE nip_atasan = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE users SET nip = ? WHERE nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE jurnal SET nip = ? WHERE nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE rhk SET nip = ? WHERE nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE dokumen SET nip = ? WHERE nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE files SET owner_nip = ? WHERE owner_nip = ?').bind(p.nip, old),
      env.DB.prepare('UPDATE bukti SET nip = ? WHERE nip = ?').bind(p.nip, old)
    ]);
  }
  await upsertStmt(env, p, u).run();
  await log(env, u.username, 'pegawai.simpan', p.nip);
  return true;
};

H['pegawai.import'] = async (env, b, u) => {
  needStaff(u);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) fail('Data kosong');
  if (rows.length > 2000) fail('Maksimal 2000 baris sekali impor');
  const list = rows.map(normPegawai);
  const exist = new Set((await all(env, 'SELECT nip FROM pegawai WHERE deleted_at IS NULL')).map((r) => r.nip));
  // satu query untuk semua baris (json_each) agar tidak melewati batas query per request
  const uniq = [...new Map(list.map((p) => [p.nip, p])).values()];
  await run(env, `INSERT INTO pegawai (nip, nama, pangkat, golongan, jabatan, unit_kerja, nip_atasan, updated_at, updated_by)
    SELECT json_extract(value,'$.nip'), json_extract(value,'$.nama'), json_extract(value,'$.pangkat'), json_extract(value,'$.golongan'),
      json_extract(value,'$.jabatan'), json_extract(value,'$.unit_kerja'), json_extract(value,'$.nip_atasan'), ?, ?
    FROM json_each(?) WHERE true
    ON CONFLICT(nip) DO UPDATE SET nama=excluded.nama, pangkat=excluded.pangkat, golongan=excluded.golongan, jabatan=excluded.jabatan,
      unit_kerja=excluded.unit_kerja, nip_atasan=excluded.nip_atasan, updated_at=excluded.updated_at, updated_by=excluded.updated_by,
      deleted_at=NULL, deleted_by=NULL`,
    now(), u.username, JSON.stringify(uniq));
  const baru = uniq.filter((p) => !exist.has(p.nip)).length;
  await log(env, u.username, 'pegawai.import', `${baru} baru, ${uniq.length - baru} diubah`);
  return { baru, ubah: uniq.length - baru };
};

H['pegawai.delete'] = async (env, b, u) => {
  needAdmin(u);
  const p = await one(env, 'SELECT * FROM pegawai WHERE nip = ? AND deleted_at IS NULL', cleanNip(b.nip));
  if (!p) fail('Pegawai tidak ditemukan');
  // soft delete: data & TTD tetap disimpan, bisa dipulihkan dari menu Sampah; akun login ikut dinonaktifkan
  await env.DB.batch([
    env.DB.prepare('UPDATE pegawai SET deleted_at = ?, deleted_by = ? WHERE nip = ?').bind(now(), u.username, p.nip),
    env.DB.prepare("UPDATE users SET active = 0 WHERE nip = ? AND role = 'pegawai'").bind(p.nip)
  ]);
  await log(env, u.username, 'pegawai.hapus', p.nip);
  return true;
};

/* ---- Upload ---- */
H['upload.sign'] = async (env, b, u) => {
  const kind = String(b.kind || '');
  const mime = String(b.mime || '');
  if (!KINDS.includes(kind)) fail('Jenis upload tidak valid');
  if (kind === 'dokumen') needStaff(u);
  if (Number(b.size) > MAX_BYTES) fail('Ukuran file maksimal 10 MB');
  const okMime = kind === 'ttd' ? mime === 'image/png'
    : kind === 'bukti' ? mime === 'application/pdf'
    : kind === 'lampiran' ? IMAGE_MIME.has(mime)
    : IMAGE_MIME.has(mime) || RAW_MIME.has(mime);
  if (!okMime) fail('Format file tidak diizinkan: ' + mime);
  return signUpload(env, kind, mime);
};

H['file.register'] = async (env, b, u) => {
  const r = b.upload || {};
  const kind = String(b.kind || '');
  if (!KINDS.includes(kind)) fail('Jenis file tidak valid');
  if (!(await verifyUpload(env, r))) fail('Tanda tangan upload tidak valid');
  if (!String(r.public_id).startsWith(`${env.CLD_FOLDER || 'sisatpolpp'}/${kind}/`)) fail('Folder upload tidak sesuai');
  if (Number(r.bytes) > MAX_BYTES) { await destroy(env, r); fail('Ukuran file maksimal 10 MB'); }
  let owner = cleanNip(b.owner_nip);
  if (!isStaff(u)) {
    if (!u.nip) fail('Akun belum terhubung dengan NIP');
    owner = u.nip;
  }
  const res = await run(env, `INSERT INTO files (public_id, resource_type, format, mime, bytes, name, kind, owner_nip, created_at, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, r.public_id, r.resource_type, r.format || '', str(b.mime, 120), Number(r.bytes) || 0,
    str(b.name, 150) || 'file', kind, owner, now(), u.username);
  return { id: res.meta.last_row_id };
};

async function ownFile(env, u, id, kind, ownerNip) {
  const f = await getFile(env, id);
  if (f.kind !== kind) fail('Jenis file tidak sesuai');
  if (f.created_by !== u.username && !isStaff(u)) fail('File bukan milik Anda');
  if (ownerNip !== undefined && f.owner_nip !== ownerNip) fail('Pemilik file tidak sesuai');
  return f;
}

/* ---- TTD ---- */
H['ttd.save'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!canWrite(u, nip)) fail('Tidak berhak mengubah TTD pegawai ini');
  const p = await one(env, 'SELECT * FROM pegawai WHERE nip = ?', nip);
  if (!p) fail('Pegawai belum ada di data master');
  const f = await ownFile(env, u, b.file_id, 'ttd');
  await run(env, 'UPDATE files SET owner_nip = ? WHERE id = ?', nip, f.id);
  await run(env, 'UPDATE pegawai SET ttd_file_id = ?, updated_at = ?, updated_by = ? WHERE nip = ?', f.id, now(), u.username, nip);
  if (p.ttd_file_id && p.ttd_file_id !== f.id) await removeFile(env, p.ttd_file_id);
  await log(env, u.username, 'ttd.simpan', nip);
  return true;
};

H['ttd.get'] = async (env, b, u) => {
  const nips = [...new Set((b.nips || []).map(cleanNip))].slice(0, 10);
  const out = {};
  for (const nip of nips) {
    if (!isStaff(u) && u.nip !== nip) continue;
    const p = await one(env, 'SELECT ttd_file_id FROM pegawai WHERE nip = ?', nip);
    if (!p || !p.ttd_file_id) continue;
    try { out[nip] = await toDataUrl(env, await getFile(env, p.ttd_file_id)); } catch { /* file hilang */ }
  }
  await log(env, u.username, 'ttd.ambil', nips.join(','));
  return out;
};

H['ttd.delete'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (u.role !== 'admin' && u.nip !== nip) fail('Tidak berhak');
  const p = await one(env, 'SELECT ttd_file_id FROM pegawai WHERE nip = ?', nip);
  if (!p) fail('Pegawai tidak ditemukan');
  if (p.ttd_file_id) await removeFile(env, p.ttd_file_id);
  await run(env, 'UPDATE pegawai SET ttd_file_id = NULL WHERE nip = ?', nip);
  await log(env, u.username, 'ttd.hapus', nip);
  return true;
};

/* ---- Dokumen ---- */
H['dokumen.save'] = async (env, b, u) => {
  needStaff(u);
  const m = b.meta || {};
  const f = await ownFile(env, u, b.file_id, 'dokumen');
  const nip = cleanNip(m.nip);
  await run(env, 'UPDATE files SET owner_nip = ? WHERE id = ?', nip, f.id);
  const res = await run(env, `INSERT INTO dokumen (file_id, jenis, judul, nip, nama, tanggal, keterangan, created_at, created_by)
    VALUES (?,?,?,?,?,?,?,?,?)`, f.id, str(m.jenis, 60) || 'Lainnya', str(m.judul, 200) || f.name, nip, str(m.nama, 120),
    isDate(m.tanggal) ? m.tanggal : '', str(m.keterangan, 300), now(), u.username);
  await log(env, u.username, 'dokumen.simpan', `${res.meta.last_row_id} ${f.name}`);
  return { id: res.meta.last_row_id };
};

H['dokumen.list'] = async (env, b, u) => {
  const where = [];
  const args = [];
  const nip = isStaff(u) ? cleanNip(b.nip) : u.nip || '#';
  where.push('d.deleted_at IS NULL');
  if (nip) { where.push('d.nip = ?'); args.push(nip); }
  if (b.jenis) { where.push('d.jenis = ?'); args.push(String(b.jenis)); }
  const q = str(b.q, 80).toLowerCase();
  if (q) {
    where.push('(lower(d.judul) LIKE ? OR lower(d.nama) LIKE ? OR d.nip LIKE ? OR lower(d.keterangan) LIKE ? OR lower(f.name) LIKE ?)');
    args.push(...Array(5).fill(`%${q}%`));
  }
  return all(env, `SELECT d.id, d.file_id, d.jenis, d.judul, d.nip, d.nama, d.tanggal, d.keterangan, d.created_at,
    f.name AS file_name, f.mime, f.bytes AS size FROM dokumen d JOIN files f ON f.id = d.file_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.id DESC LIMIT 500`, ...args);
};

H['dokumen.delete'] = async (env, b, u) => {
  needAdmin(u);
  const d = await one(env, 'SELECT * FROM dokumen WHERE id = ? AND deleted_at IS NULL', Number(b.id) || 0);
  if (!d) fail('Dokumen tidak ditemukan');
  await run(env, 'UPDATE dokumen SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), u.username, d.id);
  await log(env, u.username, 'dokumen.hapus', String(d.id));
  return true;
};

/* ---- E-Kinerja: RHK ---- */
H['rhk.list'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!(await canRead(env, u, nip))) fail('Tidak berhak');
  return all(env, 'SELECT id, nip, tahun, uraian FROM rhk WHERE nip = ? AND tahun = ? ORDER BY id', nip, Number(b.tahun) || 0);
};

H['rhk.save'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!canWrite(u, nip)) fail('Tidak berhak');
  if (b.id) {
    const r = await one(env, 'SELECT nip FROM rhk WHERE id = ?', Number(b.id));
    if (!r || r.nip !== nip) fail('RHK tidak ditemukan');
    await run(env, 'UPDATE rhk SET uraian = ? WHERE id = ?', str(b.uraian, 500), Number(b.id));
    return true;
  }
  const tahun = Number(b.tahun);
  if (!(tahun > 2000 && tahun < 2100)) fail('Tahun tidak valid');
  const items = (b.items || []).map((s) => str(s, 500)).filter(Boolean).slice(0, 50);
  if (!items.length) fail('Isi minimal satu RHK');
  await env.DB.batch(items.map((t) => env.DB.prepare('INSERT INTO rhk (nip, tahun, uraian, created_at) VALUES (?,?,?,?)').bind(nip, tahun, t, now())));
  return { jumlah: items.length };
};

H['rhk.delete'] = async (env, b, u) => {
  const r = await one(env, 'SELECT nip FROM rhk WHERE id = ?', Number(b.id) || 0);
  if (!r) fail('RHK tidak ditemukan');
  if (!canWrite(u, r.nip)) fail('Tidak berhak');
  await run(env, 'UPDATE jurnal SET rhk_id = NULL WHERE rhk_id = ?', Number(b.id));
  await run(env, 'DELETE FROM rhk WHERE id = ?', Number(b.id));
  return true;
};

/* ---- E-Kinerja: Jurnal ---- */
async function withLampiran(env, rows) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const lamp = await all(env, `SELECT l.jurnal_id, l.jenis, f.id AS file_id, f.name, f.mime, f.bytes FROM jurnal_lampiran l
    JOIN files f ON f.id = l.file_id WHERE l.jurnal_id IN (${ids.map(() => '?').join(',')}) ORDER BY f.id`, ...ids);
  rows.forEach((r) => (r.lampiran = lamp.filter((l) => l.jurnal_id === r.id)));
  return rows;
}

H['jurnal.list'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  if (!(await canRead(env, u, nip))) fail('Tidak berhak');
  return withLampiran(env, await all(env, 'SELECT * FROM jurnal WHERE nip = ? AND substr(tanggal,1,7) = ? AND deleted_at IS NULL ORDER BY tanggal, id', nip, b.bulan));
};

H['jurnal.save'] = async (env, b, u) => {
  const j = b.jurnal || {};
  const nip = cleanNip(j.nip);
  if (!canWrite(u, nip)) fail('Tidak berhak mengisi jurnal pegawai ini');
  if (!(await one(env, 'SELECT 1 FROM pegawai WHERE nip = ?', nip))) fail('Pegawai tidak ditemukan');
  if (!isDate(j.tanggal)) fail('Tanggal tidak valid');
  const kegiatan = str(j.kegiatan, 500), uraian = str(j.uraian, 1500);
  if (!kegiatan) fail('Kegiatan tugas jabatan wajib diisi');
  if (!uraian) fail('Uraian kegiatan wajib diisi');
  const jam = Number(j.jam) || 0, volume = Number(j.volume) || 0;
  if (jam < 0 || jam > 24) fail('Waktu pelaksanaan 0–24 jam');
  if (volume < 0) fail('Volume tidak valid');
  let rhkId = Number(j.rhk_id) || null;
  if (rhkId) {
    const r = await one(env, 'SELECT nip FROM rhk WHERE id = ?', rhkId);
    if (!r || r.nip !== nip) rhkId = null;
  }
  const vals = [j.tanggal, rhkId, kegiatan, uraian, str(j.output, 300), volume, str(j.satuan, 40), jam, str(j.keterangan, 500)];
  let id = Number(j.id) || 0;
  if (id) {
    const old = await one(env, 'SELECT nip, status FROM jurnal WHERE id = ? AND deleted_at IS NULL', id);
    if (!old || old.nip !== nip) fail('Jurnal tidak ditemukan');
    if (old.status === 'disetujui' && !isStaff(u)) fail('Kegiatan yang sudah disetujui tidak bisa diubah');
    await run(env, `UPDATE jurnal SET tanggal=?, rhk_id=?, kegiatan=?, uraian=?, output=?, volume=?, satuan=?, jam=?, keterangan=?,
      status='menunggu', catatan='', approved_by=NULL, approved_at=NULL, updated_at=? WHERE id=?`, ...vals, now(), id);
  } else {
    const res = await run(env, `INSERT INTO jurnal (nip, tanggal, rhk_id, kegiatan, uraian, output, volume, satuan, jam, keterangan, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'menunggu', ?, ?)`, nip, ...vals, now(), now());
    id = res.meta.last_row_id;
  }
  const hapus = (b.hapus || []).map(Number).filter(Boolean).slice(0, 20);
  if (hapus.length) {
    const ph = hapus.map(() => '?').join(',');
    const ada = (await all(env, `SELECT file_id FROM jurnal_lampiran WHERE jurnal_id = ? AND file_id IN (${ph})`, id, ...hapus)).map((r) => r.file_id);
    if (ada.length) {
      await run(env, `DELETE FROM jurnal_lampiran WHERE jurnal_id = ? AND file_id IN (${ada.map(() => '?').join(',')})`, id, ...ada);
      await removeFiles(env, ada);
    }
  }
  if ((b.lampiran || []).length > 15) fail('Maksimal 15 lampiran sekali simpan');
  for (const l of b.lampiran || []) {
    const f = await ownFile(env, u, l.file_id, 'lampiran', nip);
    const jenis = ['spt', 'foto', 'lain'].includes(l.jenis) ? l.jenis : 'lain';
    await run(env, 'INSERT OR IGNORE INTO jurnal_lampiran (jurnal_id, file_id, jenis) VALUES (?,?,?)', id, f.id, jenis);
  }
  await log(env, u.username, 'jurnal.simpan', `${id} ${nip}`);
  return { id };
};

H['jurnal.delete'] = async (env, b, u) => {
  const j = await one(env, 'SELECT * FROM jurnal WHERE id = ? AND deleted_at IS NULL', Number(b.id) || 0);
  if (!j) fail('Jurnal tidak ditemukan');
  if (!canWrite(u, j.nip)) fail('Tidak berhak');
  if (j.status === 'disetujui' && !isStaff(u)) fail('Kegiatan yang sudah disetujui tidak bisa dihapus');
  // soft delete: lampiran tetap disimpan agar bisa dipulihkan admin
  await run(env, 'UPDATE jurnal SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), u.username, j.id);
  await log(env, u.username, 'jurnal.hapus', String(j.id));
  return true;
};

H['jurnal.pending'] = async (env, b, u) => {
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  const status = ['menunggu', 'disetujui', 'dikembalikan'].includes(b.status) ? b.status : 'menunggu';
  let rows;
  if (b.semua && isStaff(u)) {
    rows = await all(env, `SELECT j.*, p.nama FROM jurnal j JOIN pegawai p ON p.nip = j.nip
      WHERE substr(j.tanggal,1,7) = ? AND j.status = ? AND j.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.nama, j.tanggal`, b.bulan, status);
  } else {
    if (!u.nip) return [];
    rows = await all(env, `SELECT j.*, p.nama FROM jurnal j JOIN pegawai p ON p.nip = j.nip
      WHERE p.nip_atasan = ? AND substr(j.tanggal,1,7) = ? AND j.status = ? AND j.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.nama, j.tanggal`, u.nip, b.bulan, status);
  }
  return withLampiran(env, rows);
};

H['jurnal.approve'] = async (env, b, u) => {
  const status = b.status === 'dikembalikan' ? 'dikembalikan' : 'disetujui';
  const catatan = str(b.catatan, 500);
  if (status === 'dikembalikan' && !catatan) fail('Tulis catatan alasan dikembalikan');
  const ids = [...new Set((b.ids || []).map(Number).filter(Boolean))];
  if (ids.length > 90) fail('Maksimal 90 kegiatan sekali proses');
  let n = 0;
  if (ids.length) {
    const rows = await all(env, `SELECT j.id, j.nip, p.nip_atasan FROM jurnal j JOIN pegawai p ON p.nip = j.nip
      WHERE j.deleted_at IS NULL AND j.id IN (${ids.map(() => '?').join(',')})`, ...ids);
    const boleh = rows.filter((j) => u.role === 'admin' || (u.nip && j.nip_atasan === u.nip && j.nip !== u.nip)).map((j) => j.id);
    if (boleh.length) {
      await run(env, `UPDATE jurnal SET status = ?, catatan = ?, approved_by = ?, approved_at = ? WHERE id IN (${boleh.map(() => '?').join(',')})`,
        status, catatan, u.username, now(), ...boleh);
    }
    n = boleh.length;
  }
  await log(env, u.username, 'jurnal.' + status, `${n} kegiatan`);
  if (!n && ids.length) fail('Tidak ada kegiatan yang boleh Anda proses');
  return { jumlah: n };
};

H['jurnal.rekap'] = async (env, b, u) => {
  needStaff(u);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  return all(env, `SELECT p.nip, p.nama, p.jabatan, COUNT(j.id) AS kegiatan, COALESCE(SUM(j.jam),0) AS jam,
    SUM(j.status='menunggu') AS menunggu, SUM(j.status='disetujui') AS disetujui, SUM(j.status='dikembalikan') AS dikembalikan,
    COUNT(DISTINCT j.tanggal) AS hari
    FROM pegawai p LEFT JOIN jurnal j ON j.nip = p.nip AND substr(j.tanggal,1,7) = ? AND j.deleted_at IS NULL
    WHERE p.deleted_at IS NULL GROUP BY p.nip ORDER BY p.nama`, b.bulan);
};

H['laporan.data'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  if (!(await canRead(env, u, nip))) fail('Tidak berhak');
  const p = await one(env, 'SELECT * FROM pegawai WHERE nip = ?', nip);
  if (!p) fail('Pegawai tidak ditemukan');
  const where = ['nip = ?', 'substr(tanggal,1,7) = ?', 'deleted_at IS NULL'];
  const args = [nip, b.bulan];
  if (b.rhk_id) { where.push('rhk_id = ?'); args.push(Number(b.rhk_id)); }
  if (b.hanyaDisetujui !== false) where.push("status = 'disetujui'");
  const rows = await withLampiran(env, await all(env, `SELECT * FROM jurnal WHERE ${where.join(' AND ')} ORDER BY tanggal, id`, ...args));
  const atasan = p.nip_atasan ? await one(env, 'SELECT nip, nama, pangkat, golongan, jabatan FROM pegawai WHERE nip = ?', p.nip_atasan) : null;
  const rhk = b.rhk_id ? await one(env, 'SELECT uraian FROM rhk WHERE id = ?', Number(b.rhk_id)) : null;
  const semuaDisetujui = rows.length > 0 && rows.every((r) => r.status === 'disetujui');
  const ttd = async (fid) => { try { return fid ? await toDataUrl(env, await getFile(env, fid)) : null; } catch { return null; } };
  const atasanRow = atasan ? await one(env, 'SELECT ttd_file_id FROM pegawai WHERE nip = ?', atasan.nip) : null;
  return {
    pegawai: { nip: p.nip, nama: p.nama, pangkat: p.pangkat, golongan: p.golongan, jabatan: p.jabatan, unit_kerja: p.unit_kerja },
    atasan,
    rhk: rhk?.uraian || '',
    kegiatan: rows,
    ttdPegawai: b.ttd === false ? null : await ttd(p.ttd_file_id),
    // TTD atasan hanya keluar bila seluruh kegiatan di laporan sudah disetujui
    ttdAtasan: b.ttd === false || !semuaDisetujui ? null : await ttd(atasanRow?.ttd_file_id)
  };
};

/* ---- Link bukti dukung ---- */
H['bukti.create'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!canWrite(u, nip)) fail('Tidak berhak');
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  const f = await ownFile(env, u, b.file_id, 'bukti', nip);
  const token = randomToken(18);
  await run(env, 'INSERT INTO bukti (token, nip, bulan, rhk_id, judul, file_id, revoked, created_at, created_by) VALUES (?,?,?,?,?,?,0,?,?)',
    token, nip, b.bulan, Number(b.rhk_id) || null, str(b.judul, 200), f.id, now(), u.username);
  await log(env, u.username, 'bukti.buat', `${nip} ${b.bulan}`);
  return { token };
};

H['bukti.list'] = async (env, b, u) => {
  const nip = cleanNip(b.nip);
  if (!(await canRead(env, u, nip))) fail('Tidak berhak');
  return all(env, 'SELECT token, bulan, rhk_id, judul, created_at FROM bukti WHERE nip = ? AND revoked = 0 ORDER BY created_at DESC LIMIT 100', nip);
};

H['bukti.revoke'] = async (env, b, u) => {
  const r = await one(env, 'SELECT * FROM bukti WHERE token = ?', String(b.token || ''));
  if (!r) fail('Link tidak ditemukan');
  if (!canWrite(u, r.nip)) fail('Tidak berhak');
  await run(env, 'UPDATE bukti SET revoked = 1 WHERE token = ?', r.token);
  await removeFile(env, r.file_id);
  await log(env, u.username, 'bukti.cabut', r.token.slice(0, 6));
  return true;
};

/* ---- Penyimpanan & arsip ---- */
H['storage.usage'] = async (env, b, u) => {
  needAdmin(u);
  const meta = await run(env, 'SELECT 1');
  const files = await all(env, 'SELECT kind, COUNT(*) AS jumlah, COALESCE(SUM(bytes),0) AS bytes FROM files GROUP BY kind');
  let cld = null, cldError = '';
  try {
    const r = await usage(env);
    cld = {
      plan: r.plan, updated: r.last_updated,
      credits: r.credits || null,
      storage: r.storage?.usage ?? null, bandwidth: r.bandwidth?.usage ?? null,
      transformations: r.transformations?.usage ?? null, objects: r.objects?.usage ?? r.resources ?? null
    };
  } catch (e) { cldError = e.message; }
  return { d1Bytes: meta.meta?.size_after ?? null, d1Limit: 500 * 1024 * 1024, files, cloudinary: cld, cloudinaryError: cldError };
};

H['arsip.list'] = async (env, b, u) => {
  needAdmin(u);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  const lampiran = await all(env, `SELECT l.file_id, l.jenis, f.name, f.mime, f.bytes, j.id AS jurnal_id, j.nip, j.tanggal, j.kegiatan,
      COALESCE(p.nama, j.nip) AS nama
    FROM jurnal_lampiran l JOIN jurnal j ON j.id = l.jurnal_id JOIN files f ON f.id = l.file_id LEFT JOIN pegawai p ON p.nip = j.nip
    WHERE substr(j.tanggal,1,7) = ? AND j.deleted_at IS NULL ORDER BY nama, j.tanggal`, b.bulan);
  const jurnal = await all(env, `SELECT j.*, COALESCE(p.nama, j.nip) AS nama FROM jurnal j LEFT JOIN pegawai p ON p.nip = j.nip
    WHERE substr(j.tanggal,1,7) = ? AND j.deleted_at IS NULL ORDER BY nama, j.tanggal, j.id`, b.bulan);
  return { lampiran, jurnal };
};

H['arsip.purge'] = async (env, b, u) => {
  needAdmin(u);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  const ids = [...new Set((b.file_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) return { dihapus: 0 };
  if (ids.length > 90) fail('Maksimal 90 file sekali hapus');
  const ph = ids.map(() => '?').join(',');
  // pastikan semua file memang lampiran jurnal pada bulan tsb
  const sah = (await all(env, `SELECT l.file_id FROM jurnal_lampiran l JOIN jurnal j ON j.id = l.jurnal_id
    WHERE substr(j.tanggal,1,7) = ? AND l.file_id IN (${ph})`, b.bulan, ...ids)).map((r) => r.file_id);
  if (!sah.length) return { dihapus: 0 };
  const n = await removeFiles(env, sah);
  await run(env, `DELETE FROM jurnal_lampiran WHERE file_id IN (${sah.map(() => '?').join(',')})`, ...sah);
  await log(env, u.username, 'arsip.hapus', `${b.bulan}: ${n} lampiran`);
  return { dihapus: n };
};

/* ---- Pengaturan surat (kop, penandatangan) ---- */
const PENGATURAN_DEFAULT = {
  kop1: 'PEMERINTAH KABUPATEN BANGKALAN', kop2: 'SATUAN POLISI PAMONG PRAJA', alamat: 'Jalan Soekarno Hatta No. 41 Bangkalan 69116',
  kontak: 'Telepon (031) 3099130 Laman https://satpolpp.bangkalankab.go.id', kontak2: 'Pos-el : satpolpp@bangkalankab.go.id', logo: '',
  tempat: 'Bangkalan', ttd_nip: '', ttd_jabatan: 'Kepala Satuan Polisi Pamong Praja\nKabupaten Bangkalan',
  ppk_nip: '', ppk_label: 'Pejabat Pembuat Komitmen', instansi: 'Satuan Polisi Pamong Praja Kabupaten Bangkalan', akun: '',
  cuti_kepada: 'Yth. Bapak Bupati Bangkalan', cuti_kota: 'BANGKALAN',
  cuti_tembusan: 'Inspektur Kab. Bangkalan\nKepala BKPSDM Kab. Bangkalan\nKepala BPKAD Kab. Bangkalan',
  cuti_paraf: 'Sekretaris\nKasubag Umum\nPelaksana',
  sekda_nama: 'ISMET EFFENDI, S.Sos, MM', sekda_nip: '196812201988091001', sekda_pangkat: 'Pembina Utama Madya', sekda_jabatan: 'SEKRETARIS DAERAH',
  setda_kop2: 'SEKRETARIAT DAERAH', setda_alamat: 'Jln. SOEKARNO - HATTA NO. 35 TELP. ( 031 ) 3095505', setda_alamat2: 'BANGKALAN - 69116'
};
H['pengaturan.get'] = async (env, b, u) => {
  needStaff(u);
  const r = await one(env, "SELECT value FROM meta WHERE key = 'pengaturan'");
  let v = {};
  try { v = JSON.parse(r?.value || '{}'); } catch { /* */ }
  // isian kosong memakai nilai bawaan
  const out = { ...PENGATURAN_DEFAULT };
  for (const [k, x] of Object.entries(v)) if (x !== '' && x != null) out[k] = x;
  return out;
};
H['pengaturan.save'] = async (env, b, u) => {
  needAdmin(u);
  const o = b.pengaturan || {};
  const v = {};
  for (const k of Object.keys(PENGATURAN_DEFAULT)) if (o[k] !== undefined) v[k] = k === 'logo' ? String(o[k]) : str(o[k], 300);
  if (v.logo && (!/^data:image\/(png|jpeg);base64,/.test(v.logo) || v.logo.length > 400000)) fail('Logo harus PNG/JPG maksimal ±300 KB');
  if (v.ttd_nip) v.ttd_nip = cleanNip(v.ttd_nip);
  if (v.ppk_nip) v.ppk_nip = cleanNip(v.ppk_nip);
  await run(env, "INSERT INTO meta (key, value) VALUES ('pengaturan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(v));
  await log(env, u.username, 'pengaturan.simpan');
  return true;
};

/* ---- Sampah (soft delete) ---- */
H['sampah.list'] = async (env, b, u) => {
  needAdmin(u);
  const [pegawai, dokumen, jurnal] = await Promise.all([
    all(env, 'SELECT nip AS id, nama, jabatan, deleted_at, deleted_by FROM pegawai WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 300'),
    all(env, `SELECT d.id, d.judul, d.jenis, d.nama, d.nip, d.deleted_at, d.deleted_by, f.name AS file_name, f.mime, f.bytes AS size, d.file_id
      FROM dokumen d JOIN files f ON f.id = d.file_id WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC LIMIT 300`),
    all(env, `SELECT j.id, j.nip, COALESCE(p.nama, j.nip) AS nama, j.tanggal, j.kegiatan, j.uraian, j.status, j.deleted_at, j.deleted_by,
      (SELECT COUNT(*) FROM jurnal_lampiran l WHERE l.jurnal_id = j.id) AS lampiran
      FROM jurnal j LEFT JOIN pegawai p ON p.nip = j.nip WHERE j.deleted_at IS NOT NULL ORDER BY j.deleted_at DESC LIMIT 300`)
  ]);
  return { pegawai, dokumen, jurnal };
};

const SAMPAH = {
  pegawai: { table: 'pegawai', key: 'nip', id: (v) => cleanNip(v) },
  dokumen: { table: 'dokumen', key: 'id', id: (v) => Number(v) || 0 },
  jurnal: { table: 'jurnal', key: 'id', id: (v) => Number(v) || 0 }
};

H['sampah.restore'] = async (env, b, u) => {
  needAdmin(u);
  const t = SAMPAH[b.type];
  if (!t) fail('Jenis data tidak valid');
  const id = t.id(b.id);
  const row = await one(env, `SELECT ${t.key} FROM ${t.table} WHERE ${t.key} = ? AND deleted_at IS NOT NULL`, id);
  if (!row) fail('Data tidak ada di sampah');
  await run(env, `UPDATE ${t.table} SET deleted_at = NULL, deleted_by = NULL WHERE ${t.key} = ?`, id);
  if (b.type === 'pegawai') await run(env, "UPDATE users SET active = 1 WHERE nip = ? AND role = 'pegawai'", id);
  await log(env, u.username, `sampah.pulihkan.${b.type}`, String(id));
  return true;
};

H['sampah.purge'] = async (env, b, u) => {
  needAdmin(u);
  const t = SAMPAH[b.type];
  if (!t) fail('Jenis data tidak valid');
  const id = t.id(b.id);
  const row = await one(env, `SELECT * FROM ${t.table} WHERE ${t.key} = ? AND deleted_at IS NOT NULL`, id);
  if (!row) fail('Data tidak ada di sampah');
  if (b.type === 'pegawai') {
    if (row.ttd_file_id) await removeFiles(env, [row.ttd_file_id]);
    await run(env, 'DELETE FROM pegawai WHERE nip = ?', id);
  } else if (b.type === 'dokumen') {
    await removeFiles(env, [row.file_id]);
    await run(env, 'DELETE FROM dokumen WHERE id = ?', id);
  } else {
    const fids = (await all(env, 'SELECT file_id FROM jurnal_lampiran WHERE jurnal_id = ?', id)).map((l) => l.file_id);
    if (fids.length) await removeFiles(env, fids);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM jurnal_lampiran WHERE jurnal_id = ?').bind(id),
      env.DB.prepare('DELETE FROM jurnal WHERE id = ?').bind(id)
    ]);
  }
  await log(env, u.username, `sampah.hapus_permanen.${b.type}`, String(id));
  return true;
};

/* ---- Berkas bulanan (presensi + evaluasi kinerja) & tiket QR ---- */
const KODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function kodeBaru() {
  const r = crypto.getRandomValues(new Uint8Array(6));
  return [...r].map((x) => KODE_ABC[x % KODE_ABC.length]).join('');
}
const persen = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null; };
const BERKAS_SELECT = `SELECT b.*, p.nama, p.jabatan, p.nip_atasan AS atasan_kini, a.nama AS nama_atasan
  FROM berkas b LEFT JOIN pegawai p ON p.nip = b.nip LEFT JOIN pegawai a ON a.nip = COALESCE(NULLIF(p.nip_atasan, ''), b.nip_atasan)`;

/** atasan yang berhak menyetujui: atasan di data pegawai saat ini, atau atasan saat berkas dikirim */
const atasanBerkas = (r) => r.atasan_kini || r.nip_atasan || '';
const bisaSetujui = (u, r) => u.role === 'admin' || (!!u.nip && u.nip !== r.nip && (u.nip === r.atasan_kini || u.nip === r.nip_atasan));
const bisaLihat = (u, r) => isStaff(u) || (!!u.nip && (u.nip === r.nip || u.nip === r.atasan_kini || u.nip === r.nip_atasan));

async function berkasById(env, id) {
  const r = await one(env, `${BERKAS_SELECT} WHERE b.id = ?`, Number(id) || 0);
  if (!r) fail('Berkas tidak ditemukan');
  return r;
}
const berkasOut = (u, r) => ({ ...r, atasan: atasanBerkas(r), boleh_setujui: bisaSetujui(u, r) && r.status === 'menunggu', milik: u.nip === r.nip });

H['berkas.kirim'] = async (env, b, u) => {
  const nip = isStaff(u) ? cleanNip(b.nip) : u.nip;
  if (!nip) fail('Akun belum terhubung dengan NIP');
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  const p = await one(env, 'SELECT * FROM pegawai WHERE nip = ? AND deleted_at IS NULL', nip);
  if (!p) fail('Pegawai belum ada di data master');
  const fp = await ownFile(env, u, b.file_presensi, 'bukti');
  const fk = await ownFile(env, u, b.file_kinerja, 'bukti');
  if (fp.id === fk.id) fail('File presensi dan e-kinerja tidak boleh sama');
  const jam = persen(b.persen_jam);
  if (jam === null) fail('Persentase jam kerja tidak valid');
  const lama = await one(env, 'SELECT * FROM berkas WHERE nip = ? AND bulan = ?', nip, b.bulan);
  if (lama && lama.status === 'disetujui' && u.role !== 'admin') fail('Berkas bulan ini sudah disetujui atasan. Hubungi admin bila perlu diubah.');
  await run(env, 'UPDATE files SET owner_nip = ? WHERE id IN (?, ?)', nip, fp.id, fk.id);
  const t = now();
  let id, kode;
  if (lama) {
    await run(env, `UPDATE berkas SET nip_atasan = ?, persen_jam = ?, persen_hadir = ?, file_presensi = ?, file_kinerja = ?, status = 'menunggu',
      catatan = '', updated_at = ?, created_by = ?, approved_at = NULL, approved_by = NULL WHERE id = ?`,
      p.nip_atasan || '', jam, persen(b.persen_hadir), fp.id, fk.id, t, u.username, lama.id);
    await removeFiles(env, [lama.file_presensi, lama.file_kinerja].filter((x) => x && x !== fp.id && x !== fk.id));
    id = lama.id; kode = lama.kode;
  } else {
    for (let i = 0; i < 5 && !id; i++) {
      kode = kodeBaru();
      try {
        const res = await run(env, `INSERT INTO berkas (kode, nip, bulan, nip_atasan, persen_jam, persen_hadir, file_presensi, file_kinerja, status, created_at, created_by, updated_at)
          VALUES (?,?,?,?,?,?,?,?, 'menunggu', ?,?,?)`, kode, nip, b.bulan, p.nip_atasan || '', jam, persen(b.persen_hadir), fp.id, fk.id, t, u.username, t);
        id = res.meta.last_row_id;
      } catch (e) {
        const m = String(e?.message || e);
        if (/berkas\.kode/i.test(m)) continue; // kode kembar: buat ulang
        if (/UNIQUE/i.test(m)) fail('Berkas bulan ini baru saja dikirim. Muat ulang halaman lalu coba lagi.');
        throw e;
      }
    }
    if (!id) fail('Gagal membuat kode tiket, coba lagi');
  }
  await log(env, u.username, lama ? 'berkas.revisi' : 'berkas.kirim', `${kode} ${nip} ${b.bulan}`);
  return berkasOut(u, await berkasById(env, id));
};

H['berkas.get'] = async (env, b, u) => {
  const kode = str(b.kode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const r = kode ? await one(env, `${BERKAS_SELECT} WHERE b.kode = ?`, kode) : await one(env, `${BERKAS_SELECT} WHERE b.id = ?`, Number(b.id) || 0);
  if (!r || !bisaLihat(u, r)) fail('Tiket tidak ditemukan atau bukan wewenang Anda');
  return berkasOut(u, r);
};

/** Cari tiket: kode, NIP/nama + bulan. Non-staff hanya melihat milik sendiri & bawahannya. */
H['berkas.cari'] = async (env, b, u) => {
  const where = [], args = [];
  const kode = str(b.kode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (kode) { where.push('b.kode = ?'); args.push(kode); }
  if (b.bulan) { if (!isMonth(b.bulan)) fail('Bulan tidak valid'); where.push('b.bulan = ?'); args.push(b.bulan); }
  const nip = cleanNip(b.nip);
  if (nip) { where.push('b.nip = ?'); args.push(nip); }
  const q = str(b.q, 60).toLowerCase();
  if (q) { where.push('(lower(p.nama) LIKE ? OR b.nip LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  if (b.status) { where.push('b.status = ?'); args.push(str(b.status, 20)); }
  if (b.bawahan) { where.push('(p.nip_atasan = ? OR (b.nip_atasan = ? AND COALESCE(p.nip_atasan, \'\') = \'\'))'); args.push(u.nip || '#', u.nip || '#'); }
  if (!isStaff(u)) { where.push('(b.nip = ? OR p.nip_atasan = ? OR b.nip_atasan = ?)'); args.push(u.nip || '#', u.nip || '#', u.nip || '#'); }
  const rows = await all(env, `${BERKAS_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.bulan DESC, p.nama LIMIT 300`, ...args);
  return rows.map((r) => berkasOut(u, r));
};

/** Rekap satu bulan untuk admin/operator: semua pegawai, termasuk yang belum mengirim */
H['berkas.rekap'] = async (env, b, u) => {
  needStaff(u);
  if (!isMonth(b.bulan)) fail('Bulan tidak valid');
  return all(env, `SELECT p.nip, p.nama, p.jabatan, p.nip_atasan, a.nama AS nama_atasan, b.id, b.kode, b.status, b.persen_jam, b.persen_hadir,
      b.file_presensi, b.file_kinerja, b.updated_at, b.approved_at, b.catatan
    FROM pegawai p LEFT JOIN berkas b ON b.nip = p.nip AND b.bulan = ? LEFT JOIN pegawai a ON a.nip = p.nip_atasan
    WHERE p.deleted_at IS NULL ORDER BY p.nama`, b.bulan);
};

H['berkas.setujui'] = async (env, b, u) => {
  const r = await berkasById(env, b.id);
  if (!bisaSetujui(u, r)) fail('Hanya atasan langsung (atau admin) yang bisa menyetujui');
  if (r.status !== 'menunggu') fail('Berkas ini tidak sedang menunggu persetujuan');
  const fp = await ownFile(env, u, b.file_presensi, 'bukti');
  const fk = await ownFile(env, u, b.file_kinerja, 'bukti');
  await run(env, 'UPDATE files SET owner_nip = ? WHERE id IN (?, ?)', r.nip, fp.id, fk.id);
  const res = await run(env, `UPDATE berkas SET file_presensi = ?, file_kinerja = ?, status = 'disetujui', catatan = ?, approved_at = ?, approved_by = ?, updated_at = ?
    WHERE id = ? AND status = 'menunggu'`, fp.id, fk.id, str(b.catatan, 300), now(), u.username, now(), r.id);
  if (!res.meta.changes) { await removeFiles(env, [fp.id, fk.id]); fail('Berkas sudah diproses orang lain'); }
  await removeFiles(env, [r.file_presensi, r.file_kinerja]);
  await log(env, u.username, 'berkas.setujui', `${r.kode} ${r.nip} ${r.bulan}`);
  return berkasOut(u, await berkasById(env, r.id));
};

H['berkas.kembalikan'] = async (env, b, u) => {
  const r = await berkasById(env, b.id);
  if (!bisaSetujui(u, r)) fail('Hanya atasan langsung (atau admin) yang bisa mengembalikan');
  if (r.status !== 'menunggu') fail('Berkas ini tidak sedang menunggu persetujuan');
  const catatan = str(b.catatan, 300);
  if (!catatan) fail('Tulis alasan dikembalikan');
  await run(env, "UPDATE berkas SET status = 'dikembalikan', catatan = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?", catatan, u.username, now(), now(), r.id);
  await log(env, u.username, 'berkas.kembalikan', `${r.kode} ${r.nip} ${r.bulan}`);
  return berkasOut(u, await berkasById(env, r.id));
};

H['berkas.hapus'] = async (env, b, u) => {
  const r = await berkasById(env, b.id);
  if (u.role !== 'admin' && !(u.nip === r.nip && r.status !== 'disetujui')) fail('Tidak berhak menghapus berkas ini');
  await removeFiles(env, [r.file_presensi, r.file_kinerja]);
  await run(env, 'DELETE FROM berkas WHERE id = ?', r.id);
  await log(env, u.username, 'berkas.hapus', `${r.kode} ${r.nip} ${r.bulan}`);
  return true;
};

/* ---- Pengguna ---- */
H['user.list'] = async (env, b, u) => {
  needAdmin(u);
  return all(env, 'SELECT username, nama, role, nip, active, created_at FROM users ORDER BY role, username');
};

H['user.save'] = async (env, b, u) => {
  needAdmin(u);
  const o = b.user || {};
  const username = str(o.username, 30).toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail('Username 3–30 karakter: huruf kecil, angka, titik, minus');
  const role = o.role;
  if (role && !['admin', 'operator', 'pegawai'].includes(role)) fail('Role tidak valid');
  const nip = o.nip !== undefined ? cleanNip(o.nip) : undefined;
  if (nip) {
    if (!(await one(env, 'SELECT 1 FROM pegawai WHERE nip = ?', nip))) fail('NIP tidak ada di Data Pegawai');
    const dup = await one(env, 'SELECT username FROM users WHERE nip = ? AND username != ?', nip, username);
    if (dup) fail(`NIP sudah dipakai akun ${dup.username}`);
  }
  if (role === 'pegawai' && !nip) fail('Akun pegawai wajib terhubung ke NIP');
  if (o.password && String(o.password).length < 8) fail('Password minimal 8 karakter');
  const ex = await one(env, 'SELECT * FROM users WHERE username = ?', username);
  if (!ex) {
    if (!o.password) fail('Password wajib untuk pengguna baru');
    const salt = randomToken(12);
    await run(env, 'INSERT INTO users (username, nama, role, nip, salt, hash, active, created_at) VALUES (?,?,?,?,?,?,1,?)',
      username, str(o.nama, 80) || username, role || 'operator', nip || '', salt, await hashPass(String(o.password), salt), now());
    await log(env, u.username, 'user.tambah', username);
    return true;
  }
  if (username === u.username && (o.active === false || (role && role !== 'admin'))) fail('Tidak bisa menonaktifkan / menurunkan akun sendiri');
  const sets = [], args = [];
  if (o.nama !== undefined) { sets.push('nama = ?'); args.push(str(o.nama, 80)); }
  if (role) { sets.push('role = ?'); args.push(role); }
  if (nip !== undefined) { sets.push('nip = ?'); args.push(nip); }
  if (o.active !== undefined) { sets.push('active = ?'); args.push(o.active ? 1 : 0); }
  if (o.password) {
    const salt = randomToken(12);
    sets.push('salt = ?', 'hash = ?'); args.push(salt, await hashPass(String(o.password), salt));
  }
  if (sets.length) await run(env, `UPDATE users SET ${sets.join(', ')} WHERE username = ?`, ...args, username);
  await log(env, u.username, 'user.ubah', username);
  return true;
};

/** Buat akun untuk pegawai yang belum punya akun (username = NIP). Diproses bertahap agar hemat CPU Worker. */
H['user.bulk'] = async (env, b, u) => {
  needAdmin(u);
  const sisa = await all(env, `SELECT p.nip, p.nama FROM pegawai p WHERE p.deleted_at IS NULL AND NOT EXISTS
    (SELECT 1 FROM users x WHERE x.nip = p.nip OR x.username = p.nip) ORDER BY p.nama`);
  const batch = sisa.slice(0, 3);
  const out = [];
  for (const p of batch) {
    const pass = randomPass();
    const salt = randomToken(12);
    await run(env, 'INSERT INTO users (username, nama, role, nip, salt, hash, active, created_at) VALUES (?,?,?,?,?,?,1,?)',
      p.nip, p.nama, 'pegawai', p.nip, salt, await hashPass(pass, salt), now());
    out.push({ username: p.nip, nama: p.nama, password: pass });
  }
  if (out.length) await log(env, u.username, 'user.massal', `${out.length} akun`);
  return { dibuat: out, sisa: sisa.length - batch.length };
};

H['log.list'] = async (env, b, u) => {
  needAdmin(u);
  return all(env, 'SELECT waktu, username, aksi, detail FROM log ORDER BY id DESC LIMIT 300');
};

const PUBLIC = new Set(['login', 'setup']);

/* ---------------- Migrasi skema (database lama) ---------------- */
const MIGRASI_V2 = [ // soft delete
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)',
  'ALTER TABLE pegawai ADD COLUMN deleted_at TEXT', 'ALTER TABLE pegawai ADD COLUMN deleted_by TEXT',
  'ALTER TABLE dokumen ADD COLUMN deleted_at TEXT', 'ALTER TABLE dokumen ADD COLUMN deleted_by TEXT',
  'ALTER TABLE jurnal ADD COLUMN deleted_at TEXT', 'ALTER TABLE jurnal ADD COLUMN deleted_by TEXT'
];
const MIGRASI_V3 = [ // berkas bulanan + tiket QR
  "CREATE TABLE IF NOT EXISTS berkas ( id INTEGER PRIMARY KEY AUTOINCREMENT, kode TEXT NOT NULL UNIQUE, nip TEXT NOT NULL, bulan TEXT NOT NULL, nip_atasan TEXT DEFAULT '', persen_jam REAL, persen_hadir REAL, file_presensi INTEGER, file_kinerja INTEGER, status TEXT NOT NULL DEFAULT 'menunggu', catatan TEXT DEFAULT '', created_at TEXT, created_by TEXT, updated_at TEXT, approved_at TEXT, approved_by TEXT, UNIQUE (nip, bulan) )",
  'CREATE INDEX IF NOT EXISTS idx_berkas_bulan ON berkas(bulan)',
  'CREATE INDEX IF NOT EXISTS idx_berkas_atasan ON berkas(nip_atasan)'
];
const MIGRASI = [[2, MIGRASI_V2], [3, MIGRASI_V3]];
const SCHEMA_VERSION = 3;
let migrated = false;
async function migrate(env) {
  if (migrated) return;
  let v = 1;
  try { v = Number((await one(env, "SELECT value FROM meta WHERE key = 'schema'"))?.value || 1); } catch { /* tabel meta belum ada */ }
  for (const [ver, qs] of MIGRASI) {
    if (v >= ver) continue;
    for (const q of qs) {
      try { await run(env, q); } catch (e) {
        const m = String(e?.message || e);
        if (/no such table/i.test(m)) return; // database belum di-setup; tabel dibuat saat setup
        if (!/duplicate column|already exists/i.test(m)) throw e;
      }
    }
    await run(env, "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(ver));
    v = ver;
  }
  migrated = true;
}

/* ---------------- Router ---------------- */
function contentDisposition(name, inline = true) {
  const safe = String(name || 'file').replace(/[^\w.\- ]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name || 'file')}`;
}

async function streamFile(env, req, f, inline = true) {
  const res = await fetchFile(env, f);
  return new Response(res.body, {
    headers: {
      'Content-Type': f.mime,
      'Content-Disposition': contentDisposition(f.name, inline),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(env, req)
    }
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(env, req) });
    try {
      await migrate(env);
      if (url.pathname === '/api' && req.method === 'POST') {
        let body;
        try { body = await req.json(); } catch { return json(env, req, { ok: false, error: 'Permintaan tidak valid' }, 400); }
        const action = String(body.action || '');
        const h = H[action];
        if (!h) return json(env, req, { ok: false, error: 'Aksi tidak dikenal: ' + action }, 404);
        let user = null;
        if (!PUBLIC.has(action)) {
          const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
          user = await loadUser(env, token);
          if (!user) return json(env, req, { ok: false, error: 'AUTH', message: 'Sesi habis, silakan login lagi' }, 401);
        }
        return json(env, req, { ok: true, data: await h(env, body, user) });
      }

      const mFile = url.pathname.match(/^\/file\/(\d+)$/);
      if (mFile && req.method === 'GET') {
        const user = await loadUser(env, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
        if (!user) return json(env, req, { ok: false, error: 'AUTH' }, 401);
        const f = await getFile(env, mFile[1]);
        if (!(await canReadFile(env, user, f))) return json(env, req, { ok: false, error: 'Tidak berhak' }, 403);
        return streamFile(env, req, f, url.searchParams.get('dl') !== '1');
      }

      const mBukti = url.pathname.match(/^\/b\/([\w-]{16,40})$/);
      if (mBukti && req.method === 'GET') {
        const r = await one(env, 'SELECT * FROM bukti WHERE token = ? AND revoked = 0', mBukti[1]);
        if (!r) return new Response('Link bukti dukung tidak ditemukan atau sudah dicabut.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        const res = await streamFile(env, req, await getFile(env, r.file_id), true);
        res.headers.set('X-Robots-Tag', 'noindex, nofollow');
        return res;
      }

      if (url.pathname === '/' && req.method === 'GET') return json(env, req, { ok: true, data: { app: 'SISATPOLPP API' } });
      return json(env, req, { ok: false, error: 'Tidak ditemukan' }, 404);
    } catch (e) {
      if (/no such table/i.test(String(e?.message))) {
        return json(env, req, { ok: false, error: 'Database belum disiapkan. Klik "Pemasangan pertama? Buat admin" di halaman login.' }, 500);
      }
      const msg = e instanceof HttpError ? e.message : 'Kesalahan server: ' + (e?.message || e);
      return json(env, req, { ok: false, error: msg }, e instanceof HttpError ? 400 : 500);
    }
  }
};
