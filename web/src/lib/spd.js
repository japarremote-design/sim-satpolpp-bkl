// Surat Perjalanan Dinas (SPD) — lembar depan (butir 1–10) & lembar belakang (I–VII), mengikuti format baku SPD.
import { rgb } from 'pdf-lib';
import { A4, MM, baruDoc, kop, wrap, clean, blokTtd, tglPanjang, lamaHari, pangkatGol } from './naskah.js';

const PERHATIAN = 'PPK yang menerbitkan SPD, pegawai yang melakukan perjalanan dinas, para pejabat yang mengesahkan tanggal berangkat/tiba, serta bendahara pengeluaran bertanggung jawab berdasarkan peraturan-peraturan Keuangan Negara apabila negara menderita rugi akibat kesalahan, kelalaian, dan kealpaannya.';
const DIPERIKSA = 'Telah diperiksa dengan keterangan bahwa perjalanan tersebut atas perintahnya dan semata-mata untuk kepentingan jabatan dalam waktu yang sesingkat-singkatnya.';

/**
 * d: { set, pelaksana: [pegawai], nomor, kodeNo, tingkat, maksud, alat, berangkat, tujuan, tglBerangkat, tglKembali,
 *      pengikut: [{nama, lahir, ket}], instansi, akun, keterangan, tempat, tanggal, ppk: pegawai, ppkLabel, ppkTtd }
 * Satu SPD (2 halaman) per pelaksana.
 */
export async function buatSPD(d) {
  const ctx = await baruDoc('Surat Perjalanan Dinas ' + (d.nomor || ''));
  for (const p of d.pelaksana.filter(Boolean)) {
    await lembarDepan(ctx, d, p);
    await lembarBelakang(ctx, d);
  }
  return ctx.doc.save();
}

async function lembarDepan(ctx, d, p) {
  const { doc, font, bold } = ctx;
  const page = doc.addPage(A4);
  const left = 20 * MM, right = A4[0] - 15 * MM;
  let y = (await kop(ctx, page, d.set)) - 18;
  const fs = 10.5, lh = 13.5;

  // blok kanan atas
  const bx = right - 190;
  for (const [k, v] of [['Lembar ke', ''], ['Kode No.', d.kodeNo || ''], ['Nomor', d.nomor || '']]) {
    page.drawText(k, { x: bx, y, size: fs, font }); page.drawText(': ' + clean(v || '..................................'), { x: bx + 60, y, size: fs, font });
    y -= lh;
  }
  y -= 8;
  const title = 'SURAT PERJALANAN DINAS (SPD)';
  const tw = bold.widthOfTextAtSize(title, 12.5);
  page.drawText(title, { x: (A4[0] - tw) / 2, y, size: 12.5, font: bold });
  page.drawLine({ start: { x: (A4[0] - tw) / 2, y: y - 2 }, end: { x: (A4[0] + tw) / 2, y: y - 2 }, thickness: 0.7 });
  y -= 18;

  const c0 = 22, c1 = 215;
  const xNo = left, xLbl = left + c0, xVal = left + c0 + c1, valW = right - xVal - 6, lblW = c1 - 6;
  const pengikut = (d.pengikut || []).filter((x) => x.nama);
  const rows = [
    ['1.', [d.ppkLabel || 'Pejabat Pembuat Komitmen'], [d.ppk?.nama || '']],
    ['2.', ['Nama/NIP Pegawai yang melaksanakan perjalanan dinas'], [`${p.nama}\nNIP. ${p.nip}`]],
    ['3.', ['a. Pangkat dan Golongan', 'b. Jabatan/Instansi', 'c. Tingkat Biaya Perjalanan Dinas'],
      ['a. ' + pangkatGol(p), 'b. ' + [p.jabatan, d.instansi].filter(Boolean).join(' / '), 'c. ' + (d.tingkat || '')]],
    ['4.', ['Maksud Perjalanan Dinas'], [d.maksud || '']],
    ['5.', ['Alat angkut yang dipergunakan'], [d.alat || '']],
    ['6.', ['a. Tempat berangkat', 'b. Tempat tujuan'], ['a. ' + (d.berangkat || ''), 'b. ' + (d.tujuan || '')]],
    ['7.', ['a. Lamanya Perjalanan Dinas', 'b. Tanggal berangkat', 'c. Tanggal harus kembali/tiba di tempat baru *)'],
      ['a. ' + lamaHari(d.tglBerangkat, d.tglKembali), 'b. ' + (d.tglBerangkat ? tglPanjang(d.tglBerangkat) : ''), 'c. ' + (d.tglKembali ? tglPanjang(d.tglKembali) : '')]],
    ['8.', ['Pengikut :   Nama'], null], // tabel khusus
    ['9.', ['Pembebanan Anggaran', 'a. Instansi', 'b. Akun'], ['', 'a. ' + (d.instansi || ''), 'b. ' + (d.akun || '')]],
    ['10.', ['Keterangan lain-lain'], [d.keterangan || '']]
  ];
  const line = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.6, color: rgb(0, 0, 0) });
  const top = y;
  for (const [no, lbl, val] of rows) {
    if (val === null) {
      // butir 8: pengikut
      const list = pengikut.length ? pengikut : [{}, {}];
      const h = (list.length + 1) * lh + 6;
      const xTgl = xVal, xKet = xVal + valW * 0.55;
      page.drawText(no, { x: xNo + 3, y: y - lh + 3, size: fs, font });
      page.drawText('Pengikut :   Nama', { x: xLbl + 3, y: y - lh + 3, size: fs, font });
      page.drawText('Tanggal Lahir', { x: xTgl + 3, y: y - lh + 3, size: fs, font });
      page.drawText('Keterangan', { x: xKet + 3, y: y - lh + 3, size: fs, font });
      list.forEach((x, i) => {
        const yy = y - lh * (i + 2) + 3;
        page.drawText(`${i + 1}. ${clean(x.nama || '')}`, { x: xLbl + 3, y: yy, size: fs, font });
        page.drawText(clean(x.lahir || ''), { x: xTgl + 3, y: yy, size: fs, font });
        page.drawText(clean(x.ket || ''), { x: xKet + 3, y: yy, size: fs, font });
      });
      line(xKet, y, xKet, y - h);
      line(xVal, y, xVal, y - h); line(xLbl, y, xLbl, y - h);
      y -= h; line(left, y, right, y);
      continue;
    }
    const L = lbl.flatMap((t) => wrap(t, font, fs, lblW));
    const V = val.flatMap((t) => wrap(t, font, fs, valW));
    const h = Math.max(L.length, V.length) * lh + 6;
    page.drawText(no, { x: xNo + 3, y: y - lh + 3, size: fs, font });
    L.forEach((t, i) => page.drawText(t, { x: xLbl + 3, y: y - lh * (i + 1) + 3, size: fs, font }));
    V.forEach((t, i) => page.drawText(t, { x: xVal + 3, y: y - lh * (i + 1) + 3, size: fs, font: no === '2.' && i === 0 ? bold : font }));
    line(xLbl, y, xLbl, y - h); line(xVal, y, xVal, y - h);
    y -= h; line(left, y, right, y);
  }
  page.drawRectangle({ x: left, y, width: right - left, height: top - y, borderWidth: 0.8, borderColor: rgb(0, 0, 0) });
  y -= 12;
  page.drawText('*) Coret yang tidak perlu', { x: left, y, size: 9, font: ctx.italic });
  y -= 22;

  const x0 = left + (right - left) * 0.55, cx = x0 + (right - x0) / 2;
  page.drawText('Dikeluarkan di', { x: x0, y, size: fs, font }); page.drawText(': ' + clean(d.tempat || 'Bangkalan'), { x: x0 + 72, y, size: fs, font }); y -= lh;
  page.drawText('Tanggal', { x: x0, y, size: fs, font }); page.drawText(': ' + tglPanjang(d.tanggal), { x: x0 + 72, y, size: fs, font }); y -= lh + 4;
  await blokTtd(ctx, page, { cx, y, atas: [{ t: d.ppkLabel || 'Pejabat Pembuat Komitmen', bold: true }], who: d.ppk, img: d.ppkTtd, size: fs });
}

async function lembarBelakang(ctx, d) {
  const { doc, font, bold } = ctx;
  const page = doc.addPage(A4);
  const left = 20 * MM, right = A4[0] - 15 * MM, mid = (left + right) / 2;
  const fs = 10, lh = 13;
  let y = A4[1] - 18 * MM;
  const line = (x1, y1, x2, y2, t = 0.6) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: rgb(0, 0, 0) });
  const top = y;
  const ppkNama = d.ppk?.nama || '';
  const ppkNip = d.ppk?.nip || '';

  // isi satu sel: baris label:nilai lalu ruang tanda tangan
  const sel = (x, yTop, items, { roman, ttdNama, ttdNip, kepala = true } = {}) => {
    let yy = yTop - lh;
    if (roman) page.drawText(roman, { x: x + 4, y: yy, size: fs, font: bold });
    const xl = x + 26, xc = xl + 92, xv = xc + 6;
    for (const [k, v] of items) {
      page.drawText(k, { x: xl, y: yy, size: fs, font });
      page.drawText(':', { x: xc, y: yy, size: fs, font });
      wrap(v || '', font, fs, mid - left - (xv - x) - 6).forEach((t, i) => { if (i) yy -= lh; page.drawText(t, { x: xv, y: yy, size: fs, font }); });
      yy -= lh;
    }
    if (kepala) {
      yy -= lh * 2.4;
      const nm = clean(ttdNama ? ttdNama : '(...................................)');
      const cx = xl + (mid - left - 26) / 2;
      page.drawText(nm, { x: cx - (ttdNama ? bold : font).widthOfTextAtSize(nm, fs) / 2, y: yy, size: fs, font: ttdNama ? bold : font });
      yy -= lh;
      const n = clean('NIP. ' + (ttdNip || ''));
      page.drawText(n, { x: cx - font.widthOfTextAtSize(n, fs) / 2, y: yy, size: fs, font });
    }
  };

  const H = 120;
  // I
  sel(mid, y, [['Berangkat dari', d.berangkat || ''], ['Ke', d.tujuan || ''], ['Pada tanggal', d.tglBerangkat ? tglPanjang(d.tglBerangkat) : ''], ['Kepala', d.ppkLabel || 'PPK']],
    { roman: 'I.', ttdNama: ppkNama, ttdNip: ppkNip });
  y -= H; line(left, y, right, y);
  // II–IV
  for (const r of ['II.', 'III.', 'IV.']) {
    const pertama = r === 'II.';
    sel(left, y, [['Tiba di', pertama ? d.tujuan || '' : ''], ['Pada tanggal', ''], ['Kepala', '']], { roman: r });
    sel(mid, y, [['Berangkat dari', pertama ? d.tujuan || '' : ''], ['Ke', pertama ? d.berangkat || '' : ''], ['Pada tanggal', ''], ['Kepala', '']]);
    y -= H; line(left, y, right, y);
  }
  // V
  sel(left, y, [['Tiba kembali di', d.berangkat || ''], ['Pada tanggal', d.tglKembali ? tglPanjang(d.tglKembali) : '']], { roman: 'V.', ttdNama: ppkNama, ttdNip: ppkNip });
  let yy = y - lh;
  wrap(DIPERIKSA, font, fs, right - mid - 12).forEach((t) => { page.drawText(t, { x: mid + 6, y: yy, size: fs, font }); yy -= lh; });
  yy -= lh * 0.4;
  const lbl = clean(d.ppkLabel || 'Pejabat Pembuat Komitmen');
  const cxr = mid + (right - mid) / 2;
  page.drawText(lbl, { x: cxr - bold.widthOfTextAtSize(lbl, fs) / 2, y: yy, size: fs, font: bold });
  yy -= lh * 3.2;
  const nm = clean(ppkNama || '(...................................)');
  page.drawText(nm, { x: cxr - (ppkNama ? bold : font).widthOfTextAtSize(nm, fs) / 2, y: yy, size: fs, font: ppkNama ? bold : font });
  yy -= lh;
  const ni = clean('NIP. ' + ppkNip);
  page.drawText(ni, { x: cxr - font.widthOfTextAtSize(ni, fs) / 2, y: yy, size: fs, font });
  y -= H + 14; line(left, y, right, y);
  const midBottom = y;
  // VI
  page.drawText('VI.', { x: left + 4, y: y - lh, size: fs, font: bold });
  page.drawText('Catatan Lain-lain', { x: left + 26, y: y - lh, size: fs, font });
  y -= 36; line(left, y, right, y);
  // VII
  page.drawText('VII.', { x: left + 4, y: y - lh, size: fs, font: bold });
  page.drawText('PERHATIAN :', { x: left + 26, y: y - lh, size: fs, font: bold });
  let y7 = y - lh * 2;
  wrap(PERHATIAN, font, fs, right - left - 32).forEach((t) => { page.drawText(t, { x: left + 26, y: y7, size: fs, font }); y7 -= lh; });
  y = y7 - 4;
  line(mid, top, mid, midBottom);
  page.drawRectangle({ x: left, y, width: right - left, height: top - y, borderWidth: 0.8, borderColor: rgb(0, 0, 0) });
}
