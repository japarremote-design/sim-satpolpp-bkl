// Bantuan umum naskah dinas (kop surat, teks terbungkus, blok tanda tangan) untuk pdf-lib.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { dataUrlToBytes } from './stamp.js';
import { tanggalPanjang, parseISO, terbilang } from './terbilang.js';

export const MM = 72 / 25.4;
export const A4 = [210 * MM, 297 * MM];

export const clean = (s) => String(s ?? '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\r/g, '')
  .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');

export function wrap(text, font, size, maxW) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = line ? line + ' ' + w : w;
      if (line && font.widthOfTextAtSize(t, size) > maxW) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

export async function baruDoc(judul) {
  const doc = await PDFDocument.create();
  doc.setTitle(clean(judul));
  doc.setCreator('SISATPOLPP');
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  return { doc, font, bold, italic };
}

let logoDefault = null;
async function bytesLogo(set) {
  if (set.logo) return { bytes: dataUrlToBytes(set.logo), png: set.logo.startsWith('data:image/png') };
  if (!logoDefault) {
    try { logoDefault = new Uint8Array(await (await fetch('/logo.png')).arrayBuffer()); } catch { logoDefault = new Uint8Array(); }
  }
  return logoDefault.length ? { bytes: logoDefault, png: true } : null;
}

/** Gambar kop surat; kembalikan posisi y di bawah garis kop */
export async function kop(ctx, page, set) {
  const { doc, font, bold } = ctx;
  const W = page.getWidth(), H = page.getHeight();
  const left = 20 * MM, right = W - 15 * MM;
  let y = H - 12 * MM;
  const lg = await bytesLogo(set);
  if (lg) {
    try {
      const img = lg.png ? await doc.embedPng(lg.bytes) : await doc.embedJpg(lg.bytes);
      const h = 72, w = (img.width / img.height) * h;
      page.drawImage(img, { x: left, y: y - h, width: w, height: h });
    } catch { /* logo rusak: lewati */ }
  }
  const cx = (left + 30 + right) / 2;
  const center = (t, size, f) => {
    t = clean(t); if (!t) return;
    page.drawText(t, { x: cx - f.widthOfTextAtSize(t, size) / 2, y, size, font: f });
  };
  y -= 14; center(set.kop1, 13.5, bold);
  y -= 19; center(set.kop2, 16.5, bold);
  if (set.alamat) { y -= 14; center(set.alamat, 10, font); }
  if (set.kontak) { y -= 12; center(set.kontak, 10, font); }
  y = Math.min(y - 10, H - 12 * MM - 78);
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 2.2, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: left, y: y - 3 }, end: { x: right, y: y - 3 }, thickness: 0.7, color: rgb(0, 0, 0) });
  return y - 3;
}

/**
 * Blok tanda tangan. who: {nama, pangkat, golongan, nip}; atas: baris-baris di atas (tempat/tanggal, jabatan)
 * Kembalikan y terbawah.
 */
export async function blokTtd(ctx, page, { cx, y, atas = [], who, img, size = 11.5, rata = 'tengah', x0 }) {
  const { doc, font, bold } = ctx;
  const lh = size * 1.3;
  const tulis = (t, f = font) => {
    t = clean(t);
    const w = f.widthOfTextAtSize(t, size);
    page.drawText(t, { x: rata === 'kiri' ? x0 : cx - w / 2, y, size, font: f });
    return w;
  };
  for (const l of atas) { tulis(l.t ?? l, l.bold ? bold : font); y -= lh; }
  const sigH = 58;
  const nameY = y - sigH;
  if (img) {
    try {
      const png = await doc.embedPng(dataUrlToBytes(img));
      let h = sigH, w = (png.width / png.height) * h;
      if (w > 170) { w = 170; h = (w * png.height) / png.width; }
      page.drawImage(png, { x: cx - w / 2, y: nameY + 8, width: w, height: h });
    } catch { /* */ }
  }
  y = nameY;
  const nama = who?.nama || '..............................';
  const w = clean(nama);
  const tw = bold.widthOfTextAtSize(w, size);
  page.drawText(w, { x: cx - tw / 2, y, size, font: bold });
  if (who?.nama) page.drawLine({ start: { x: cx - tw / 2, y: y - 2 }, end: { x: cx + tw / 2, y: y - 2 }, thickness: 0.7 });
  y -= lh;
  const pg = [who?.pangkat, who?.golongan].filter(Boolean).join(' / ');
  if (pg) { const t = clean(pg); page.drawText(t, { x: cx - font.widthOfTextAtSize(t, size) / 2, y, size, font }); y -= lh; }
  const nip = clean('NIP. ' + (who?.nip || ''));
  page.drawText(nip, { x: cx - font.widthOfTextAtSize(nip, size) / 2, y, size, font });
  return y - lh;
}

export const tglPanjang = (iso) => (iso ? tanggalPanjang(iso) : '..............................');

export function lamaHari(a, b) {
  if (!a || !b) return '';
  const n = Math.round((parseISO(b) - parseISO(a)) / 864e5) + 1;
  if (!(n > 0)) return '';
  return `${n} (${terbilang(n)}) hari`;
}

export const pangkatGol = (p) => [p?.pangkat, p?.golongan].filter(Boolean).join(' / ') || '-';
