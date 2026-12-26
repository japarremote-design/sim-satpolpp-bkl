// Surat Tugas / Surat Perintah Tugas — mengikuti contoh format Satpol PP Kabupaten Bangkalan.
import { rgb } from 'pdf-lib';
import { A4, F4, MM, baruDoc, kop, wrap, clean, blokTtd, tglPanjang, pangkatGol, paragraf, nipSpasi } from './naskah.js';

export const JUDUL_ST = ['SURAT TUGAS', 'SURAT PERINTAH TUGAS'];
export const BATAS_KEPADA = 3; // lebih dari ini → "(Daftar Nama Terlampir)"

const titleCase = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const KV = /^([^:]{1,24}?)\s*:\s*(.*)$/; // baris "Label : isi" dalam kolom Untuk

/**
 * d: { set, judul, nomor, dasar: [string], pegawai: [pegawai], untuk: string (multi-baris),
 *      penutup: bool, judulLampiran: string, tempat, tanggal(ISO), penandatangan, jabatanTtd, ttdImg }
 */
export async function buatSuratTugas(d) {
  const judul = JUDUL_ST.includes(d.judul) ? d.judul : JUDUL_ST[0];
  const ctx = await baruDoc(titleCase(judul) + ' ' + (d.nomor || ''));
  const { doc, sans: font, sansB: bold, sansI: italic } = ctx;
  const size = 11, lh = 16;
  const P = d.kertas === 'F4' ? F4 : A4;
  const left = 25 * MM, right = P[0] - 20 * MM;
  let page = doc.addPage(P);
  let y = (await kop(ctx, page, d.set)) - 24;

  const baru = () => { page = doc.addPage(P); y = P[1] - 25 * MM; return { page, y }; };
  const ensure = (h) => (y - h < 20 * MM ? baru() : null);
  const tulis = (t, x, f = font, s = size) => page.drawText(clean(t), { x, y, size: s, font: f });
  const tengah = (t, f, s = size, garis = false) => {
    t = clean(t); const w = f.widthOfTextAtSize(t, s); const x = (P[0] - w) / 2;
    page.drawText(t, { x, y, size: s, font: f });
    if (garis) page.drawLine({ start: { x, y: y - 2 }, end: { x: x + w, y: y - 2 }, thickness: 0.8 });
  };

  const nomorTxt = d.nomor || '...........................';
  tengah(judul, bold, 12, true); y -= 15;
  tengah(`${judul === 'SURAT TUGAS' ? 'NOMOR' : 'Nomor'} : ${nomorTxt}`, font); y -= lh * 2;

  const colonX = left + 58, valX = left + 68, numW = 16;
  const label = (t) => { tulis(t, left); tulis(':', colonX); };

  // Dasar — selalu bernomor
  const dasar = d.dasar.map((s) => String(s).trim()).filter(Boolean);
  label('Dasar');
  if (!dasar.length) { tulis('-', valX); y -= lh; }
  dasar.forEach((t, i) => {
    ensure(lh * 2);
    tulis(`${i + 1}.`, valX);
    ({ page, y } = paragraf(page, t, { x: valX + numW, y, w: right - valX - numW, font, size, lh, ensure: () => ensure(lh) }));
    y -= 3;
  });
  y -= lh * 0.8;

  // MEMERINTAHKAN / MENUGASKAN
  ensure(lh * 4);
  if (judul === 'SURAT TUGAS') tengah('MEMERINTAHKAN :', bold);
  else tengah('M E N U G A S K A N :', bold, size, true);
  y -= lh * 1.6;

  // Kepada
  const peg = d.pegawai.filter(Boolean);
  const lampiran = peg.length > BATAS_KEPADA;
  label('Kepada');
  if (lampiran) { tulis('(Daftar Nama Terlampir)', valX, italic); y -= lh; }
  else if (!peg.length) { tulis('-', valX); y -= lh; }
  else {
    const subL = valX + numW, subC = subL + 72, subV = subC + 8;
    peg.forEach((p, i) => {
      ensure(lh * 4);
      tulis(`${i + 1}.`, valX);
      for (const [k, v] of [['Nama', p.nama], ['Pangkat/Gol', pangkatGol(p)], ['NIP', nipSpasi(p.nip)], ['Jabatan', p.jabatan || '-']]) {
        tulis(k, subL); tulis(':', subC);
        wrap(v, font, size, right - subV).forEach((l, j) => { if (j) y -= lh; tulis(l, subV); });
        y -= lh;
      }
      y -= 4;
    });
  }
  y -= lh * 0.6;

  // Untuk — paragraf rata kiri-kanan; baris "Label : isi" disusun sejajar
  ensure(lh * 2);
  label('Untuk');
  const untuk = String(d.untuk || '').split('\n').map((s) => s.trim());
  while (untuk.length && !untuk[untuk.length - 1]) untuk.pop();
  if (!untuk.filter(Boolean).length) { tulis('-', valX); y -= lh; }
  const kvW = Math.max(0, ...untuk.map((t) => KV.exec(t)).filter(Boolean).map((m) => font.widthOfTextAtSize(clean(m[1]), size)));
  for (const t of untuk) {
    if (!t) { y -= lh * 0.5; continue; }
    const m = KV.exec(t);
    if (m && !/^https?$/i.test(m[1])) {
      ensure(lh);
      const kx = valX + 4, cxx = kx + kvW + 10;
      tulis(m[1], kx); tulis(':', cxx);
      wrap(m[2], font, size, right - cxx - 10).forEach((l, j) => { if (j) { y -= lh; ensure(lh); } tulis(l, cxx + 10); });
      y -= lh;
    } else ({ page, y } = paragraf(page, t, { x: valX, y, w: right - valX, font, size, lh, ensure: () => ensure(lh) }));
  }
  if (d.penutup) {
    y -= lh * 0.6;
    ({ page, y } = paragraf(page, `Demikian ${titleCase(judul)} ini dibuat untuk dapatnya dilaksanakan dengan penuh tanggung jawab dan dipergunakan sebagaimana mestinya.`,
      { x: valX, y, w: right - valX, font, size, lh, indent: 0, ensure: () => ensure(lh) }));
  }
  y -= lh;

  const pengesahan = async () => {
    ensure(190);
    const x0 = left + (right - left) * 0.5;
    const cx = x0 + (right - x0) / 2;
    tulis('Dikeluarkan di', x0); tulis(': ' + clean(d.tempat || 'Bangkalan'), x0 + 78); y -= 14;
    tulis('Pada Tanggal', x0); tulis(': ' + tglPanjang(d.tanggal), x0 + 78);
    const wT = 78 + font.widthOfTextAtSize(': ' + tglPanjang(d.tanggal), size);
    page.drawLine({ start: { x: x0, y: y - 2 }, end: { x: x0 + wT, y: y - 2 }, thickness: 0.7 });
    y -= lh * 1.8;
    const jab = String(d.jabatanTtd || '').split('\n').filter(Boolean);
    await blokTtd(ctx, page, { cx, y, atas: jab, who: d.penandatangan, img: d.ttdImg, size, f: font, fb: bold, namaBold: false, pangkatSaja: true, sigH: 62 });
  };

  if (!lampiran) { await pengesahan(); return doc.save(); }
  await pengesahan();

  // ===== Lampiran: daftar nama =====
  baru();
  const lx = left + (right - left) * 0.52;
  tulis(`Lampiran ${titleCase(judul)}`, lx); y -= 14;
  tulis('Tanggal', lx); tulis(': ' + tglPanjang(d.tanggal), lx + 50); y -= 14;
  tulis('Nomor', lx); tulis(': ' + nomorTxt, lx + 50); y -= lh * 2;
  const jl = String(d.judulLampiran || 'DAFTAR NAMA PEGAWAI\nSATUAN POLISI PAMONG PRAJA KABUPATEN BANGKALAN').split('\n').filter((s) => s.trim());
  for (const t of jl) { tengah(t.trim().toUpperCase(), bold, 10.5); y -= lh; }
  y -= 8;

  const fs = 10, W = right - left;
  const cols = [32, (W - 32) * 0.55, (W - 32) * 0.45];
  const row = (cells, f, h, center) => {
    let x = left;
    page.drawRectangle({ x: left, y: y - h, width: W, height: h, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
    cells.forEach((c, i) => {
      if (i) page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.6 });
      const t = clean(c);
      const tw = f.widthOfTextAtSize(t, fs);
      const tx = center[i] ? x + (cols[i] - tw) / 2 : x + 5;
      page.drawText(t, { x: tx, y: y - h / 2 - fs * 0.35, size: fs, font: f });
      x += cols[i];
    });
    y -= h;
  };
  const kepala = () => { row(['NO', 'NAMA', 'NIP/NIK'], bold, 20, [1, 1, 1]); row(['1', '2', '3'], bold, 14, [1, 1, 1]); };
  kepala();
  peg.forEach((p, i) => {
    if (y - 22 < 20 * MM) { baru(); kepala(); }
    const nm = wrap(p.nama, font, fs, cols[1] - 10)[0];
    row([String(i + 1), nm, nipSpasi(p.nip)], font, 22, [1, 0, 1]);
  });
  y -= lh * 1.5;
  await pengesahan();
  return doc.save();
}
