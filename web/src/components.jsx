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
