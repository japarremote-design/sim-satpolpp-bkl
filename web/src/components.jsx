import { useMemo, useState, useRef, useEffect } from 'react';
import { useApp } from './ctx.js';

export function PilihPegawai({ value, onChange, placeholder = 'Ketik nama / NIP…', exclude, disabled }) {
  const { pegawai } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef();
  const sel = pegawai.find((p) => p.nip === value);
  const list = useMemo(() => {
    const s = q.toLowerCase().trim();
    return pegawai
      .filter((p) => p.nip !== exclude)
      .filter((p) => !s || p.nama.toLowerCase().includes(s) || p.nip.includes(s.replace(/\D/g, '') || '#'))
      .slice(0, 40);
  }, [q, pegawai, exclude]);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, []);
  return (
    <div className="picker" ref={ref}>
      <input
        disabled={disabled}
        value={open ? q : sel ? `${sel.nama} — ${sel.nip}` : ''}
        placeholder={placeholder}
        onFocus={() => { setQ(''); setOpen(true); }}
        onClick={() => { if (!open) { setQ(''); setOpen(true); } }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
      />
      {value && !disabled && <button type="button" className="x" title="Kosongkan" onClick={() => onChange('')}>×</button>}
      {open && (
        <div className="drop">
          {list.length === 0 && <div className="muted pad">Tidak ditemukan</div>}
          {list.map((p) => (
            <div key={p.nip} className="opt" onPointerDown={(e) => { e.preventDefault(); onChange(p.nip); setOpen(false); }}>
              <b>{p.nama}</b> <span className="muted">{p.nip}</span>
              {!p.ada_ttd && <span className="tag warn">belum ada TTD</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')}>
        <div className="modal-h"><h3>{title}</h3><button className="ghost" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Progress({ value, max, label }) {
  if (!max) return null;
  return (
    <div className="progress">
      <div className="bar" style={{ width: `${Math.round((value / max) * 100)}%` }} />
      <span>{label || `${value} / ${max}`}</span>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

/** Gambar TTD langsung di layar (jari / stylus / mouse). onDone(dataURL png transparan, sudah dipotong rapi) */
export function SignPad({ onDone, onCancel }) {
  const cv = useRef();
  const st = useRef({ draw: false, last: null, ada: false });
  const [ada, setAda] = useState(false);
  useEffect(() => {
    const c = cv.current;
    const w = c.parentElement.clientWidth;
    c.width = w * 2; c.height = Math.round(w * 0.45) * 2;
    c.style.width = w + 'px'; c.style.height = Math.round(w * 0.45) + 'px';
    const g = c.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'; g.lineWidth = 5;
  }, []);
  const pos = (e) => { const r = cv.current.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; };
  const down = (e) => { e.preventDefault(); cv.current.setPointerCapture(e.pointerId); st.current.draw = true; st.current.last = pos(e); };
  const move = (e) => {
    if (!st.current.draw) return;
    const g = cv.current.getContext('2d'); const p = pos(e); const l = st.current.last;
    g.beginPath(); g.moveTo(l[0], l[1]); g.lineTo(p[0], p[1]); g.stroke();
    st.current.last = p;
    if (!st.current.ada) { st.current.ada = true; setAda(true); }
  };
  const up = () => { st.current.draw = false; };
  const ulang = () => { const c = cv.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); st.current.ada = false; setAda(false); };
  const selesai = () => {
    const c = cv.current, g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0 || y1 <= y0) return;
    const pad = 8, out = document.createElement('canvas');
    out.width = x1 - x0 + pad * 2; out.height = y1 - y0 + pad * 2;
    out.getContext('2d').drawImage(c, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
    onDone(out.toDataURL('image/png'));
  };
  return (
    <div className="form">
      <div className="signpad"><canvas ref={cv} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} /></div>
      <div className="row">
        <button type="button" className="sm" onClick={ulang}>Ulangi</button>
        {onCancel && <button type="button" className="sm" onClick={onCancel}>Batal</button>}
        <span className="grow" />
        <button type="button" className="sm primary" disabled={!ada} onClick={selesai}>Pakai tanda tangan ini</button>
      </div>
    </div>
  );
}
