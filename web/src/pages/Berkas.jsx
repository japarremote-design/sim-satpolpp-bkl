import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import writeExcelFile from 'write-excel-file/browser';
import { useApp } from '../ctx.js';
import { call, getTtd, uploadFile, getFileBytes, MAX_UPLOAD } from '../api.js';
import { PilihPegawai, Field, Progress, Modal } from '../components.jsx';
import { FormTtd } from './Pegawai.jsx';
import { periksaPdf, tempelTtdNama } from '../lib/berkas.js';
import { namaBulan, bulanIni } from '../lib/laporan.js';
import { readBytes, downloadBlob, openBlob } from '../lib/files.js';

const STATUS = { menunggu: ['Menunggu atasan', 'warn'], disetujui: ['Disetujui', 'ok'], dikembalikan: ['Dikembalikan', 'bad'] };
const Status = ({ s }) => (s ? <span className={'tag ' + (STATUS[s]?.[1] || '')}>{STATUS[s]?.[0] || s}</span> : <span className="tag">Belum kirim</span>);
const fmtPersen = (v) => (v == null ? '-' : String(v).replace('.', ',') + '%');
const safe = (s) => String(s || '').replace(/[^\w.-]+/g, '_').slice(0, 60);
const tiketUrl = (kode) => `${window.location.origin}${window.location.pathname}?tiket=${kode}`;
const namaFile = (r, jenis) => `${jenis}_${r.bulan}_${r.nip}_${safe(r.nama)}.pdf`;

export default function Berkas() {
  const { user, tiketAwal, setTiketAwal } = useApp();
  const staff = user.role !== 'pegawai';
  const tabs = [
    ['kirim', '1. Kirim Berkas & TTD'],
    ['tiket', '2. Cek Tiket / Unduh / Revisi'],
    ...(user.punya_bawahan || user.role === 'admin' ? [['setuju', 'Persetujuan Atasan']] : []),
    ...(staff ? [['rekap', 'Rekap Bulanan']] : [])
  ];
  const [tab, setTab] = useState(tiketAwal ? 'tiket' : 'kirim');
  const [kode, setKode] = useState(tiketAwal || '');
  const [revisi, setRevisi] = useState(null);
  useEffect(() => {
    if (tiketAwal) { setKode(tiketAwal); setTab('tiket'); setTiketAwal(''); window.history.replaceState(null, '', window.location.pathname); }
  }, [tiketAwal]); // eslint-disable-line

  return (
    <section>
      <div className="head">
        <h2>Berkas Bulanan (Presensi & Kinerja)</h2>
        <p className="muted">Unggah PDF rekap presensi SIMPEG dan dokumen evaluasi kinerja. Persentase jam kerja dibaca otomatis, TTD tertempel otomatis, lalu tunjukkan tiket QR ke atasan.</p>
      </div>
      <div className="tabs">{tabs.map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
      {tab === 'kirim' && <Kirim awal={revisi} onTiket={(r) => { setRevisi(null); setKode(r.kode); setTab('tiket'); }} />}
      {tab === 'tiket' && <CekTiket kodeAwal={kode} onRevisi={(r) => { setRevisi(r); setTab('kirim'); }} />}
      {tab === 'setuju' && <Persetujuan />}
      {tab === 'rekap' && <Rekap />}
    </section>
  );
}

/* ===================== KIRIM ===================== */
function PilihPdf({ label, file, info, onPick }) {
  return (
    <Field label={label}>
      <label className="btn block">{file ? '📄 ' + file.name : 'Pilih PDF…'}
        <input type="file" hidden accept="application/pdf,.pdf" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onPick(f); }} />
      </label>
      {info}
    </Field>
  );
}

function Kirim({ awal, onTiket }) {
  const { user, pegawaiByNip, reloadPegawai, notify } = useApp();
  const staff = user.role !== 'pegawai';
  const [nip, setNip] = useState(awal?.nip || (staff ? '' : user.nip));
  const [pres, setPres] = useState(null); // {file, bytes, info}
  const [kin, setKin] = useState(null);
  const [bulan, setBulan] = useState(awal?.bulan || '');
  const [lama, setLama] = useState(null);
  const [ttd, setTtd] = useState(undefined);
  const [formTtd, setFormTtd] = useState(false);
  const [busy, setBusy] = useState('');
  const peg = pegawaiByNip(nip);
  const atasan = pegawaiByNip(peg?.nip_atasan);

  useEffect(() => {
    setTtd(undefined);
    if (peg?.ada_ttd) getTtd([peg.nip]).then((m) => setTtd(m[peg.nip] || null)).catch(() => setTtd(null));
    else setTtd(null);
  }, [peg?.nip, peg?.ada_ttd]); // eslint-disable-line
  useEffect(() => {
    setLama(null);
    if (peg && bulan) call('berkas.cari', { nip: peg.nip, bulan }).then((l) => setLama(l[0] || null)).catch(() => {});
  }, [peg?.nip, bulan]); // eslint-disable-line

  const pilih = (jenis) => async (file) => {
    if (!peg) return notify('Pilih pegawai dulu', 'err');
    if (file.size > MAX_UPLOAD) return notify('Ukuran PDF maksimal 10 MB', 'err');
    setBusy('Membaca PDF…');
    try {
      const bytes = await readBytes(file);
      const info = await periksaPdf(bytes, jenis, peg.nip);
      if (jenis === 'presensi') { setPres({ file, bytes, info }); if (info.bulan) setBulan(info.bulan); }
      else { setKin({ file, bytes, info }); if (info.bulan && !bulan) setBulan(info.bulan); }
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  const masalah = [];
  if (pres) {
    if (!pres.info.simpeg) masalah.push('PDF presensi bukan Laporan Rekapitulasi Presensi SIMPEG');
    if (!pres.info.nipCocok) masalah.push('NIP pegawai tidak ada di PDF presensi');
    if (pres.info.persenJam == null) masalah.push('Persentase jam kerja tidak terbaca di PDF presensi');
  }
  if (kin) {
    if (!kin.info.kinerja) masalah.push('PDF kedua bukan Dokumen Evaluasi Kinerja');
    if (!kin.info.nipCocok) masalah.push('NIP pegawai tidak ada di PDF e-kinerja');
    if (kin.info.bulan && bulan && kin.info.bulan !== bulan) masalah.push(`Periode e-kinerja (${namaBulan(kin.info.bulan)}) beda dengan presensi (${namaBulan(bulan)})`);
  }
  if (lama?.status === 'disetujui' && user.role !== 'admin') masalah.push('Berkas bulan ini sudah disetujui atasan');
  const siap = peg && pres && kin && bulan && ttd && !masalah.length;

  const kirim = async () => {
    if (lama && !confirm(`Sudah ada tiket ${lama.kode} untuk ${namaBulan(bulan)}. Kirim ulang akan mengganti berkas lama. Lanjutkan?`)) return;
    try {
      setBusy('Menempel tanda tangan…');
      const p1 = await tempelTtdNama(pres.bytes, peg, ttd);
      const p2 = await tempelTtdNama(kin.bytes, peg, ttd);
      setBusy('Mengunggah PDF presensi…');
      const fp = await uploadFile(p1, { name: `Presensi_${bulan}_${peg.nip}.pdf`, mime: 'application/pdf', kind: 'bukti', owner_nip: peg.nip });
      setBusy('Mengunggah PDF e-kinerja…');
      const fk = await uploadFile(p2, { name: `Kinerja_${bulan}_${peg.nip}.pdf`, mime: 'application/pdf', kind: 'bukti', owner_nip: peg.nip });
      setBusy('Membuat tiket…');
      const r = await call('berkas.kirim', { nip: peg.nip, bulan, file_presensi: fp, file_kinerja: fk, persen_jam: pres.info.persenJam, persen_hadir: pres.info.persenHadir });
      notify(`Tiket ${r.kode} dibuat. Tunjukkan QR ke atasan.`);
      onTiket(r);
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <div className="card form narrow wide-ok">
      {awal && <div className="note">Revisi tiket <b>{awal.kode}</b> — {namaBulan(awal.bulan)}. Unggah ulang PDF yang sudah diperbaiki.</div>}
      {staff
        ? <Field label="Pegawai"><PilihPegawai value={nip} onChange={(v) => { setNip(v); setPres(null); setKin(null); setBulan(''); }} /></Field>
        : <Field label="Pegawai">{peg ? <div><b>{peg.nama}</b> · {peg.nip}</div> : <div className="muted">Akun Anda belum terhubung dengan data pegawai. Hubungi admin.</div>}</Field>}
      {peg && <p className="muted small">Atasan langsung: {atasan ? <b>{atasan.nama}</b> : <span className="bad">belum diatur di Data Pegawai — hubungi admin</span>}</p>}

      <PilihPdf label="1. PDF rekap presensi (SIMPEG)" file={pres?.file} onPick={pilih('presensi')} info={pres && (
        <ul className="cek-list">
          <li>{pres.info.bulan ? '✅' : '⚠️'} Periode: <b>{pres.info.bulan ? namaBulan(pres.info.bulan) : 'tidak terbaca'}</b></li>
          <li>{pres.info.persenJam != null ? '🔒' : '⚠️'} Persentase jam kerja: <b>{fmtPersen(pres.info.persenJam)}</b> {pres.info.persenHadir != null && <span className="muted">(kehadiran {fmtPersen(pres.info.persenHadir)})</span>}</li>
        </ul>
      )} />
      <PilihPdf label="2. PDF dokumen evaluasi kinerja" file={kin?.file} onPick={pilih('kinerja')} info={kin && (
        <ul className="cek-list"><li>{kin.info.bulan ? '✅' : '⚠️'} Periode: <b>{kin.info.bulan ? namaBulan(kin.info.bulan) : 'tidak terbaca'}</b></li></ul>
      )} />
      {pres && !pres.info.bulan && (
        <Field label="Bulan presensi"><input type="month" value={bulan} onChange={(e) => setBulan(e.target.value)} /></Field>
      )}

      {peg && (
        <Field label="3. Tanda tangan pegawai" hint="Disimpan sekali, otomatis ditempel di atas nama pada kedua PDF.">
          {ttd === undefined ? <span className="muted">Memuat…</span> : ttd
            ? <div className="row"><div className="ttd-box checker" style={{ height: 70, width: 180 }}><img src={ttd} alt="TTD" /></div><button className="sm" onClick={() => setFormTtd(true)}>Ganti TTD</button></div>
            : <button className="block" onClick={() => setFormTtd(true)}>✍️ Buat tanda tangan dulu</button>}
        </Field>
      )}
      {lama && <div className="note">Tiket {namaBulan(bulan)} sudah ada: <b>{lama.kode}</b> <Status s={lama.status} />{lama.status === 'dikembalikan' && lama.catatan && <> — catatan atasan: <i>{lama.catatan}</i></>}</div>}
      {masalah.length > 0 && <ul className="cek-list bad">{masalah.map((m) => <li key={m}>⛔ {m}</li>)}</ul>}
      {busy && <Progress value={1} max={1} label={busy} />}
      <button className="primary" disabled={!siap || !!busy} onClick={kirim}>{lama ? 'Kirim ulang & perbarui tiket' : 'Kirim & buat tiket QR'}</button>
      {formTtd && peg && <FormTtd p={peg} onClose={() => setFormTtd(false)} onSaved={() => { setFormTtd(false); reloadPegawai(); }} />}
    </div>
  );
}

/* ===================== TIKET ===================== */
function Qr({ kode }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(tiketUrl(kode), { width: 360, margin: 1 }).then(setSrc).catch(() => setSrc('')); }, [kode]);
  return src ? <img className="qr" src={src} alt={'QR tiket ' + kode} /> : <div className="qr" />;
}

async function lihat(id, notify) { try { openBlob(await getFileBytes(id)); } catch (e) { notify(e.message, 'err'); } }

export function TiketCard({ r, onUbah, onRevisi }) {
  const { notify, pegawaiByNip, user, reloadPegawai } = useApp();
  const [busy, setBusy] = useState('');
  const [kembali, setKembali] = useState(null);
  const [formTtd, setFormTtd] = useState(null);
  const setujui = async () => {
    setBusy('Menempel TTD atasan…');
    try { onUbah(await prosesSetujui(r, pegawaiByNip, setBusy)); notify('Berkas disetujui, TTD atasan sudah tertempel'); } catch (e) {
      notify(e.message, 'err');
      const ats = pegawaiByNip(r.atasan);
      if (/belum punya TTD/.test(e.message) && ats && (user.nip === ats.nip || user.role !== 'pegawai')) setFormTtd(ats);
    } finally { setBusy(''); }
  };
  const kembalikan = async () => {
    try { onUbah(await call('berkas.kembalikan', { id: r.id, catatan: kembali })); setKembali(null); notify('Berkas dikembalikan ke pegawai'); } catch (e) { notify(e.message, 'err'); }
  };
  const hapus = async () => {
    if (!confirm(`Hapus tiket ${r.kode} beserta PDF-nya?`)) return;
    try { await call('berkas.hapus', { id: r.id }); notify('Tiket dihapus'); onUbah(null); } catch (e) { notify(e.message, 'err'); }
  };
  return (
    <div className="card tiket">
      <Qr kode={r.kode} />
      <div>
        <div className="muted small">Kode tiket</div>
        <div className="kode">{r.kode}</div>
        <dl>
          <dt>Nama</dt><dd><b>{r.nama}</b></dd>
          <dt>NIP</dt><dd>{r.nip}</dd>
          <dt>Bulan</dt><dd>{namaBulan(r.bulan)}</dd>
          <dt>Jam kerja</dt><dd><b>{fmtPersen(r.persen_jam)}</b>{r.persen_hadir != null && <span className="muted"> · kehadiran {fmtPersen(r.persen_hadir)}</span>}</dd>
          <dt>Atasan</dt><dd>{r.nama_atasan || '-'}</dd>
          <dt>Status</dt><dd><Status s={r.status} />{r.approved_at && r.status !== 'menunggu' && <span className="muted small"> {r.approved_at.slice(0, 16)}</span>}</dd>
          {r.catatan && <><dt>Catatan</dt><dd><i>{r.catatan}</i></dd></>}
        </dl>
        <div className="row">
          <button className="sm" onClick={() => lihat(r.file_presensi, notify)}>📄 Presensi</button>
          <button className="sm" onClick={() => lihat(r.file_kinerja, notify)}>📄 E-Kinerja</button>
          <button className="sm" onClick={async () => { try { downloadBlob(await getFileBytes(r.file_presensi), namaFile(r, 'Presensi')); downloadBlob(await getFileBytes(r.file_kinerja), namaFile(r, 'Kinerja')); } catch (e) { notify(e.message, 'err'); } }}>⬇ Unduh</button>
          {(r.milik || user.role !== 'pegawai') && (r.status !== 'disetujui' || user.role === 'admin') && onRevisi && <button className="sm" onClick={() => onRevisi(r)}>✏️ Revisi</button>}
          {((r.milik && r.status !== 'disetujui') || user.role === 'admin') && <button className="sm danger" onClick={hapus}>Hapus</button>}
        </div>
        {r.boleh_setujui && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!!busy} onClick={setujui}>✔ Setujui & tempel TTD saya</button>
            <button disabled={!!busy} onClick={() => setKembali('')}>Kembalikan</button>
          </div>
        )}
        {busy && <Progress value={1} max={1} label={busy} />}
        {r.status === 'menunggu' && !r.boleh_setujui && <p className="muted small">Tunjukkan QR / kode ini ke atasan untuk disetujui.</p>}
      </div>
      {formTtd && <FormTtd p={formTtd} onClose={() => setFormTtd(null)} onSaved={() => { setFormTtd(null); reloadPegawai(); notify('TTD tersimpan. Klik Setujui lagi.'); }} />}
      {kembali !== null && (
        <Modal title={'Kembalikan tiket ' + r.kode} onClose={() => setKembali(null)}>
          <Field label="Alasan / yang perlu diperbaiki"><textarea rows="3" value={kembali} onChange={(e) => setKembali(e.target.value)} /></Field>
          <div className="row end"><button onClick={() => setKembali(null)}>Batal</button><button className="primary" disabled={!kembali.trim()} onClick={kembalikan}>Kembalikan</button></div>
        </Modal>
      )}
    </div>
  );
}

/** Atasan menyetujui: ambil kedua PDF, tempel TTD atasan, unggah, tandai disetujui */
async function prosesSetujui(r, pegawaiByNip, setBusy = () => {}) {
  const ats = pegawaiByNip(r.atasan);
  if (!ats) throw new Error('Data atasan tidak ditemukan di Data Pegawai');
  const img = (await getTtd([ats.nip]))[ats.nip];
  if (!img) throw new Error(`${ats.nama} belum punya TTD. Buat tanda tangan dulu.`);
  setBusy(`Menyiapkan berkas ${r.nama}…`);
  const [b1, b2] = [await getFileBytes(r.file_presensi), await getFileBytes(r.file_kinerja)];
  const p1 = await tempelTtdNama(b1, ats, img);
  const p2 = await tempelTtdNama(b2, ats, img);
  setBusy(`Mengunggah berkas ${r.nama}…`);
  const fp = await uploadFile(p1, { name: `Presensi_${r.bulan}_${r.nip}.pdf`, mime: 'application/pdf', kind: 'bukti', owner_nip: r.nip });
  const fk = await uploadFile(p2, { name: `Kinerja_${r.bulan}_${r.nip}.pdf`, mime: 'application/pdf', kind: 'bukti', owner_nip: r.nip });
  return call('berkas.setujui', { id: r.id, file_presensi: fp, file_kinerja: fk });
}

function CekTiket({ kodeAwal, onRevisi }) {
  const { user, pegawaiByNip, notify } = useApp();
  const staff = user.role !== 'pegawai';
  const [mode, setMode] = useState(kodeAwal ? 'kode' : staff ? 'nama' : 'saya');
  const [kode, setKode] = useState(kodeAwal || '');
  const [nip, setNip] = useState('');
  const [bulan, setBulan] = useState(bulanIni());
  const [hasil, setHasil] = useState(null);

  const cari = useCallback(async (o) => {
    setHasil(null);
    try { setHasil(await call('berkas.cari', o)); } catch (e) { notify(e.message, 'err'); setHasil([]); }
  }, [notify]);
  useEffect(() => {
    if (kodeAwal) { setKode(kodeAwal); setMode('kode'); cari({ kode: kodeAwal }); }
    else if (!staff && user.nip) cari({ nip: user.nip });
  }, [kodeAwal]); // eslint-disable-line

  const go = () => {
    if (mode === 'kode') return kode.trim().length >= 6 ? cari({ kode }) : notify('Kode tiket 6 karakter', 'err');
    if (mode === 'saya') return cari({ nip: user.nip });
    if (!nip) return notify('Pilih pegawai', 'err');
    cari({ nip, bulan });
  };
  const ubah = (i) => (r) => setHasil((h) => (r ? h.map((x, j) => (j === i ? r : x)) : h.filter((_, j) => j !== i)));
  const modes = [...(user.nip ? [['saya', 'Tiket saya']] : []), ['nama', 'Cari nama / NIP + bulan'], ['kode', 'Cari kode 6 karakter']];

  return (
    <>
      <div className="card form">
        <div className="chips">{modes.map(([id, l]) => <button key={id} className={'sm ' + (mode === id ? 'primary' : '')} onClick={() => setMode(id)}>{l}</button>)}</div>
        {mode === 'kode' && <Field label="Kode tiket"><input value={kode} maxLength={6} onChange={(e) => setKode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && go()} placeholder="mis. K7Q2MX" style={{ letterSpacing: 3, fontFamily: 'monospace' }} /></Field>}
        {mode === 'nama' && (
          <div className="grid2">
            <Field label="Pegawai (ketik nama / NIP)"><PilihPegawai value={nip} onChange={setNip} /></Field>
            <Field label="Bulan"><input type="month" value={bulan} onChange={(e) => setBulan(e.target.value)} /></Field>
          </div>
        )}
        <button className="primary" onClick={go}>🔎 Tampilkan tiket</button>
        {mode === 'nama' && nip && !pegawaiByNip(nip) && <p className="muted small">Pegawai tidak ditemukan.</p>}
      </div>
      {hasil === null ? null : hasil.length ? hasil.map((r, i) => <TiketCard key={r.id} r={r} onUbah={ubah(i)} onRevisi={onRevisi} />)
        : <div className="card muted center pad">Tiket tidak ditemukan.</div>}
    </>
  );
}

/* ===================== PERSETUJUAN ATASAN ===================== */
function Persetujuan() {
  const { user, pegawaiByNip, notify } = useApp();
  const [bulan, setBulan] = useState('');
  const [status, setStatus] = useState('menunggu');
  const [semua, setSemua] = useState(user.role === 'admin' && !user.nip);
  const [list, setList] = useState(null);
  const [pilih, setPilih] = useState([]);
  const [busy, setBusy] = useState('');
  const [buka, setBuka] = useState(null);

  const load = useCallback(async () => {
    setList(null); setPilih([]);
    try { setList(await call('berkas.cari', { status, ...(bulan ? { bulan } : {}), ...(semua ? {} : { bawahan: 1 }) })); } catch (e) { notify(e.message, 'err'); setList([]); }
  }, [bulan, status, semua, notify]);
  useEffect(() => { load(); }, [load]);

  const setujuiPilihan = async () => {
    const rows = list.filter((r) => pilih.includes(r.id));
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      try { await prosesSetujui(rows[i], pegawaiByNip, (t) => setBusy(`(${i + 1}/${rows.length}) ${t}`)); ok++; } catch (e) { notify(`${rows[i].nama}: ${e.message}`, 'err'); }
    }
    setBusy(''); if (ok) notify(`${ok} berkas disetujui`); load();
  };
  const bisa = (list || []).filter((r) => r.boleh_setujui);

  return (
    <>
      <div className="toolbar">
        <input type="month" value={bulan} onChange={(e) => setBulan(e.target.value)} style={{ width: 170 }} title="Kosongkan untuk semua bulan" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 170 }}>
          <option value="menunggu">Menunggu</option><option value="dikembalikan">Dikembalikan</option><option value="disetujui">Disetujui</option>
        </select>
        {user.role === 'admin' && <label className="check"><input type="checkbox" checked={semua} onChange={(e) => setSemua(e.target.checked)} /> Semua pegawai</label>}
        <span className="grow" />
        {status === 'menunggu' && bisa.length > 0 && <>
          <label className="check"><input type="checkbox" checked={pilih.length === bisa.length} onChange={(e) => setPilih(e.target.checked ? bisa.map((r) => r.id) : [])} /> Pilih semua</label>
          <button className="primary" disabled={!pilih.length || !!busy} onClick={setujuiPilihan}>✔ Setujui & TTD ({pilih.length})</button>
        </>}
      </div>
      {busy && <Progress value={1} max={1} label={busy} />}
      {list === null ? <div className="card muted center pad">Memuat…</div> : !list.length ? <div className="card muted center pad">Tidak ada berkas {STATUS[status][0].toLowerCase()}.</div> : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th></th><th>Pegawai</th><th>Bulan</th><th>Jam kerja</th><th>Kode</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>{r.boleh_setujui && <input type="checkbox" checked={pilih.includes(r.id)} onChange={() => setPilih((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} />}</td>
                  <td><b>{r.nama}</b><div className="muted small">{r.nip}</div></td>
                  <td>{namaBulan(r.bulan)}</td>
                  <td><b>{fmtPersen(r.persen_jam)}</b></td>
                  <td><code>{r.kode}</code></td>
                  <td><Status s={r.status} /></td>
                  <td><button className="sm" onClick={() => setBuka(r)}>Buka</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {buka && (
        <Modal wide title={'Tiket ' + buka.kode} onClose={() => { setBuka(null); load(); }}>
          <TiketCard r={buka} onUbah={(r) => (r ? setBuka(r) : (setBuka(null), load()))} />
        </Modal>
      )}
    </>
  );
}

/* ===================== REKAP (admin/operator) ===================== */
function Rekap() {
  const { notify } = useApp();
  const [bulan, setBulan] = useState(bulanIni());
  const [filter, setFilter] = useState('');
  const [list, setList] = useState(null);
  const [prog, setProg] = useState(null);
  const load = useCallback(async () => {
    setList(null);
    try { setList(await call('berkas.rekap', { bulan })); } catch (e) { notify(e.message, 'err'); setList([]); }
  }, [bulan, notify]);
  useEffect(() => { load(); }, [load]);

  const tampil = (list || []).filter((r) => !filter || (filter === 'belum' ? !r.status : r.status === filter));
  const hitung = (s) => (list || []).filter((r) => (s ? r.status === s : !r.status)).length;

  const excel = async () => {
    const head = ['No', 'NIP', 'Nama', 'Jabatan', 'Atasan', '% Jam Kerja', '% Kehadiran', 'Kode Tiket', 'Status', 'Catatan'].map((v) => ({ value: v, fontWeight: 'bold' }));
    const rows = tampil.map((r, i) => [i + 1, r.nip, r.nama, r.jabatan, r.nama_atasan, r.persen_jam, r.persen_hadir, r.kode, r.status ? STATUS[r.status][0] : 'Belum kirim', r.catatan]
      .map((v) => ({ value: v ?? '', type: typeof v === 'number' ? Number : String })));
    const blob = await writeExcelFile([head, ...rows], { columns: [{ width: 5 }, { width: 21 }, { width: 30 }, { width: 30 }, { width: 28 }, { width: 12 }, { width: 12 }, { width: 11 }, { width: 16 }, { width: 30 }] }).toBlob();
    downloadBlob(blob, `Rekap_Berkas_Bulanan_${bulan}.xlsx`, blob.type);
  };
  const zip = async () => {
    const ok = (list || []).filter((r) => r.status === 'disetujui');
    if (!ok.length) return notify('Belum ada berkas yang disetujui bulan ini', 'err');
    try {
      const z = new JSZip();
      for (let i = 0; i < ok.length; i++) {
        const r = { ...ok[i], bulan };
        setProg({ v: i + 1, m: ok.length, l: `Mengunduh ${i + 1} / ${ok.length}` });
        z.file(`Presensi/${namaFile(r, 'Presensi')}`, await getFileBytes(r.file_presensi));
        z.file(`Kinerja/${namaFile(r, 'Kinerja')}`, await getFileBytes(r.file_kinerja));
      }
      setProg({ v: 1, m: 1, l: 'Membuat ZIP…' });
      downloadBlob(await z.generateAsync({ type: 'blob', compression: 'STORE' }), `Berkas_Disetujui_${bulan}.zip`, 'application/zip');
    } catch (e) { notify(e.message, 'err'); } finally { setProg(null); }
  };

  return (
    <>
      <div className="toolbar">
        <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} style={{ width: 170 }} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 200 }}>
          <option value="">Semua ({list?.length || 0})</option>
          <option value="belum">Belum kirim ({hitung('')})</option>
          <option value="menunggu">Menunggu atasan ({hitung('menunggu')})</option>
          <option value="dikembalikan">Dikembalikan ({hitung('dikembalikan')})</option>
          <option value="disetujui">Disetujui ({hitung('disetujui')})</option>
        </select>
        <span className="grow" />
        <button disabled={!list?.length} onClick={excel}>⬇ Excel</button>
        <button disabled={!list?.length || !!prog} onClick={zip}>⬇ ZIP PDF disetujui</button>
      </div>
      {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}
      {list === null ? <div className="card muted center pad">Memuat…</div> : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>No</th><th>Pegawai</th><th>Atasan</th><th>Jam kerja</th><th>Kehadiran</th><th>Kode</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {tampil.map((r, i) => (
                <tr key={r.nip}>
                  <td>{i + 1}</td>
                  <td><b>{r.nama}</b><div className="muted small">{r.nip}</div></td>
                  <td className="small">{r.nama_atasan || <span className="muted">-</span>}</td>
                  <td><b>{fmtPersen(r.persen_jam)}</b></td>
                  <td>{fmtPersen(r.persen_hadir)}</td>
                  <td>{r.kode ? <code>{r.kode}</code> : '-'}</td>
                  <td><Status s={r.status} /></td>
                  <td>{r.file_presensi && <><button className="sm" onClick={() => lihat(r.file_presensi, notify)}>Presensi</button> <button className="sm" onClick={() => lihat(r.file_kinerja, notify)}>Kinerja</button></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
