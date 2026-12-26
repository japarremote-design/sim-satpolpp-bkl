// Surat Tugas (format umum naskah dinas Perangkat Daerah) — bisa direvisi mengikuti format kantor.
import { rgb } from 'pdf-lib';
import { A4, MM, baruDoc, kop, wrap, clean, blokTtd, tglPanjang, pangkatGol } from './naskah.js';

/**
 * d: { set, nomor, dasar: [string], pegawai: [pegawai], untuk: [string], tempat, tanggal(ISO),
 *      penandatangan: pegawai, jabatanTtd, ttdImg }
 */
export async function buatSuratTugas(d) {
  const ctx = await baruDoc('Surat Tugas ' + (d.nomor || ''));
  const { doc, font, bold } = ctx;
  const size = 11.5, lh = 16;
  const left = 25 * MM, right = A4[0] - 20 * MM, maxW = right - left;
  let page = doc.addPage(A4);
  let y = (await kop(ctx, page, d.set)) - 26;

  const ensure = (h) => { if (y - h < 22 * MM) { page = doc.addPage(A4); y = A4[1] - 25 * MM; } };
  const center = (t, f, s) => { t = clean(t); const w = f.widthOfTextAtSize(t, s); page.drawText(t, { x: (A4[0] - w) / 2, y, size: s, font: f }); return w; };

  const w = center('SURAT TUGAS', bold, 13);
  page.drawLine({ start: { x: (A4[0] - w) / 2, y: y - 2 }, end: { x: (A4[0] + w) / 2, y: y - 2 }, thickness: 0.8 });
  y -= 15;
  center('Nomor : ' + (d.nomor || '...........................'), font, size);
  y -= lh * 2;

  const labelX = left, colonX = left + 62, valX = left + 72, valW = right - valX;

  // daftar bernomor dengan indent gantung
  const daftar = (label, items) => {
    const list = items.map((s) => String(s).trim()).filter(Boolean);
    if (!list.length) list.push('-');
    let first = true;
    list.forEach((it, i) => {
      const lines = wrap(it, font, size, valW - 16);
      ensure(lh * Math.min(lines.length, 3));
      if (first) { page.drawText(label, { x: labelX, y, size, font }); page.drawText(':', { x: colonX, y, size, font }); first = false; }
      if (list.length > 1) page.drawText(`${i + 1}.`, { x: valX, y, size, font });
      lines.forEach((l, j) => {
        if (j) { y -= lh; ensure(lh); }
        page.drawText(l, { x: valX + (list.length > 1 ? 16 : 0), y, size, font });
      });
      y -= lh;
    });
    y -= 6;
  };

  daftar('Dasar', d.dasar);
  ensure(lh * 3);
  y -= 4; center('MEMERINTAHKAN :', bold, size); y -= lh * 1.6;

  // Kepada
  const peg = d.pegawai.filter(Boolean);
  page.drawText('Kepada', { x: labelX, y, size, font }); page.drawText(':', { x: colonX, y, size, font });
  if (peg.length <= 3) {
    const subL = valX + (peg.length > 1 ? 16 : 0), subC = subL + 82, subV = subC + 8;
    peg.forEach((p, i) => {
      ensure(lh * 4);
      if (peg.length > 1) page.drawText(`${i + 1}.`, { x: valX, y, size, font });
      for (const [k, v] of [['Nama', p.nama], ['Pangkat/Gol.', pangkatGol(p)], ['NIP', p.nip], ['Jabatan', p.jabatan || '-']]) {
        page.drawText(k, { x: subL, y, size, font }); page.drawText(':', { x: subC, y, size, font });
        const ls = wrap(v, k === 'Nama' ? bold : font, size, right - subV);
        ls.forEach((l, j) => { if (j) y -= lh; page.drawText(l, { x: subV, y, size, font: k === 'Nama' ? bold : font }); });
        y -= lh;
      }
      y -= 4;
    });
    if (!peg.length) { page.drawText('-', { x: valX, y, size, font }); y -= lh; }
  } else {
    // tabel bila lebih dari 3 orang
    y -= 4;
    const cols = [['No', 24], ['Nama / NIP', 170], ['Pangkat/Gol.', 110], ['Jabatan', right - left - 304]];
    const fs = 10, plh = 12.5;
    const row = (cells, f) => {
      const lines = cells.map((c, i) => wrap(c, f, fs, cols[i][1] - 6));
      const h = Math.max(...lines.map((l) => l.length)) * plh + 6;
      ensure(h);
      let x = left;
      page.drawRectangle({ x: left, y: y - h, width: right - left, height: h, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
      lines.forEach((ls, i) => {
        if (i) page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.6 });
        ls.forEach((l, j) => page.drawText(l, { x: x + 3, y: y - 3 - fs - j * plh + 1, size: fs, font: f }));
        x += cols[i][1];
      });
      y -= h;
    };
    y -= lh - 4;
    row(cols.map((c) => c[0]), bold);
    peg.forEach((p, i) => row([String(i + 1), `${p.nama}\nNIP. ${p.nip}`, pangkatGol(p), p.jabatan || '-'], font));
    y -= 10;
  }
  y -= 4;
  daftar('Untuk', d.untuk);
  ensure(lh * 2);
  const penutup = 'Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.';
  wrap(penutup, font, size, maxW).forEach((l) => { page.drawText(l, { x: left, y, size, font }); y -= lh; });
  y -= lh;

  // tanda tangan
  ensure(170);
  const x0 = left + maxW * 0.5;
  const cx = x0 + (right - x0) / 2;
  page.drawText('Dikeluarkan di', { x: x0, y, size, font }); page.drawText(': ' + clean(d.tempat || 'Bangkalan'), { x: x0 + 80, y, size, font }); y -= lh;
  page.drawText('Pada tanggal', { x: x0, y, size, font }); page.drawText(': ' + tglPanjang(d.tanggal), { x: x0 + 80, y, size, font });
  y -= 6;
  page.drawLine({ start: { x: x0, y }, end: { x: right, y }, thickness: 0.6 });
  y -= lh;
  const jab = String(d.jabatanTtd || '').split('\n').filter(Boolean).map((t) => ({ t, bold: true }));
  await blokTtd(ctx, page, { cx, y, atas: jab, who: d.penandatangan, img: d.ttdImg, size });
  return doc.save();
}
