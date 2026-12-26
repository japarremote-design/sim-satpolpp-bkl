import { useEffect, useState } from 'react';
import { useApp } from '../ctx.js';
import { getTtd, simpanDokumen } from '../api.js';
import { PilihPegawai, Field } from '../components.jsx';
import { buatSuratPresensi, JENIS_PRESENSI } from '../lib/surat.js';
import { todayISO, tanggalTerbilang } from '../lib/terbilang.js';
import { downloadBlob, openBlob } from '../lib/files.js';
import { call } from '../api.js';
import { SuratTugas, SuratSPD, PengaturanSurat } from './SuratDinas.jsx';
import SuratCuti from './SuratCuti.jsx';

const TABS = [['pernyataan', 'Pernyataan Tidak E-Presensi'], ['tugas', 'Surat Tugas'], ['spd', 'SPD (Perjalanan Dinas)'], ['cuti', 'Cuti Pegawai'], ['kop', '⚙️ Kop & Penandatangan']];

export default function Surat() {
  const { notify, user } = useApp();
  const [tab, setTab] = useState('pernyataan');
  const [set, setSet] = useState(null);
  const [prefillSpd, setPrefillSpd] = useState(null);
  const load = () => call('pengaturan.get').then(setSet).catch((e) => notify(e.message, 'err'));
  useEffect(() => { load(); }, []); // eslint-disable-line
  const tabs = TABS.filter(([id]) => id !== 'kop' || user.role === 'admin');
  return (
    <section>
      <div className="head">
        <h2>Pembuatan Surat</h2>
        <p className="muted">Data pegawai, atasan, dan TTD diambil otomatis dari Data Pegawai. Format bisa disesuaikan bila ada contoh resmi dari kantor.</p>
      </div>
      <div className="tabs">
        {tabs.map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      {!set && <div className="card muted center pad">Memuat pengaturan surat…</div>}
      {set && tab === 'pernyataan' && <SuratPernyataan set={set} />}
      {set && tab === 'tugas' && <SuratTugas set={set} onSpd={(d) => { setPrefillSpd(d); setTab('spd'); }} />}
      {set && tab === 'spd' && <SuratSPD set={set} prefill={prefillSpd} />}
      {set && tab === 'cuti' && <SuratCuti set={set} />}
      {set && tab === 'kop' && <PengaturanSurat set={set} onSaved={load} />}
    </section>
  );
}

function SuratPernyataan({ set: pengaturan }) {
  const { pegawaiByNip, notify } = useApp();
  const [f, setF] = useState({ nip: '', atasan: '', tanggal: todayISO(), jenis: JENIS_PRESENSI[0], alasan: 'sakit', tempat: pengaturan.tempat || 'Bangkalan', tanggalSurat: todayISO(), ttd: true });
  const [pdf, setPdf] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');

  const peg = pegawaiByNip(f.nip);
  const ats = pegawaiByNip(f.atasan);
  useEffect(() => { if (peg) setF((x) => ({ ...x, atasan: peg.nip_atasan || x.atasan })); }, [f.nip]); // eslint-disable-line
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setPdf(null); };

  const buat = async () => {
    if (!peg) return notify('Pilih pegawai dulu', 'err');
    setBusy('Menyusun surat…');
    try {
      let tp = null, ta = null;
      if (f.ttd) {
        const m = await getTtd([peg.nip, ats?.nip].filter(Boolean));
        tp = m[peg.nip]; ta = ats ? m[ats.nip] : null;
        if (!tp) notify(`${peg.nama} belum punya TTD — kolom TTD dikosongkan`, 'err');
        else if (ats && !ta) notify(`Atasan (${ats.nama}) belum punya TTD — kolom TTD dikosongkan`, 'err');
      }
      const bytes = await buatSuratPresensi({ pegawai: peg, atasan: ats, tanggal: f.tanggal, jenis: f.jenis, alasan: f.alasan, tempat: f.tempat, tanggalSurat: f.tanggalSurat, ttdPegawai: tp, ttdAtasan: ta });
      setPdf(bytes);
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  const nama = () => `Surat_Pernyataan_Presensi_${peg.nip}_${f.tanggal}.pdf`;
  const simpan = async () => {
    setBusy('Menyimpan ke arsip…');
    try {
      await simpanDokumen(pdf, nama(), 'application/pdf',
        { jenis: 'Surat Pernyataan', judul: 'Surat Pernyataan Tidak Melakukan E-Presensi', nip: peg.nip, nama: peg.nama, tanggal: f.tanggal, keterangan: `${f.jenis} — ${f.alasan}` });
      notify('Surat tersimpan di Arsip');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <>
      <div className="split">
        <div className="card form">
          <Field label="Pegawai yang membuat pernyataan"><PilihPegawai value={f.nip} onChange={(v) => { setF({ ...f, nip: v }); setPdf(null); }} /></Field>
          <Field label="Atasan langsung" hint={peg && !peg.nip_atasan ? 'Atasan belum diatur di Data Pegawai — pilih manual.' : ''}>
            <PilihPegawai value={f.atasan} exclude={f.nip} onChange={(v) => { setF({ ...f, atasan: v }); setPdf(null); }} />
          </Field>
          <div className="grid2">
            <Field label="Tanggal tidak presensi"><input type="date" value={f.tanggal} onChange={set('tanggal')} /></Field>
            <Field label="Yang tidak direkam">
              <select value={f.jenis} onChange={set('jenis')}>{JENIS_PRESENSI.map((j) => <option key={j}>{j}</option>)}</select>
            </Field>
          </div>
          <Field label="Alasan (dikarenakan …)"><input value={f.alasan} onChange={set('alasan')} placeholder="sakit / dinas luar / gangguan aplikasi" /></Field>
          <div className="grid2">
            <Field label="Tempat surat"><input value={f.tempat} onChange={set('tempat')} /></Field>
            <Field label="Tanggal surat"><input type="date" value={f.tanggalSurat} onChange={set('tanggalSurat')} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={f.ttd} onChange={set('ttd')} /> Tempel TTD digital (kosongkan untuk TTD basah)</label>
          {f.tanggal && <p className="muted small">“…pada {tanggalTerbilang(f.tanggal)} tidak melakukan perekaman kehadiran ({f.jenis}) dikarenakan {f.alasan}.”</p>}
          <button className="primary" disabled={!peg || !!busy} onClick={buat}>{busy || 'Buat surat'}</button>
          {pdf && (
            <div className="row">
              <button onClick={() => downloadBlob(pdf, nama())}>Unduh PDF</button>
              <button onClick={() => openBlob(pdf)}>Buka / Cetak</button>
              <button className="primary" disabled={!!busy} onClick={simpan}>Simpan ke Arsip</button>
            </div>
          )}
        </div>
        <div className="preview card">{url && pdf ? <iframe title="Pratinjau" src={url} /> : <div className="muted center pad">Pratinjau surat muncul di sini</div>}</div>
      </div>
    </>
  );
}
