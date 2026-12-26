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
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansB = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, font, bold, italic, sans, sansB };
}

let logoDefault = null;
async function bytesLogo(set) {
  if (set.logo) return { bytes: dataUrlToBytes(set.logo), png: set.logo.startsWith('data:image/png') };
  if (!logoDefault) {
    try { logoDefault = new Uint8Array(await (await fetch('/logo-pemkab.png')).arrayBuffer()); } catch { logoDefault = new Uint8Array(); }
  }
  return logoDefault.length ? { bytes: logoDefault, png: true } : null;
}

/** Gambar kop surat (format kop resmi: logo Pemkab di kiri, teks rata tengah, garis bawah); kembalikan y di bawah garis */
export async function kop(ctx, page, set) {
  const { doc, sans, sansB } = ctx;
  const W = page.getWidth(), H = page.getHeight();
  const left = 20 * MM, right = W - 15 * MM;
  const topY = H - 12 * MM;
  const lg = await bytesLogo(set);
  let logoW = 0;
  if (lg) {
    try {
      const img = lg.png ? await doc.embedPng(lg.bytes) : await doc.embedJpg(lg.bytes);
      const h = 80, w = (img.width / img.height) * h;
      page.drawImage(img, { x: left + 4, y: topY - h - 2, width: w, height: h });
      logoW = w;
    } catch { /* logo rusak: lewati */ }
  }
  const cx = (left + logoW + 10 + right) / 2;
  let y = topY;
  const center = (t, size, f) => {
    t = clean(t); if (!t) return;
    let s = size;
    while (f.widthOfTextAtSize(t, s) > right - left - logoW - 20 && s > 7) s -= 0.5;
    page.drawText(t, { x: cx - f.widthOfTextAtSize(t, s) / 2, y, size: s, font: f });
  };
  y -= 14; center(set.kop1, 13, sans);
  y -= 19; center(set.kop2, 17.5, sansB);
  for (const t of [set.alamat, set.kontak, set.kontak2]) if (t) { y -= 14; center(t, 10.5, sans); }
  y = Math.min(y - 9, topY - 90);
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1.6, color: rgb(0, 0, 0) });
  return y - 2;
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
