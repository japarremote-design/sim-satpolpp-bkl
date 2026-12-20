// Penempatan & penempelan gambar TTD ke PDF.
import { PDFDocument } from 'pdf-lib';
import { pageItems, normText } from './pdftext.js';

/** Cari posisi nama pegawai di blok tanda tangan. Hasil dalam point, origin kiri-atas. */
export async function findNamePositions(pdf, pegawai) {
  const target = normText(pegawai.nama);
  const nip = String(pegawai.nip || '').replace(/\D/g, '');
  if (target.length < 3) return [];
  const hits = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { items } = await pageItems(page);
    // kelompokkan per baris tapi tetap per-item (agar dua kolom tidak tercampur)
    const rows = {};
    items.forEach((it) => {
      const k = Math.round(it.y / 3);
      (rows[k] = rows[k] || []).push(it);
    });
    for (const row of Object.values(rows)) {
      row.sort((a, b) => a.x - b.x);
      for (let s = 0; s < row.length; s++) {
        let acc = '';
        for (let e = s; e < row.length; e++) {
          acc += normText(row[e].str);
          const exact = acc === target;
          const withTitle = e === s && acc.startsWith(target) && acc.length - target.length <= 10;
          if (exact || withTitle) {
            const seg = row.slice(s, e + 1);
            const x0 = Math.min(...seg.map((t) => t.x));
            const x1 = Math.max(...seg.map((t) => t.x + t.w));
            const top = Math.min(...seg.map((t) => t.top));
            const y = Math.max(...seg.map((t) => t.y));
            const cx = (x0 + x1) / 2;
            // apakah ada NIP tepat di bawah nama? → ciri blok tanda tangan
            const nipBelow = nip && items.some((t) =>
              t.y > y && t.y - y < 30 && Math.abs(t.x + t.w / 2 - cx) < 90 &&
              String(t.str).replace(/\D/g, '').includes(nip.slice(0, 8)));
            // label di kiri (mis. "NAMA :") → ini isian data, bukan blok ttd
            const labelLeft = /[:：]/.test(seg[0].str) || row.slice(0, s).some((t) => /[:：]\s*$/.test(t.str) || /^\s*[:：]/.test(t.str));
            let score = 1 + (nipBelow ? 10 : 0) - (labelLeft ? 6 : 0) + (i === pdf.numPages ? 1 : 0) + y / 2000;
            // ruang kosong di atas nama (sampai teks terdekat di kolom yang sama)
            const above = items.filter((t) => t.y < top - 1 && t.x < cx + 70 && t.x + t.w > cx - 70);
            const room = above.length ? top - Math.max(...above.map((t) => t.y)) - 3 : 80;
            hits.push({ pageIndex: i - 1, x0, x1, top, y, cx, score, room });
            break;
          }
          if (acc.length > target.length + 10) break;
        }
      }
    }
    page.cleanup();
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** Kotak TTD di atas nama: lebar maks 140pt, tinggi maks 60pt, sesuai rasio gambar. */
export function boxAboveName(hit, ratio) {
  let h = Math.max(28, Math.min(55, hit.room ?? 55));
  let w = h * ratio;
  if (w > 140) { w = 140; h = w / ratio; }
  return { pageIndex: hit.pageIndex, x: hit.cx - w / 2, y: hit.top - h - 2, w, h };
}

export function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * @param bytes PDF asli
 * @param placements [{pageIndex, x, y, w, h, img(dataURL png)}] point, origin kiri-atas (viewport skala 1)
 * @param views {pageIndex: [x0,y0,x1,y1]} dari pdf.js page.view
 */
export async function stampPdf(bytes, placements, views) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const cache = {};
  for (const p of placements) {
    if (!cache[p.img]) cache[p.img] = await doc.embedPng(dataUrlToBytes(p.img));
    const page = doc.getPage(p.pageIndex);
    const [x0, , , y1] = views[p.pageIndex] || [0, 0, page.getWidth(), page.getHeight()];
    page.drawImage(cache[p.img], { x: x0 + p.x, y: y1 - p.y - p.h, width: p.w, height: p.h });
  }
  return doc.save();
}
