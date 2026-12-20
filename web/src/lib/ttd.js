// Bersihkan foto tanda tangan: latar putih → transparan, potong tepi kosong, perkecil.
export async function prosesTtd(file, { ambang = 185 } = {}) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  URL.revokeObjectURL(url);
  const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  const px = d.data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    let a = px[i + 3];
    if (lum >= ambang) a = 0;
    else a = Math.min(a, Math.round(255 * Math.min(1, (ambang - lum) / 70)));
    px[i + 3] = a;
    if (a > 40) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) throw new Error('Tanda tangan tidak terdeteksi. Pakai foto yang lebih jelas di kertas putih.');
  ctx.putImageData(d, 0, 0);
  const pad = 6;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const k = Math.min(1, 700 / cw);
  const out = document.createElement('canvas'); out.width = Math.round(cw * k); out.height = Math.round(ch * k);
  out.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export function ratioOf(dataUrl) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i.width / i.height || 2.5); i.onerror = () => res(2.5); i.src = dataUrl; });
}
