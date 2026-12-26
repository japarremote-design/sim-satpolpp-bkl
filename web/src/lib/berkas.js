// Berkas bulanan: baca PDF rekap presensi SIMPEG & dokumen evaluasi kinerja, lalu tempel TTD otomatis.
import { openPdf } from './pdfjs.js';
import { pageItems, groupLines } from './pdftext.js';
import { findNamePositions, boxAboveName, stampPdf } from './stamp.js';
import { ratioOf } from './ttd.js';

const BULAN_ID = {
  JANUARI: 1, FEBRUARI: 2, PEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6, JULI: 7,
  AGUSTUS: 8, SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, NOPEMBER: 11, DESEMBER: 12
};
const ym = (namaBulan, tahun) => {
  const m = BULAN_ID[String(namaBulan || '').toUpperCase()];
  return m && tahun ? `${tahun}-${String(m).padStart(2, '0')}` : '';
};
const angka = (s) => (s == null ? null : Number(String(s).replace(',', '.')));

/** Teks seluruh halaman (baris per baris) */
export async function teksPdf(pdf) {
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { items } = await pageItems(page);
    groupLines(items).forEach((l) => out.push(l.text));
    page.cleanup();
  }
  return out.join('\n');
}

const adaNip = (teks, nip) => !!nip && teks.replace(/\D/g, '').includes(String(nip).replace(/\D/g, ''));

/** Rekap presensi SIMPEG: periode, % jam kerja, % kehadiran */
export function bacaPresensi(teks, nip) {
  const periode = /PERIODE\s+BULAN\s*:?\s*([A-Za-z]+)\s+(\d{4})/i.exec(teks);
  const jam = /%\s*JAM\s*KERJA\s*:?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/i.exec(teks);
  const hadir = /%\s*KEHADIRAN\s*:?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/i.exec(teks);
  return {
    simpeg: /REKAPITULASI\s+PRESENSI/i.test(teks),
    bulan: periode ? ym(periode[1], periode[2]) : '',
    persenJam: jam ? angka(jam[1]) : null,
    persenHadir: hadir ? angka(hadir[1]) : null,
    nipCocok: adaNip(teks, nip)
  };
}

/** Dokumen evaluasi kinerja: periode */
export function bacaKinerja(teks, nip) {
  const bln = /PERIODE\s*:?\s*BULAN\s+([A-Za-z]+)/i.exec(teks);
  const thn = /TAHUN\s+(\d{4})/i.exec(teks);
  return {
    kinerja: /EVALUASI\s+KINERJA/i.test(teks),
    bulan: bln ? ym(bln[1], thn?.[1]) : '',
    nipCocok: adaNip(teks, nip)
  };
}

export async function periksaPdf(bytes, jenis, nip) {
  let pdf;
  try { pdf = await openPdf(bytes); } catch { throw new Error('File bukan PDF yang valid'); }
  try {
    const teks = await teksPdf(pdf);
    if (!teks.trim()) throw new Error('PDF tidak berisi teks (hasil scan/foto). Unduh PDF asli dari aplikasinya.');
    return jenis === 'presensi' ? bacaPresensi(teks, nip) : bacaKinerja(teks, nip);
  } finally { pdf.destroy(); }
}

/** Tempel gambar TTD di atas nama pegawai pada blok tanda tangan PDF */
export async function tempelTtdNama(bytes, peg, img) {
  const pdf = await openPdf(bytes);
  try {
    const hits = await findNamePositions(pdf, peg);
    if (!hits.length) throw new Error(`Nama "${peg.nama}" tidak ditemukan di PDF`);
    const views = {};
    for (let i = 1; i <= pdf.numPages; i++) views[i - 1] = (await pdf.getPage(i)).view;
    const box = boxAboveName(hits[0], await ratioOf(img));
    return await stampPdf(bytes, [{ ...box, img }], views);
  } finally { pdf.destroy(); }
}
