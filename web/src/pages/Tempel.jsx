import { useEffect, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { useApp, JENIS_DOKUMEN } from '../ctx.js';
import { getTtd, simpanDokumen } from '../api.js';
import { openPdf } from '../lib/pdfjs.js';
import { findNamePositions, boxAboveName, stampPdf } from '../lib/stamp.js';
import { ratioOf } from '../lib/ttd.js';
import { readBytes, downloadBlob, openBlob } from '../lib/files.js';
import { PilihPegawai, Field } from '../components.jsx';
import { todayISO } from '../lib/terbilang.js';

async function gambarKePdf(file) {
  const doc = await PDFDocument.create();
  const bytes = await readBytes(file);
  const img = /png$/i.test(file.type) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const w = 595.28, h = (img.height / img.width) * w;
  doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  return doc.save();
}

let uid = 0;

export default function Tempel() {
  const { pegawaiByNip, notify, stampDoc, setStampDoc } = useApp();
  const [src, setSrc] = useState(null); // {bytes, name, meta?}
  const [pdf, setPdf] = useState(null);
  const [pages, setPages] = useState([]);
  const [scale, setScale] = useState(1);
  const [pl, setPl] = useState([]);
  const [nip, setNip] = useState('');
  const [semua, setSemua] = useState(false);
  const [busy, setBusy] = useState('');
  const [meta, setMeta] = useState({ jenis: 'SPP/SPM GU', judul: '', nip: '', tanggal: todayISO(), keterangan: '' });
  const wrap = useRef();

  // dokumen dikirim dari menu Arsip
  useEffect(() => {
    if (stampDoc) {
      const m = stampDoc.meta;
      muat({ bytes: stampDoc.bytes, name: m.file_name, meta: m });
      setMeta({ jenis: m.jenis, judul: m.judul + ' (ber-TTD)', nip: m.nip, tanggal: m.tanggal || todayISO(), keterangan: m.keterangan });
      setStampDoc(null);
    }
  }, [stampDoc]); // eslint-disable-line

  const muat = async ({ bytes, name, meta: m }) => {
    try {
      pdf?.destroy();
      const doc = await openPdf(bytes);
      const ps = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const vp = p.getViewport({ scale: 1 });
        ps.push({ w: vp.width, h: vp.height, view: p.view, rotate: p.rotate });
      }
      const cw = (wrap.current?.clientWidth || 800) - 4;
      setScale(Math.min(1.6, cw / Math.max(...ps.map((p) => p.w))));
      setSrc({ bytes, name, meta: m }); setPdf(doc); setPages(ps); setPl([]);
      if (!m) setMeta((x) => ({ ...x, judul: name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }));
      if (ps.some((p) => p.rotate)) notify('Ada halaman yang diputar — cek posisi TTD sebelum menyimpan', 'err');
    } catch (e) { notify('Gagal membuka PDF: ' + e.message, 'err'); }
  };

  const pilihFile = async (f) => {
    if (!f) return;
    try {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) muat({ bytes: await readBytes(f), name: f.name });
      else if (/^image\/(jpeg|png)$/.test(f.type)) muat({ bytes: await gambarKePdf(f), name: f.name.replace(/\.\w+$/, '.pdf') });
      else notify('Format didukung: PDF, JPG, PNG. Untuk Word, simpan dulu sebagai PDF.', 'err');
    } catch (e) { notify(e.message, 'err'); }
  };

  const tambah = async () => {
    const p = pegawaiByNip(nip);
    if (!p) return;
    setBusy('Mencari posisi TTD…');
    try {
      const img = (await getTtd([p.nip]))[p.nip];
      if (!img) throw new Error(`${p.nama} belum punya TTD. Unggah dulu di Data Pegawai.`);
      const ratio = await ratioOf(img);
      const hits = await findNamePositions(pdf, p);
      let boxes;
      if (hits.length) {
        const kuat = hits.filter((h) => h.score >= 10);
        boxes = (semua && kuat.length ? kuat : [hits[0]]).map((h) => boxAboveName(h, ratio));
        notify(`TTD ${p.nama} ditempel di atas namanya${boxes.length > 1 ? ` (${boxes.length} tempat)` : ''}. Geser bila perlu.`);
      } else {
        const pg = pages[0];
        const w = 120, h = w / ratio;
        boxes = [{ pageIndex: 0, x: pg.w / 2 - w / 2, y: pg.h * 0.7, w, h }];
        notify(`Nama ${p.nama} tidak ditemukan di dokumen — TTD diletakkan di tengah halaman 1, geser ke posisi yang benar.`, 'err');
      }
      setPl((x) => [...x, ...boxes.map((b) => ({ ...b, id: ++uid, nip: p.nip, nama: p.nama, img, ratio }))]);
      setMeta((m) => ({ ...m, nip: m.nip || p.nip }));
      setTimeout(() => document.getElementById('pg' + boxes[0].pageIndex)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  const hasil = async () => stampPdf(src.bytes, pl, Object.fromEntries(pages.map((p, i) => [i, p.view])));
  const namaFile = () => (src.name || 'dokumen.pdf').replace(/\.pdf$/i, '') + '_ttd.pdf';

  const simpan = async () => {
    setBusy('Menyimpan…');
    try {
      const bytes = await hasil();
      const owner = pegawaiByNip(meta.nip);
      await simpanDokumen(bytes, namaFile(), 'application/pdf', { ...meta, nama: owner?.nama || '' });
      notify('Dokumen ber-TTD tersimpan di Arsip');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  const ubah = (id, patch) => setPl((x) => x.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <section>
      <div className="head">
        <h2>Tempel TTD ke Dokumen</h2>
        <p className="muted">Untuk SPP/SPM dari SIPD, evaluasi kinerja, rekap presensi, dll. Sistem mencari nama pegawai di dokumen lalu menaruh TTD di atasnya.</p>
      </div>
      <div className="split stamp">
        <aside className="card form sticky">
          <label className="btn block">{src ? 'Ganti dokumen' : 'Pilih dokumen (PDF / JPG / PNG)'}
            <input type="file" hidden accept="application/pdf,image/jpeg,image/png" onChange={(e) => { pilihFile(e.target.files[0]); e.target.value = ''; }} />
          </label>
          {src && <div className="small muted">{src.name} · {pages.length} halaman</div>}
          {pdf && (
            <>
              <Field label="Pegawai penanda tangan"><PilihPegawai value={nip} onChange={setNip} /></Field>
              <label className="check small"><input type="checkbox" checked={semua} onChange={(e) => setSemua(e.target.checked)} /> Tempel di semua blok TTD orang ini</label>
              <button className="primary" disabled={!nip || !!busy} onClick={tambah}>{busy || '+ Tempel TTD'}</button>
              {pl.length > 0 && (
                <ul className="pl-list">
                  {pl.map((p) => (
                    <li key={p.id}>
                      <span>{p.nama} <span className="muted">hal. {p.pageIndex + 1}</span></span>
                      <button className="sm danger" onClick={() => setPl((x) => x.filter((y) => y.id !== p.id))}>×</button>
                    </li>
                  ))}
                </ul>
              )}
              <hr />
              <Field label="Jenis dokumen">
                <select value={meta.jenis} onChange={(e) => setMeta({ ...meta, jenis: e.target.value })}>
                  {[...new Set([...JENIS_DOKUMEN, meta.jenis])].map((j) => <option key={j}>{j}</option>)}
                </select>
              </Field>
              <Field label="Judul"><input value={meta.judul} onChange={(e) => setMeta({ ...meta, judul: e.target.value })} /></Field>
              <Field label="Pemilik dokumen (untuk pencarian)"><PilihPegawai value={meta.nip} onChange={(v) => setMeta({ ...meta, nip: v })} /></Field>
              <Field label="Tanggal"><input type="date" value={meta.tanggal} onChange={(e) => setMeta({ ...meta, tanggal: e.target.value })} /></Field>
              <div className="row">
                <button disabled={!pl.length} onClick={async () => downloadBlob(await hasil(), namaFile())}>Unduh</button>
                <button disabled={!pl.length} onClick={async () => openBlob(await hasil())}>Buka</button>
              </div>
              <button className="primary" disabled={!pl.length || !!busy} onClick={simpan}>Simpan ke Arsip</button>
            </>
          )}
        </aside>
        <div className="pages" ref={wrap}>
          {!pdf && <div className="card muted center pad">Pilih dokumen untuk mulai</div>}
          {pdf && pages.map((pg, i) => (
            <PageView key={i + (src?.name || '')} pdf={pdf} index={i} pg={pg} scale={scale}
              items={pl.filter((p) => p.pageIndex === i)} onChange={ubah} />
          ))}
        </div>
      </div>
    </section>
  );
}

function PageView({ pdf, index, pg, scale, items, onChange }) {
  const cv = useRef();
  useEffect(() => {
    let task, dead = false;
    pdf.getPage(index + 1).then((page) => {
      if (dead) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale: scale * dpr });
      const c = cv.current;
      c.width = vp.width; c.height = vp.height;
      c.style.width = vp.width / dpr + 'px'; c.style.height = vp.height / dpr + 'px';
      task = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
      task.promise.catch(() => {});
    });
    return () => { dead = true; task?.cancel(); };
  }, [pdf, index, scale]);

  const drag = (e, p, mode) => {
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, o = { ...p };
    const move = (ev) => {
      const dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale;
      if (mode === 'move') {
        onChange(p.id, { x: Math.max(0, Math.min(pg.w - o.w, o.x + dx)), y: Math.max(0, Math.min(pg.h - o.h, o.y + dy)) });
      } else {
        const w = Math.max(30, Math.min(pg.w - o.x, o.w + dx));
        onChange(p.id, { w, h: w / o.ratio });
      }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="page" id={'pg' + index} style={{ width: pg.w * scale, height: pg.h * scale }}>
      <canvas ref={cv} />
      {items.map((p) => (
        <div key={p.id} className="sig" title={p.nama + ' — geser untuk memindah'}
          style={{ left: p.x * scale, top: p.y * scale, width: p.w * scale, height: p.h * scale }}
          onPointerDown={(e) => drag(e, p, 'move')}>
          <img src={p.img} alt="" draggable="false" />
          <span className="handle" onPointerDown={(e) => drag(e, p, 'resize')} />
        </div>
      ))}
      <span className="pgno">{index + 1}</span>
    </div>
  );
}
