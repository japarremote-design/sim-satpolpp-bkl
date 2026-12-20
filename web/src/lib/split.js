// Pemecah PDF gabungan (mis. dari BKD) menjadi file per pegawai berdasarkan NIP.
import { PDFDocument } from 'pdf-lib';
import { pageItems, groupLines } from './pdftext.js';

const NIP_RE = /(?<!\d)(\d{8})\s?(\d{6})\s?(\d)\s?(\d{3})(?!\d)/g;
const JABATAN_RE = /jabatan\s*[:：]\s*(.+)$/i;
const NAMA_RE = /n\s*a\s*m\s*a\s*(?:lengkap)?\s*[:：]\s*(.+)$/i;

function findNips(text) {
  const out = [];
  for (const m of text.matchAll(NIP_RE)) {
    const nip = m.slice(1, 5).join('');
    if (!out.includes(nip)) out.push(nip);
  }
  return out;
}

/**
 * @param pdf dokumen pdf.js
 * @param pegawaiMap { [nip]: {nama} } dari data master (boleh kosong)
 * @param onProgress (i, total)
 */
export async function analyzePdf(pdf, pegawaiMap = {}, onProgress) {
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { items } = await pageItems(page);
    const lines = groupLines(items);
    const nipLines = lines.map((l) => findNips(l.text));
    pages.push({ index: i - 1, lines, nipLines, nips: [...new Set(nipLines.flat())] });
    page.cleanup();
    onProgress?.(i, pdf.numPages);
  }

  // NIP yang muncul di hampir semua halaman = penandatangan (mis. Kepala BKD) → bukan pemilik
  const freq = {};
  pages.forEach((p) => p.nips.forEach((n) => (freq[n] = (freq[n] || 0) + 1)));
  const common = new Set(
    pages.length >= 3 ? Object.keys(freq).filter((n) => freq[n] / pages.length >= 0.6 && !pegawaiMap[n]) : []
  );

  for (const p of pages) {
    const cand = p.nips.filter((n) => !common.has(n));
    p.owner = cand.find((n) => pegawaiMap[n]) || cand[0] || null;
    if (p.owner) {
      p.nama = pegawaiMap[p.owner]?.nama || guessName(p, p.owner);
      p.jabatan = guessAfter(p, p.owner, JABATAN_RE);
    }
    p.title = (p.lines.find((l) => l.text.length > 6 && l.text === l.text.toUpperCase() && /[A-Z]{4}/.test(l.text)) || p.lines[0] || { text: '' }).text;
  }

  // Gabungkan halaman berurutan milik orang yang sama; halaman tanpa NIP ikut halaman sebelumnya
  const groups = [];
  for (const p of pages) {
    const last = groups[groups.length - 1];
    if (last && (!p.owner || p.owner === last.nip)) {
      last.pages.push(p.index);
      continue;
    }
    groups.push({
      nip: p.owner || '',
      nama: p.nama || '',
      jabatan: p.jabatan || '',
      judul: p.title,
      pages: [p.index],
      dikenal: !!(p.owner && pegawaiMap[p.owner]),
      pilih: true
    });
  }
  return groups;
}

function guessName(page, nip) {
  const nipLine = page.nipLines.findIndex((n) => n.includes(nip));
  let best = '';
  page.lines.forEach((l, i) => {
    const m = l.text.match(NAMA_RE);
    if (m && i <= nipLine) best = m[1].trim();
  });
  if (!best) {
    // pola blok tanda tangan: nama tepat di atas NIP
    const prev = page.lines[nipLine - 1];
    if (prev && !/\d{5}/.test(prev.text)) best = prev.text;
  }
  return best.replace(/\s{2,}/g, ' ').slice(0, 120);
}

function guessAfter(page, nip, re) {
  const i = page.nipLines.findIndex((n) => n.includes(nip));
  for (let j = i + 1; j < Math.min(page.lines.length, i + 4); j++) {
    const m = page.lines[j].text.match(re);
    if (m) return m[1].trim().slice(0, 120);
  }
  return '';
}

export async function loadSource(bytes) {
  return PDFDocument.load(bytes, { ignoreEncryption: true });
}

export async function extractGroup(srcDoc, pageIdx) {
  const out = await PDFDocument.create();
  const copied = await out.copyPages(srcDoc, pageIdx);
  copied.forEach((p) => out.addPage(p));
  return out.save();
}

export function fileNameFor(g, i) {
  const safe = (s) => String(s || '').replace(/[^\w\s.-]/g, '').replace(/\s+/g, '_').slice(0, 60);
  return `${String(i + 1).padStart(3, '0')}_${safe(g.nip) || 'tanpa_nip'}_${safe(g.nama) || 'tanpa_nama'}.pdf`;
}
