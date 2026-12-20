// Ekstraksi teks dari halaman pdf.js, koordinat dalam satuan point (skala 1), origin kiri-atas.

export function normText(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function pageItems(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
    const h = Math.abs(it.height || it.transform[3] || 10);
    items.push({ str: it.str, x, y, top: y - h, h, w: Math.abs(it.width || 0) });
  }
  return { items, width: vp.width, height: vp.height, view: page.view, rotate: page.rotate || 0 };
}

export function groupLines(items) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) < 3) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    // item yang berdempetan (pecahan satu kata) digabung tanpa spasi
    let t = '';
    l.items.forEach((it, i) => {
      const prev = l.items[i - 1];
      const gap = prev ? it.x - (prev.x + prev.w) : 0;
      t += prev && gap > Math.max(1.2, it.h * 0.15) ? ' ' + it.str : it.str;
    });
    l.text = t.replace(/\s+/g, ' ').trim();
  }
  return lines;
}
