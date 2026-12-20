// Generator PDF "Surat Pernyataan Tidak Melakukan E-Presensi" (mengikuti format docx klien).
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { tanggalTerbilang, tanggalPanjang } from './terbilang.js';
import { dataUrlToBytes } from './stamp.js';

const MM = 72 / 25.4;
const clean = (s) => String(s ?? '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

export const JENIS_PRESENSI = ['masuk kerja', 'pulang kerja', 'masuk kerja dan pulang kerja'];

function wrap(text, font, size, maxW) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = [];
  for (const w of words) {
    const test = [...cur, w].join(' ');
    if (cur.length && font.widthOfTextAtSize(test, size) > maxW) { lines.push(cur); cur = [w]; }
    else cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}

function drawJustified(page, text, { x, y, maxW, font, size, lh }) {
  const lines = wrap(text, font, size, maxW);
  lines.forEach((words, i) => {
    const last = i === lines.length - 1;
    if (last || words.length === 1) {
      page.drawText(words.join(' '), { x, y, size, font });
    } else {
      const wordsW = words.reduce((s, w) => s + font.widthOfTextAtSize(w, size), 0);
      const gap = (maxW - wordsW) / (words.length - 1);
      let cx = x;
      words.forEach((w) => { page.drawText(w, { x: cx, y, size, font }); cx += font.widthOfTextAtSize(w, size) + gap; });
    }
    y -= lh;
  });
  return y;
}

/**
 * @param d {pegawai, atasan, tanggal(ISO), jenis, alasan, tempat, tanggalSurat(ISO), ttdPegawai?, ttdAtasan?}
 */
export async function buatSuratPresensi(d) {
  const doc = await PDFDocument.create();
  doc.setTitle('Surat Pernyataan Tidak Melakukan E-Presensi - ' + clean(d.pegawai.nama));
  doc.setCreator('SISATPOLPP');
  const page = doc.addPage([210 * MM, 297 * MM]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const size = 12, lh = 18;
  const left = 30 * MM, right = 210 * MM - 25 * MM, maxW = right - left;
  let y = 297 * MM - 30 * MM;

  // Judul
  const title = 'SURAT PERNYATAAN';
  const tw = bold.widthOfTextAtSize(title, 14);
  page.drawText(title, { x: (210 * MM - tw) / 2, y, size: 14, font: bold });
  page.drawLine({ start: { x: (210 * MM - tw) / 2, y: y - 2 }, end: { x: (210 * MM + tw) / 2, y: y - 2 }, thickness: 0.8 });
  y -= lh * 2.5;

  page.drawText('Yang bertanda tangan dibawah ini:', { x: left, y, size, font });
  y -= lh * 1.4;

  const p = d.pegawai;
  const pangkatGol = [p.pangkat, p.golongan].filter(Boolean).join(' / ') || '-';
  const rows = [['Nama', p.nama], ['NIP', p.nip], ['Pangkat/Golongan', pangkatGol], ['Jabatan', p.jabatan || '-'], ['Unit Kerja', p.unit_kerja || '-']];
  const colon = left + 38 * MM, val = colon + 4 * MM;
  for (const [k, v] of rows) {
    page.drawText(k, { x: left, y, size, font });
    page.drawText(':', { x: colon, y, size, font });
    const ls = wrap(v, font, size, right - val);
    ls.forEach((w, i) => page.drawText(w.join(' '), { x: val, y: y - i * lh, size, font }));
    y -= lh * Math.max(1, ls.length);
  }
  y -= lh * 0.6;

  const isi = `Dengan ini menyatakan bahwa pada ${tanggalTerbilang(d.tanggal)} tidak melakukan perekaman kehadiran (${d.jenis}) dikarenakan ${String(d.alasan || '').trim() || '-'}.`;
  y = drawJustified(page, isi, { x: left, y, maxW, font, size, lh: lh * 1.15 });
  y -= lh * 0.5;
  const penutup = 'Demikian surat pernyataan ini saya buat dengan sesungguhnya dengan mengingat sumpah jabatan dan apabila di kemudian hari ternyata isi surat keterangan ini tidak benar yang mengakibatkan kerugian bagi Negara, maka saya bersedia menanggung kerugian tersebut.';
  y = drawJustified(page, penutup, { x: left, y, maxW, font, size, lh: lh * 1.15 });
  y -= lh * 2;

  // Blok tanda tangan dua kolom
  const colW = maxW / 2;
  const cols = [
    { cx: left + colW / 2, l1: 'Mengetahui', l2: 'Atasan Langsung', who: d.atasan, img: d.ttdAtasan },
    { cx: left + colW + colW / 2, l1: `${clean(d.tempat || 'Bangkalan')}, ${tanggalPanjang(d.tanggalSurat)}`, l2: 'Yang Membuat Pernyataan', who: p, img: d.ttdPegawai }
  ];
  const center = (t, cx, yy, f = font) => {
    t = clean(t);
    page.drawText(t, { x: cx - f.widthOfTextAtSize(t, size) / 2, y: yy, size, font: f });
    return f.widthOfTextAtSize(t, size);
  };
  const sigH = 62;
  for (const c of cols) {
    let yy = y;
    center(c.l1, c.cx, yy); yy -= lh;
    center(c.l2, c.cx, yy); yy -= lh;
    const nameY = yy - sigH - 6;
    if (c.img) {
      const png = await doc.embedPng(dataUrlToBytes(c.img));
      let h = sigH, w = (png.width / png.height) * h;
      if (w > colW - 20) { w = colW - 20; h = w * png.height / png.width; }
      page.drawImage(png, { x: c.cx - w / 2, y: nameY + 12, width: w, height: h });
    }
    yy = nameY;
    const nama = c.who?.nama || '..............................';
    const w = center(nama, c.cx, yy, bold);
    if (c.who?.nama) page.drawLine({ start: { x: c.cx - w / 2, y: yy - 2 }, end: { x: c.cx + w / 2, y: yy - 2 }, thickness: 0.7 });
    yy -= lh;
    if (c.who?.pangkat) { center(c.who.pangkat, c.cx, yy); yy -= lh; }
    center('NIP. ' + (c.who?.nip || ''), c.cx, yy);
  }
  return doc.save();
}
