// Cloudinary: upload bertanda tangan (dari browser), unduh privat (lewat Worker), hapus.
import { sha1hex, safeEq } from './auth.js';

const api = (env) => (env.CLD_API || 'https://api.cloudinary.com').replace(/\/$/, '');

/** Tanda tangan standar API Cloudinary: param diurutkan, "k=v&k=v" + secret, SHA-1 hex */
export async function apiSign(params, secret) {
  const str = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return sha1hex(str + secret);
}

export const RAW_MIME = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
export const IMAGE_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);

export async function signUpload(env, kind, mime) {
  const resource_type = RAW_MIME.has(mime) ? 'raw' : 'image';
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder: `${env.CLD_FOLDER || 'sisatpolpp'}/${kind}`, timestamp, type: 'private' };
  const signature = await apiSign(params, env.CLOUDINARY_API_SECRET);
  return {
    url: `${api(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${resource_type}/upload`,
    fields: { ...params, api_key: env.CLOUDINARY_API_KEY, signature },
    resource_type
  };
}

/** Respons upload Cloudinary memuat signature = SHA-1("public_id=..&version=.." + secret) */
export async function verifyUpload(env, r) {
  if (!r || !r.public_id || !r.version || !r.signature) return false;
  const expect = await sha1hex(`public_id=${r.public_id}&version=${r.version}${env.CLOUDINARY_API_SECRET}`);
  return safeEq(expect, r.signature) && r.type === 'private';
}

export async function downloadUrl(env, f) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = {
    public_id: f.public_id,
    format: f.resource_type === 'raw' ? undefined : f.format,
    type: 'private',
    timestamp,
    expires_at: timestamp + 300
  };
  const signature = await apiSign(params, env.CLOUDINARY_API_SECRET);
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  q.set('api_key', env.CLOUDINARY_API_KEY);
  q.set('signature', signature);
  return `${api(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${f.resource_type}/download?${q}`;
}

export async function fetchFile(env, f) {
  const res = await fetch(await downloadUrl(env, f));
  if (!res.ok) throw new Error(`Gagal mengambil file dari penyimpanan (${res.status})`);
  return res;
}

export async function destroy(env, f) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: f.public_id, type: 'private', timestamp, invalidate: 'true' };
  const signature = await apiSign(params, env.CLOUDINARY_API_SECRET);
  const body = new FormData();
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  body.set('api_key', env.CLOUDINARY_API_KEY);
  body.set('signature', signature);
  try {
    await fetch(`${api(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${f.resource_type}/destroy`, { method: 'POST', body });
  } catch { /* abaikan; baris DB tetap dihapus */ }
}

/* ---- Admin API (Basic auth) ---- */
const basic = (env) => 'Basic ' + btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`);

export async function usage(env) {
  const res = await fetch(`${api(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/usage`, { headers: { Authorization: basic(env) } });
  if (!res.ok) throw new Error(`Penyimpanan file tidak merespons (${res.status})`);
  return res.json();
}

/** Hapus banyak file sekaligus (maks 100 per panggilan) — hemat subrequest Worker */
export async function bulkDestroy(env, files) {
  const groups = {};
  files.forEach((f) => (groups[f.resource_type] = groups[f.resource_type] || []).push(f.public_id));
  for (const [rt, ids] of Object.entries(groups)) {
    for (let i = 0; i < ids.length; i += 100) {
      const q = new URLSearchParams();
      ids.slice(i, i + 100).forEach((id) => q.append('public_ids[]', id));
      q.set('invalidate', 'true');
      const res = await fetch(`${api(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/resources/${rt}/private?${q}`, {
        method: 'DELETE', headers: { Authorization: basic(env) }
      });
      if (!res.ok) throw new Error(`Gagal menghapus file di penyimpanan (${res.status})`);
    }
  }
}
