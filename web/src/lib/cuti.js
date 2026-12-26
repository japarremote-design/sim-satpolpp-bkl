// Berkas cuti pegawai: Surat Pengantar (Kasatpol PP → Bupati), konsep Surat Izin Cuti (Sekda),
// dan Formulir Permintaan dan Pemberian Cuti (Anak Lampiran 1.b Peraturan BKN No. 24 Tahun 2017).
import { rgb } from 'pdf-lib';
import { A4, MM, baruDoc, kop, wrap, clean, blokTtd, tglPanjang, paragraf, rentangTgl } from './naskah.js';
import { terbilang } from './terbilang.js';

export const JENIS_CUTI = ['Cuti Tahunan', 'Cuti Besar', 'Cuti Sakit', 'Cuti Melahirkan', 'Cuti Karena Alasan Penting', 'Cuti di Luar Tanggungan Negara'];
export const STATUS_PEG = {
  PNS: 'Pegawai Negeri Sipil (PNS)',
  PPPK: 'Pegawai Pemerintah dengan Perjanjian Kerja (PPPK)',
  'PPPK PW': 'Pegawai Pemerintah dengan Perjanjian Kerja Paruh Waktu (P3K PW)'
};
export const KEPUTUSAN = ['DISETUJUI', 'PERUBAHAN', 'DITANGGUHKAN', 'TIDAK DISETUJUI'];
const CENTANG = 'V';

/**
 * d: { set, peg, status, masaKerja, jenis, alasan, lama, mulai, selesai, catatan: {n2, n1, n} (sisa),
 *      alamatCuti, telp, tanggal, nomorPengantar, nomorIzin, atasan, jabatanAtasan, putusAtasan, putusPejabat,
 *      ttdPegawai, ttdAtasan, dokumen: {pengantar, izin, formulir} }
 */
export async function buatBerkasCuti(d) {
  const ctx = await baruDoc(`Berkas ${d.jenis} ${d.peg?.nama || ''}`);
  if (d.dokumen.pengantar) await pengantar(ctx, d);
  if (d.dokumen.izin) await izin(ctx, d);
  if (d.dokumen.formulir) await formulir(ctx, d);
  return ctx.doc.save();
}

const labelNip = (d) => (d.status === 'PNS' ? 'NIP' : 'NIK');
const instansi = (d) => d.set.instansi || 'Satuan Polisi Pamong Praja Kabupaten Bangkalan';

function identitas(page, y, d, { x, font, size, lh, labels }) {
  const rows = [[labels[0], d.peg.nama], [labels[1], d.peg.nip], [labels[2], d.peg.jabatan || '-'], [labels[3], instansi(d)]];
  for (const [k, v] of rows) {
    page.drawText(k, { x, y, size, font });
    page.drawText(clean(': ' + v), { x: x + 108, y, size, font });
    y -= lh;
  }
  return y;
}

/* ---------- Surat Pengantar ---------- */
async function pengantar(ctx, d) {
  const { doc, sans: font, sansB: bold } = ctx;
  const size = 11, lh = 19;
  const left = 25 * MM, right = A4[0] - 20 * MM;
  const page = doc.addPage(A4);
  let y = (await kop(ctx, page, d.set)) - 22;
  const tgl = `${clean(d.set.tempat || 'Bangkalan')}, ${tglPanjang(d.tanggal)}`;
  page.drawText(tgl, { x: right - font.widthOfTextAtSize(tgl, size), y, size, font });
  y -= lh * 1.6;
  const hal = `Surat Izin ${d.jenis}`;
  for (const [k, v, garis] of [['Nomor', d.nomorPengantar || '...........................'], ['Sifat', 'Penting'], ['Lampiran', '1 (satu) berkas'], ['Hal', hal, true]]) {
    page.drawText(k, { x: left, y, size, font });
    page.drawText(':', { x: left + 58, y, size, font });
    page.drawText(clean(v), { x: left + 68, y, size, font });
    if (garis) page.drawLine({ start: { x: left + 68, y: y - 2 }, end: { x: left + 68 + font.widthOfTextAtSize(clean(v), size), y: y - 2 }, thickness: 0.6 });
    y -= lh;
  }
  y -= lh;
  page.drawText(clean(d.set.cuti_kepada || 'Yth. Bapak Bupati Bangkalan'), { x: left, y, size, font }); y -= lh;
  page.drawText('di -', { x: left, y, size, font }); y -= lh;
  const kota = clean(d.set.cuti_kota || 'BANGKALAN');
  page.drawText(kota, { x: left + 16, y, size, font });
  page.drawLine({ start: { x: left + 16, y: y - 2 }, end: { x: left + 16 + font.widthOfTextAtSize(kota, size), y: y - 2 }, thickness: 0.6 });
  y -= lh * 2.2;
  ({ y } = paragraf(page, `Bersama ini kami sampaikan Surat Izin ${d.jenis} ${STATUS_PEG[d.status]} pada ${instansi(d)} :`,
    { x: left, y, w: right - left, font, size, lh, indent: 36 }));
  y = identitas(page, y, d, { x: left, font, size, lh, labels: ['Nama', labelNip(d), 'Jabatan', 'Unit Kerja'] });
  y -= lh * 0.6;
  page.drawText('Demikian atas perhatiannya dan disampaikan terima kasih.', { x: left + 36, y, size, font });
  y -= lh * 2.5;

  // paraf hierarki (kiri) + tanda tangan (kanan)
  const paraf = String(d.set.cuti_paraf || 'Sekretaris\nKasubag Umum\nPelaksana').split('\n').map((s) => s.trim()).filter(Boolean);
  const px = left, pw1 = 70, pw2 = 50, ph = 16, ps = 9.5;
  let py = y - 26;
  const kotak = (x, yy, w, h) => page.drawRectangle({ x, y: yy - h, width: w, height: h, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
  kotak(px, py, pw1 + pw2, ph);
  const pt = 'Paraf Hierarki';
  page.drawText(pt, { x: px + (pw1 + pw2 - font.widthOfTextAtSize(pt, ps)) / 2, y: py - 11.5, size: ps, font });
  py -= ph;
  for (const p of paraf) {
    const ls = wrap(p, font, ps, pw1 - 6);
    const h = Math.max(ph, ls.length * 11 + 5);
    kotak(px, py, pw1, h); kotak(px + pw1, py, pw2, h);
    ls.forEach((l, i) => page.drawText(l, { x: px + 3, y: py - 11.5 - i * 11, size: ps, font }));
    py -= h;
  }
  const cx = left + (right - left) * 0.68;
  const jab = String(d.jabatanAtasan || '').split('\n').filter(Boolean).map((t) => ({ t: t.toUpperCase(), bold: true }));
  let yb = await blokTtd(ctx, page, { cx, y, atas: jab, who: d.atasan, img: d.ttdAtasan, size, f: font, fb: bold, pangkatSaja: true, sigH: 64 });

  // tembusan
  const tembusan = String(d.set.cuti_tembusan || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (tembusan.length) {
    let ty = Math.min(py, yb) - 14;
    page.drawText('Tembusan :', { x: left, y: ty, size: 10, font }); ty -= 14;
    tembusan.forEach((t, i) => { page.drawText(clean(`${i + 1}. ${t}`), { x: left + 6, y: ty, size: 10, font }); ty -= 14; });
  }
}

/* ---------- Surat Izin Cuti (konsep, ditandatangani Sekretaris Daerah) ---------- */
async function izin(ctx, d) {
  const { doc, sans: font, sansB: bold } = ctx;
  const size = 11, lh = 19;
  const left = 25 * MM, right = A4[0] - 20 * MM;
  const page = doc.addPage(A4);
  const s = d.set;
  let y = (await kop(ctx, page, { ...s, kop2: s.setda_kop2 || 'SEKRETARIAT DAERAH', alamat: s.setda_alamat, kontak: s.setda_alamat2, kontak2: '' })) - 26;
  const tengah = (t, f, garis) => {
    t = clean(t); const w = f.widthOfTextAtSize(t, size + 0.5); const x = (A4[0] - w) / 2;
    page.drawText(t, { x, y, size: size + 0.5, font: f });
    if (garis) page.drawLine({ start: { x, y: y - 2 }, end: { x: x + w, y: y - 2 }, thickness: 0.8 });
  };
  tengah(`SURAT IZIN ${d.jenis.toUpperCase()}`, bold, true); y -= 15;
  tengah(`NOMOR : ${d.nomorIzin || '.......... / .......... / ..........'}`, bold); y -= lh * 2;

  const thn = String(d.mulai || d.tanggal).slice(0, 4);
  const pembuka = d.jenis === 'Cuti Tahunan'
    ? `Diberikan ${d.jenis} untuk tahun ${thn} kepada ${STATUS_PEG[d.status]} :`
    : `Diberikan ${d.jenis} kepada ${STATUS_PEG[d.status]} :`;
  ({ y } = paragraf(page, pembuka, { x: left, y, w: right - left, font, size, lh, indent: 36 }));
  y = identitas(page, y, d, { x: left, font, size, lh, labels: ['N A M A', labelNip(d), 'J a b a t a n', 'Satuan Organisasi'] });
  y -= lh * 0.6;
  ({ y } = paragraf(page, `Selama ${d.lama} hari kerja, terhitung mulai tanggal ${rentangTgl(d.mulai, d.selesai)}, dengan ketentuan sebagai berikut :`,
    { x: left, y, w: right - left, font, size, lh }));
  y -= lh * 0.6;
  const jl = d.jenis.toLowerCase();
  [`Sebelum menjalankan ${jl} wajib menyerahkan pekerjaan kepada atasan langsungnya.`,
    `Setelah ${jl} wajib melaporkan diri kepada atasan langsungnya dan bekerja kembali sebagaimana biasanya.`].forEach((t, i) => {
    page.drawText(`${'ab'[i]}.`, { x: left, y, size, font });
    ({ y } = paragraf(page, t, { x: left + 20, y, w: right - left - 20, font, size, lh }));
  });
  y -= lh * 0.6;
  ({ y } = paragraf(page, `Demikian surat ${jl} ini dibuat untuk dapat dipergunakan sebagaimana mestinya.`, { x: left, y, w: right - left, font, size, lh }));
  y -= lh * 1.5;
  const cx = left + (right - left) * 0.68;
  const jab = String(s.sekda_jabatan || 'SEKRETARIS DAERAH').split('\n').filter(Boolean).map((t) => ({ t: t.toUpperCase(), bold: true }));
  const who = { nama: s.sekda_nama, pangkat: s.sekda_pangkat, nip: s.sekda_nip };
  await blokTtd(ctx, page, { cx, y, atas: [`${clean(s.tempat || 'Bangkalan')}, ${tglPanjang(d.tanggal)}`, ...jab], who, size, f: font, fb: bold, pangkatSaja: true, nipLabel: 'Nip. ', sigH: 64 });
}

/* ---------- Formulir Permintaan dan Pemberian Cuti ---------- */
async function formulir(ctx, d) {
  const { doc, font, bold } = ctx; // Times, seperti contoh formulir
  const size = 9, plh = 10.5;
  const left = 20 * MM, right = A4[0] - 15 * MM, W = right - left;
  let page = doc.addPage(A4);
  let y = A4[1] - 10 * MM;
  const butuh = (h) => { if (y - h < 6 * MM) { page = doc.addPage(A4); y = A4[1] - 15 * MM; } };
  const t = (s, x, f = font, sz = size) => page.drawText(clean(s), { x, y, size: sz, font: f });

  // kepala formulir
  const hx = left + W * 0.4;
  for (const s of ['ANAK LAMPIRAN 1.b', 'PERATURAN BADAN KEPEGAWAIAN NEGARA', 'REPUBLIK INDONESIA', 'NOMOR 24 TAHUN 2017', 'TENTANG', 'TATA CARA PEMBERIAN CUTI PEGAWAI NEGERI SIPIL']) { t(s, hx); y -= 10; }
  y -= 2;
  const kx = left + W * 0.6;
  t(`${clean(d.set.tempat || 'Bangkalan')}, ${tglPanjang(d.tanggal)}`, kx); y -= plh;
  t('Kepada', kx); y -= plh;
  t(clean(d.set.cuti_kepada || 'Yth. Bapak Bupati Bangkalan'), kx); y -= plh;
  t('di', kx + 16); y -= plh;
  const kota = clean(d.set.cuti_kota || 'BANGKALAN');
  t(kota, kx + 30);
  page.drawLine({ start: { x: kx + 30, y: y - 2 }, end: { x: kx + 30 + font.widthOfTextAtSize(kota, size), y: y - 2 }, thickness: 0.6 });
  y -= plh * 1.6;
  const judul = 'FORMULIR PERMINTAAN DAN PEMBERIAN CUTI';
  page.drawText(judul, { x: left + (W - bold.widthOfTextAtSize(judul, 10.5)) / 2, y, size: 10.5, font: bold });
  y -= plh * 0.9;

  // grid sel: cells = [{t, w, c(center), b(bold), nb(no border)}]
  const row = (cells, minH = 0) => {
    const ls = cells.map((c) => wrap(c.t ?? '', c.b ? bold : font, size, c.w - 6));
    const h = Math.max(minH, ...ls.map((l) => l.length * plh + 4));
    let x = left;
    cells.forEach((c, i) => {
      if (!c.nb) page.drawRectangle({ x, y: y - h, width: c.w, height: h, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
      const f = c.b ? bold : font;
      ls[i].forEach((l, j) => {
        const w = f.widthOfTextAtSize(l, size);
        page.drawText(l, { x: c.c ? x + (c.w - w) / 2 : x + 3, y: y - 2 - size - j * plh + 1.5, size, font: f });
      });
      x += c.w;
    });
    y -= h;
    return h;
  };
  const judulSeksi = (s, isi = 30) => { butuh(isi + 20); y -= 5; row([{ t: s, w: W }]); };
  const cek = (on) => (on ? CENTANG : '');

  judulSeksi('I.   DATA PEGAWAI');
  row([{ t: 'Nama', w: 62 }, { t: d.peg.nama, w: W * 0.46 - 62 }, { t: labelNip(d), w: 75 }, { t: d.peg.nip, w: W * 0.54 - 75 }]);
  row([{ t: 'Jabatan', w: 62 }, { t: d.peg.jabatan || '-', w: W * 0.46 - 62 }, { t: 'Masa Kerja', w: 75 }, { t: d.masaKerja || '', w: W * 0.54 - 75 }]);
  row([{ t: 'Unit Kerja', w: 62 }, { t: instansi(d), w: W - 62 }]);

  judulSeksi('II.  JENIS CUTI YANG DIAMBIL**');
  const jw = [W * 0.32, W * 0.16, W * 0.34, W * 0.18];
  for (let i = 0; i < 6; i += 2) {
    row([{ t: `${i + 1}. ${JENIS_CUTI[i]}`, w: jw[0] }, { t: cek(d.jenis === JENIS_CUTI[i]), w: jw[1], c: 1, b: 1 },
      { t: `${i + 2}. ${JENIS_CUTI[i + 1]}`, w: jw[2] }, { t: cek(d.jenis === JENIS_CUTI[i + 1]), w: jw[3], c: 1, b: 1 }]);
  }

  judulSeksi('III. ALASAN CUTI');
  row([{ t: d.alasan || '', w: W }], 22);

  judulSeksi('IV. LAMANYA CUTI');
  row([{ t: 'Selama', w: W * 0.1 }, { t: `${d.lama} (${terbilang(Number(d.lama) || 0)}) hari kerja`, w: W * 0.28 }, { t: 'mulai tanggal', w: W * 0.15 },
    { t: tglPanjang(d.mulai), w: W * 0.19 }, { t: 's/d', w: W * 0.07, c: 1 }, { t: tglPanjang(d.selesai), w: W * 0.21 }]);

  judulSeksi('V.  CATATAN CUTI***');
  const L = [W * 0.12, W * 0.12, W * 0.22], R = [W * 0.40, W * 0.14];
  const ket = (j) => cek(d.jenis === JENIS_CUTI[j]);
  const c = d.catatan || {};
  row([{ t: '1. CUTI TAHUNAN', w: L[0] + L[1] + L[2] }, { t: '2. CUTI BESAR', w: R[0] }, { t: ket(1), w: R[1], c: 1 }]);
  row([{ t: 'Tahun', w: L[0], c: 1 }, { t: 'Sisa', w: L[1], c: 1 }, { t: 'Keterangan', w: L[2], c: 1 }, { t: '3. CUTI SAKIT', w: R[0] }, { t: ket(2), w: R[1], c: 1 }]);
  row([{ t: 'N-2', w: L[0], c: 1 }, { t: c.n2 || '', w: L[1], c: 1 }, { t: '', w: L[2] }, { t: '4. CUTI MELAHIRKAN', w: R[0] }, { t: ket(3), w: R[1], c: 1 }]);
  row([{ t: 'N-1', w: L[0], c: 1 }, { t: c.n1 || '', w: L[1], c: 1 }, { t: '', w: L[2] }, { t: '5. CUTI KARENA ALASAN PENTING', w: R[0] }, { t: ket(4), w: R[1], c: 1 }]);
  row([{ t: 'N', w: L[0], c: 1 }, { t: c.n || '', w: L[1], c: 1 }, { t: ket(0), w: L[2], c: 1 }, { t: '6. CUTI DI LUAR TANGGUNGAN NEGARA', w: R[0] }, { t: ket(5), w: R[1], c: 1 }]);

  judulSeksi('VI. ALAMAT SELAMA MENJALANKAN CUTI', 95);
  const aw = W * 0.5;
  row([{ t: d.alamatCuti || '', w: aw }, { t: 'TELP', w: W * 0.12 }, { t: d.telp || '', w: W * 0.38 }]);
  // kotak "Hormat saya" + TTD pegawai
  const hH = 72;
  page.drawRectangle({ x: left, y: y - hH, width: aw, height: hH, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
  page.drawRectangle({ x: left + aw, y: y - hH, width: W - aw, height: hH, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
  await blokTtd(ctx, page, { cx: left + aw + (W - aw) / 2, y: y - 11, atas: ['Hormat saya,'], who: { nama: d.peg.nama, nip: d.peg.nip }, img: d.ttdPegawai, size, sigH: 30, nipLabel: labelNip(d) + '. ' });
  y -= hH;

  const putusan = (judulS, pilih, jabatan, who, img, nipL) => {
    const bh = 80;
    judulSeksi(judulS, bh + 30);
    const kw = [W * 0.16, W * 0.19, W * 0.22, W * 0.43];
    row(KEPUTUSAN.map((k, i) => ({ t: k + (i ? '****' : ''), w: kw[i] })));
    row(KEPUTUSAN.map((k, i) => ({ t: cek(pilih === k), w: kw[i], c: 1, b: 1 })), 15);
    const bx = left + W - kw[3];
    page.drawRectangle({ x: bx, y: y - bh, width: kw[3], height: bh, borderWidth: 0.6, borderColor: rgb(0, 0, 0) });
    const atas = String(jabatan || '').split('\n').filter(Boolean);
    const p = blokTtd(ctx, page, { cx: bx + kw[3] / 2, y: y - 11, atas, who: who && { nama: who.nama, nip: who.nip }, img, size, sigH: 28, nipLabel: nipL });
    y -= bh;
    return p;
  };
  await putusan('VII.  PERTIMBANGAN ATASAN LANGSUNG**', d.putusAtasan, d.jabatanAtasan, d.atasan, d.ttdAtasan, 'NIP. ');
  const s = d.set;
  await putusan('VIII. KEPUTUSAN PEJABAT YANG BERWENANG MEMBERIKAN CUTI**', d.putusPejabat, String(s.sekda_jabatan || 'Sekretaris Daerah').toLowerCase().replace(/\b\w/g, (k) => k.toUpperCase()),
    { nama: s.sekda_nama, nip: s.sekda_nip }, null, 'NIP. ');

  // catatan kaki
  y -= 10;
  const fz = 8;
  const catatan = [['Catatan :', ''], ['*', 'Coret yang tidak perlu'], ['**', 'Pilih salah satu dengan memberi tanda centang (V)'],
    ['***', 'diisi oleh pejabat yang menangani bidang kepegawaian sebelum PNS mengajukan cuti'], ['****', 'diberi tanda centang dan alasannya'],
    ['N', '= Cuti tahun berjalan'], ['N-1', '= Sisa cuti 1 tahun sebelumnya'], ['N-2', '= Sisa cuti 2 tahun sebelumnya']];
  if (y - catatan.length * 9.5 < 8 * MM) { page = doc.addPage(A4); y = A4[1] - 20 * MM; }
  for (const [a, b] of catatan) {
    page.drawText(a, { x: left, y, size: fz, font: a === 'Catatan :' ? bold : font });
    if (b) page.drawText(b, { x: left + 26, y, size: fz, font });
    y -= 9.5;
  }
}
