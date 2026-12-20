// Password (PBKDF2) & token sesi (HMAC-SHA256), semua pakai WebCrypto.
const enc = new TextEncoder();

export const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function randomToken(n = 24) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

export function randomPass() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(r, (x) => abc[x % abc.length]).join('');
}

export async function hashPass(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 10000 }, key, 256);
  return b64url(bits);
}

export function safeEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function signToken(env, user, hours = 12) {
  const body = b64url(enc.encode(JSON.stringify({ u: user.username, exp: Date.now() + hours * 3600e3 })));
  return body + '.' + (await hmac(env.TOKEN_SECRET, body));
}

export async function readToken(env, token) {
  if (!token || !String(token).includes('.')) return null;
  const [body, sig] = String(token).split('.');
  if (!safeEq(await hmac(env.TOKEN_SECRET, body), sig)) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}

export async function sha1hex(s) {
  const d = await crypto.subtle.digest('SHA-1', enc.encode(s));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}
