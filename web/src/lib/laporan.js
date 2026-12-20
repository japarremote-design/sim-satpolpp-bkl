// Laporan Kinerja Harian bulanan (PDF): tabel kegiatan + TTD + lampiran SPT & foto.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { BULAN, tanggalPanjang, parseISO } from './terbilang.js';
import { dataUrlToBytes } from './stamp.js';

const clean = (s) => String(s ?? '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\r/g, '')
  .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');

const STATUS = { disetujui: 'Disetujui', menunggu: 'Menunggu', dikembalikan: 'Dikembalikan' };
const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
export const namaBulan = (ym) => { const [y, m] = ym.split('-').map(Number); return `${BULAN[m - 1]} ${y}`; };
const num = (v) => (Number(v) % 1 ? Number(v).toFixed(1).replace('.', ',') : String(Number(v) || 0));

function wrap(text, font, size, maxW) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      let word = w;
      // potong kata yang lebih lebar dari kolom
      while (font.widthOfTextAtSize(word, size) > maxW) {
        let k = word.length - 1;
        while (k > 1 && font.widthOfTextAtSize(word.slice(0, k), size) > maxW) k--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, k)); word = word.slice(k);
      }
      const t = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(t, size) > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

/**
 * @param d hasil API laporan.data
 * @param opt {bulan:'YYYY-MM', tempat, getBytes(file_id)=>Uint8Array, lampiran:boolean, onProgress}
 */
export async function buatLaporan(d, opt) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Laporan Kinerja Harian ${clean(d.pegawai.nama)} ${namaBulan(opt.bulan)}`);
  doc.setCreator('SISATPOLPP');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89, Hh = 595.28, M = 36, CW = W - 2 * M;
  let page, y;
  const newPage = () => { page = doc.addPage([W, Hh]); y = Hh - M; };
  const text = (t, x, yy, { f = font, s = 9, c } = {}) => page.drawText(clean(t), { x, y: yy, size: s, font: f, color: c });
  const center = (t, yy, f = bold, s = 12) => text(t, (W - f.widthOfTextAtSize(clean(t), s)) / 2, yy, { f, s });

  newPage();
  center('LAPORAN KINERJA HARIAN PEGAWAI', y); y -= 16;
  center('BULAN ' + namaBulan(opt.bulan).toUpperCase(), y, bold, 11); y -= 14;
  if (d.rhk) {
    for (const l of wrap('Rencana Hasil Kerja: ' + d.rhk, font, 9, CW - 100)) { center(l, y, font, 9); y -= 11; }
  }
  y -= 8;
  const p = d.pegawai, a = d.atasan;
  const idL = [['Nama', p.nama], ['NIP', p.nip], ['Jabatan', p.jabatan || '-']];
  const idR = [['Unit Kerja', p.unit_kerja || '-'], ['Pangkat/Gol.', [p.pangkat, p.golongan].filter(Boolean).join(' / ') || '-'], ['Atasan Langsung', a ? a.nama : '-']];
  for (let i = 0; i < 3; i++) {
    text(idL[i][0], M, y); text(': ' + idL[i][1], M + 70, y);
    text(idR[i][0], M + CW / 2, y); text(': ' + idR[i][1], M + CW / 2 + 80, y);
    y -= 12;
  }
  y -= 6;

  // Tabel
  const cols = [
    ['No', 24], ['Tanggal', 54], ['Kegiatan Tugas Jabatan', 170], ['Uraian Kegiatan', 216], ['Output / Hasil', 110],
    ['Volume', 64], ['Jam', 34], ['Status / Ket.', CW - 672]
  ];
  const FS = 8.3, LH = 10, PAD = 3;
  const header = () => {
    const h = LH + PAD * 2;
    page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: rgb(0.9, 0.92, 0.95), borderColor: rgb(0.4, 0.4, 0.4), borderWidth: 0.5 });
    let x = M;
    cols.forEach(([t, w]) => { text(t, x + PAD, y - PAD - 7.5, { f: bold, s: FS }); x += w; });
    x = M;
    cols.forEach(([, w], i) => { if (i) page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.5, color: rgb(0.4, 0.4, 0.4) }); x += w; });
    y -= h;
  };
  header();
  let totJam = 0;
  d.kegiatan.forEach((k, i) => {
    totJam += Number(k.jam) || 0;
    const cells = [
      String(i + 1), dmy(k.tanggal), k.kegiatan, k.uraian, k.output || '-',
      `${num(k.volume)} ${k.satuan || ''}`.trim(), num(k.jam),
      [STATUS[k.status] || k.status, k.keterangan].filter(Boolean).join('\n')
    ];
    const lines = cells.map((c, ci) => wrap(c, font, FS, cols[ci][1] - PAD * 2));
    const h = Math.max(...lines.map((l) => l.length)) * LH + PAD * 2;
    if (y - h < M + 10) { newPage(); header(); }
    page.drawRectangle({ x: M, y: y - h, width: CW, height: h, borderColor: rgb(0.4, 0.4, 0.4), borderWidth: 0.5 });
    let x = M;
    lines.forEach((ls, ci) => {
      if (ci) page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.5, color: rgb(0.4, 0.4, 0.4) });
      ls.forEach((l, li) => text(l, x + PAD, y - PAD - 7.5 - li * LH, { s: FS }));
      x += cols[ci][1];
    });
    y -= h;
  });
  if (!d.kegiatan.length) { text('Belum ada kegiatan pada periode ini.', M + PAD, y - 14, { s: 9 }); y -= 20; }
  y -= 14;
  text(`Jumlah: ${d.kegiatan.length} kegiatan, ${num(totJam)} jam kerja`, M, y, { f: bold, s: 9 });
  y -= 18;

  // Tanda tangan
  const SIG = 150;
  if (y - SIG < M) newPage();
  const [yy, mm] = opt.bulan.split('-').map(Number);
  const akhir = new Date(yy, mm, 0);
  const tglTtd = `${yy}-${String(mm).padStart(2, '0')}-${String(akhir.getDate()).padStart(2, '0')}`;
  const blocks = [
    { cx: M + CW * 0.22, l1: 'Mengetahui,', l2: 'Atasan Langsung', who: a, img: d.ttdAtasan },
    { cx: M + CW * 0.78, l1: `${opt.tempat || 'Bangkalan'}, ${tanggalPanjang(tglTtd)}`, l2: 'Pegawai yang Melaporkan', who: p, img: d.ttdPegawai }
  ];
  for (const b of blocks) {
    let by = y;
    const c = (t, f = font) => { text(t, b.cx - f.widthOfTextAtSize(clean(t), 9.5) / 2, by, { f, s: 9.5 }); return f.widthOfTextAtSize(clean(t), 9.5); };
    c(b.l1); by -= 12; c(b.l2); by -= 12;
    const nameY = by - 62;
    if (b.img) {
      const png = await doc.embedPng(dataUrlToBytes(b.img));
      let h = 54, w = (png.width / png.height) * h;
      if (w > 170) { w = 170; h = (w * png.height) / png.width; }
      page.drawImage(png, { x: b.cx - w / 2, y: nameY + 9, width: w, height: h });
    }
    by = nameY;
    const nm = b.who?.nama || '..............................';
    const w = c(nm, bold);
    if (b.who?.nama) page.drawLine({ start: { x: b.cx - w / 2, y: by - 2 }, end: { x: b.cx + w / 2, y: by - 2 }, thickness: 0.6 });
    by -= 12;
    c('NIP. ' + (b.who?.nip || ''));
  }

  // Lampiran
  if (opt.lampiran !== false) {
    const items = [];
    d.kegiatan.forEach((k) => (k.lampiran || []).forEach((l) => items.push({ k, l })));
    const fotos = items.filter((x) => x.l.jenis === 'foto' || (x.l.jenis !== 'spt' && /^image\//.test(x.l.mime)));
    const spts = items.filter((x) => !fotos.includes(x));
    let n = 0;
    const total = items.length;
    const PW = 595.28, PH = 841.89;
    for (let i = 0; i < fotos.length; i += 2) {
      const pg = doc.addPage([PW, PH]);
      pg.drawText('LAMPIRAN DOKUMENTASI KEGIATAN', { x: M, y: PH - M, size: 11, font: bold });
      for (let j = 0; j < 2 && i + j < fotos.length; j++) {
        const { k, l } = fotos[i + j];
        opt.onProgress?.(++n, total);
        const top = PH - M - 24 - j * ((PH - 2 * M - 24) / 2);
        const boxH = (PH - 2 * M - 24) / 2 - 36;
        try {
          const bytes = await opt.getBytes(l.file_id);
          const img = l.mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          const s = Math.min((PW - 2 * M) / img.width, boxH / img.height);
          pg.drawImage(img, { x: (PW - img.width * s) / 2, y: top - img.height * s, width: img.width * s, height: img.height * s });
          const cap = wrap(`${tanggalPanjang(k.tanggal)} - ${k.kegiatan}`, font, 8.5, PW - 2 * M)[0];
          pg.drawText(cap, { x: M, y: top - boxH - 14, size: 8.5, font });
        } catch { pg.drawText('(foto tidak dapat dimuat)', { x: M, y: top - 20, size: 9, font }); }
      }
    }
    for (const { k, l } of spts) {
      opt.onProgress?.(++n, total);
      const label = clean(`Lampiran SPT - ${tanggalPanjang(k.tanggal)} - ${k.kegiatan}`).slice(0, 120);
      try {
        const bytes = await opt.getBytes(l.file_id);
        if (l.mime === 'application/pdf') {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const pages = await doc.copyPages(src, src.getPageIndices());
          pages.forEach((pg, pi) => {
            doc.addPage(pg);
            if (pi === 0) pg.drawText(label, { x: 20, y: pg.getHeight() - 14, size: 7, font, color: rgb(0.35, 0.35, 0.35) });
          });
        } else {
          const img = l.mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          const pg = doc.addPage([PW, PH]);
          pg.drawText(label, { x: M, y: PH - M + 10, size: 8, font });
          const s = Math.min((PW - 2 * M) / img.width, (PH - 2 * M - 10) / img.height);
          pg.drawImage(img, { x: (PW - img.width * s) / 2, y: PH - M - img.height * s, width: img.width * s, height: img.height * s });
        }
      } catch {
        const pg = doc.addPage([PW, PH]);
        pg.drawText(label + ' (gagal dimuat)', { x: M, y: PH - M, size: 9, font });
      }
    }
  }
  return doc.save();
}

export const bulanIni = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const hariDalamBulan = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export { parseISO };
