import { useEffect, useState } from 'react';
import { useApp } from '../ctx.js';
import { call, getTtd, simpanDokumen } from '../api.js';
import { PilihPegawai, Field, Progress } from '../components.jsx';
import { buatSuratTugas, JUDUL_ST, BATAS_KEPADA } from '../lib/suratTugas.js';
import { buatSPD } from '../lib/spd.js';
import { todayISO } from '../lib/terbilang.js';
import { downloadBlob, openBlob } from '../lib/files.js';

const baris = (t) => String(t || '').split('\n').map((s) => s.trim()).filter(Boolean);
const ALAT = ['Kendaraan Dinas', 'Kendaraan Umum', 'Kendaraan Pribadi', 'Kereta Api', 'Kapal Laut', 'Pesawat Udara'];
const safe = (s) => String(s || '').replace(/[^\w.-]+/g, '_').slice(0, 60);

/** Daftar banyak pegawai (chip + pencarian) */
function MultiPegawai({ value, onChange }) {
  const { pegawaiByNip } = useApp();
  const [pick, setPick] = useState('');
  useEffect(() => {
    if (pick) { if (!value.includes(pick)) onChange([...value, pick]); setPick(''); }
  }, [pick]); // eslint-disable-line
  return (
    <div className="form">
      {value.length > 0 && (
        <div className="chips">
          {value.map((n, i) => (
            <span key={n} className="chip">{i + 1}. {pegawaiByNip(n)?.nama || n}
              <button type="button" className="x" onClick={() => onChange(value.filter((x) => x !== n))}>×</button></span>
          ))}
        </div>
      )}
      <PilihPegawai value={pick} onChange={setPick} placeholder="+ Tambah pegawai (ketik nama / NIP)…" />
    </div>
  );
}

/** Hasil PDF: pratinjau + unduh + buka */
function useHasil() {
  const [pdf, setPdf] = useState(null);
  const [url, setUrl] = useState('');
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const tampil = (bytes) => { setPdf(bytes); setUrl(bytes ? URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) : ''); };
  return { pdf, url, tampil };
}

async function ambilTtd(nips, pakai, notify) {
  if (!pakai) return {};
  const ada = nips.filter(Boolean);
  if (!ada.length) return {};
  const m = await getTtd(ada);
  const kosong = ada.filter((n) => !m[n]);
  if (kosong.length) notify('Sebagian penanda tangan belum punya TTD — kolom TTD dikosongkan', 'err');
  return m;
}

/* ===================== SURAT TUGAS ===================== */
export function SuratTugas({ set, onSpd }) {
  const { pegawaiByNip, notify } = useApp();
  const [f, setF] = useState({
    judul: JUDUL_ST[0], kertas: 'A4', nomor: '', dasar: '', pegawai: [], untuk: '', penutup: false,
    judulLampiran: 'DAFTAR NAMA PEGAWAI\nSATUAN POLISI PAMONG PRAJA KABUPATEN BANGKALAN',
    tempat: set.tempat || 'Bangkalan', tanggal: todayISO(), ttdNip: set.ttd_nip || '', jabatan: set.ttd_jabatan || '', ttd: true
  });
  const { pdf, url, tampil } = useHasil();
  const [busy, setBusy] = useState('');
  const upd = (k, v) => { setF((x) => ({ ...x, [k]: v })); tampil(null); };
  const ev = (k) => (e) => upd(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
  const penandatangan = pegawaiByNip(f.ttdNip);

  const buat = async () => {
    if (!f.pegawai.length) return notify('Pilih minimal satu pegawai yang ditugaskan', 'err');
    if (!f.untuk.trim()) return notify('Isi kolom "Untuk"', 'err');
    setBusy('Menyusun surat…');
    try {
      const m = await ambilTtd([f.ttdNip], f.ttd, notify);
      tampil(await buatSuratTugas({
        set, judul: f.judul, kertas: f.kertas, nomor: f.nomor, dasar: baris(f.dasar), pegawai: f.pegawai.map(pegawaiByNip), untuk: f.untuk,
        penutup: f.penutup, judulLampiran: f.judulLampiran, tempat: f.tempat, tanggal: f.tanggal, penandatangan, jabatanTtd: f.jabatan, ttdImg: m[f.ttdNip]
      }));
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };
  const nama = () => `${f.judul === 'SURAT TUGAS' ? 'Surat_Tugas' : 'Surat_Perintah_Tugas'}_${safe(f.nomor) || f.tanggal}.pdf`;
  const simpan = async () => {
    setBusy('Menyimpan…');
    try {
      const peg = f.pegawai.map(pegawaiByNip);
      await simpanDokumen(pdf, nama(), 'application/pdf', {
        jenis: 'Surat Tugas', judul: `${f.judul === 'SURAT TUGAS' ? 'Surat Tugas' : 'Surat Perintah Tugas'} ${f.nomor || ''}`.trim(), nip: peg[0]?.nip, nama: peg[0]?.nama,
        tanggal: f.tanggal, keterangan: peg.map((p) => p?.nama).join(', ').slice(0, 290)
      });
      notify('Surat tugas tersimpan di Arsip');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <div className="split">
      <div className="card form">
        <div className="grid2">
          <Field label="Judul surat"><select value={f.judul} onChange={ev('judul')}>{JUDUL_ST.map((j) => <option key={j}>{j}</option>)}</select></Field>
          <Field label="Ukuran kertas"><select value={f.kertas} onChange={ev('kertas')}><option value="A4">A4</option><option value="F4">F4 / Folio</option></select></Field>
        </div>
        <Field label="Nomor surat"><input value={f.nomor} onChange={ev('nomor')} placeholder="800.1.11.1/…/433.110/2026" /></Field>
        <Field label="Dasar (satu poin per baris)"><textarea rows="3" value={f.dasar} onChange={ev('dasar')} placeholder={'Surat dari … Nomor … tanggal …\nPeraturan Daerah Kabupaten Bangkalan Nomor …'} /></Field>
        <Field label="Kepada (pegawai yang ditugaskan)" hint={`Lebih dari ${BATAS_KEPADA} orang otomatis jadi "(Daftar Nama Terlampir)" + lembar lampiran.`}><MultiPegawai value={f.pegawai} onChange={(v) => upd('pegawai', v)} /></Field>
        {f.pegawai.length > BATAS_KEPADA && (
          <Field label="Judul daftar lampiran"><textarea rows="2" value={f.judulLampiran} onChange={ev('judulLampiran')} /></Field>
        )}
        <Field label="Untuk" hint='Tulis kalimat tugasnya. Rincian bisa per baris dengan titik dua, mis. "Hari : Senin", "Pukul : 08.00 WIB", "Lokasi : …".'>
          <textarea rows="5" value={f.untuk} onChange={ev('untuk')} placeholder={'Mengikuti Rapat … yang dilaksanakan pada :\nHari/Tanggal : Senin, 20 Oktober 2025\nPukul : 08.00 WIB\nTempat : Ruang Rapat …'} />
        </Field>
        <label className="check"><input type="checkbox" checked={f.penutup} onChange={ev('penutup')} /> Tambah kalimat penutup ("Demikian … dipergunakan sebagaimana mestinya.")</label>
        <div className="grid2">
          <Field label="Dikeluarkan di"><input value={f.tempat} onChange={ev('tempat')} /></Field>
          <Field label="Tanggal"><input type="date" value={f.tanggal} onChange={ev('tanggal')} /></Field>
        </div>
        <Field label="Penanda tangan"><PilihPegawai value={f.ttdNip} onChange={(v) => upd('ttdNip', v)} /></Field>
        <Field label="Jabatan penanda tangan" hint="Baris kedua dst. bila jabatan panjang. Tambahkan 'a.n.' / 'Plt.' bila perlu.">
          <textarea rows="2" value={f.jabatan} onChange={ev('jabatan')} />
        </Field>
        <label className="check"><input type="checkbox" checked={f.ttd} onChange={ev('ttd')} /> Tempel TTD digital</label>
        {busy && <Progress value={1} max={1} label={busy} />}
        <button className="primary" disabled={!!busy} onClick={buat}>Buat surat tugas</button>
        {pdf && (
          <div className="row">
            <button onClick={() => downloadBlob(pdf, nama())}>Unduh PDF</button>
            <button onClick={() => openBlob(pdf)}>Buka / Cetak</button>
            <button className="primary" disabled={!!busy} onClick={simpan}>Simpan ke Arsip</button>
          </div>
        )}
        {f.pegawai.length > 0 && (
          <button onClick={() => onSpd({
            pelaksana: f.pegawai, maksud: baris(f.untuk)[0] || '', tanggal: f.tanggal,
            keterangan: f.nomor ? `${f.judul === 'SURAT TUGAS' ? 'Surat Tugas' : 'Surat Perintah Tugas'} Nomor ${f.nomor} tanggal ${f.tanggal.split('-').reverse().join('-')}` : ''
          })}>➜ Lanjut buat SPD untuk pegawai ini</button>
        )}
      </div>
      <div className="preview card">{url && pdf ? <iframe title="Pratinjau surat tugas" src={url} /> : <div className="muted center pad">Pratinjau surat tugas</div>}</div>
    </div>
  );
}

/* ===================== SPD ===================== */
export function SuratSPD({ set, prefill }) {
  const { pegawaiByNip, notify } = useApp();
  const [f, setF] = useState(() => ({
    pelaksana: [], nomor: '', kodeNo: '', tingkat: 'C', maksud: '', alat: 'Kendaraan Dinas', berangkat: set.tempat || 'Bangkalan',
    tujuan: '', tglBerangkat: todayISO(), tglKembali: todayISO(), pengikut: '', instansi: set.instansi || '', akun: set.akun || '',
    keterangan: '', tempat: set.tempat || 'Bangkalan', tanggal: todayISO(), ppkNip: set.ppk_nip || '', ppkLabel: set.ppk_label || 'Pejabat Pembuat Komitmen', ttd: true,
    ...(prefill || {})
  }));
  const { pdf, url, tampil } = useHasil();
  const [busy, setBusy] = useState('');
  const upd = (k, v) => { setF((x) => ({ ...x, [k]: v })); tampil(null); };
  const ev = (k) => (e) => upd(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value);

  const data = async (pelaksana) => {
    const m = await ambilTtd([f.ppkNip], f.ttd, notify);
    return {
      set, ...f, pelaksana: pelaksana.map(pegawaiByNip), ppk: pegawaiByNip(f.ppkNip), ppkTtd: m[f.ppkNip],
      pengikut: baris(f.pengikut).map((l) => { const [nama, lahir, ket] = l.split('|').map((x) => x.trim()); return { nama, lahir, ket }; })
    };
  };
  const cek = () => {
    if (!f.pelaksana.length) return 'Pilih pelaksana perjalanan dinas';
    if (!f.maksud.trim() || !f.tujuan.trim()) return 'Isi maksud dan tempat tujuan';
    if (f.tglKembali < f.tglBerangkat) return 'Tanggal kembali tidak boleh sebelum tanggal berangkat';
    return '';
  };
  const buat = async () => {
    const err = cek(); if (err) return notify(err, 'err');
    setBusy('Menyusun SPD…');
    try { tampil(await buatSPD(await data(f.pelaksana))); } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };
  const nama = (nip) => `SPD_${safe(f.nomor) || f.tglBerangkat}${nip ? '_' + nip : ''}.pdf`;
  const simpan = async () => {
    try {
      // satu file per pelaksana agar bisa dicari per pegawai di Arsip
      for (let i = 0; i < f.pelaksana.length; i++) {
        const p = pegawaiByNip(f.pelaksana[i]);
        setBusy(`Menyimpan ${i + 1} / ${f.pelaksana.length}…`);
        const bytes = await buatSPD(await data([p.nip]));
        await simpanDokumen(bytes, nama(p.nip), 'application/pdf', {
          jenis: 'SPD', judul: `SPD ${f.nomor || ''} — ${f.tujuan}`.trim(), nip: p.nip, nama: p.nama,
          tanggal: f.tglBerangkat, keterangan: f.maksud.slice(0, 290)
        });
      }
      notify(`${f.pelaksana.length} SPD tersimpan di Arsip`);
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <div className="split">
      <div className="card form">
        <Field label="Pelaksana perjalanan dinas" hint="Bisa lebih dari satu — dibuat 1 SPD (2 halaman) per orang.">
          <MultiPegawai value={f.pelaksana} onChange={(v) => upd('pelaksana', v)} />
        </Field>
        <div className="grid2">
          <Field label="Nomor SPD"><input value={f.nomor} onChange={ev('nomor')} /></Field>
          <Field label="Kode No."><input value={f.kodeNo} onChange={ev('kodeNo')} /></Field>
        </div>
        <Field label="Maksud perjalanan dinas"><textarea rows="2" value={f.maksud} onChange={ev('maksud')} /></Field>
        <div className="grid2">
          <Field label="Tempat berangkat"><input value={f.berangkat} onChange={ev('berangkat')} /></Field>
          <Field label="Tempat tujuan"><input value={f.tujuan} onChange={ev('tujuan')} /></Field>
          <Field label="Tanggal berangkat"><input type="date" value={f.tglBerangkat} onChange={ev('tglBerangkat')} /></Field>
          <Field label="Tanggal kembali"><input type="date" value={f.tglKembali} onChange={ev('tglKembali')} /></Field>
          <Field label="Alat angkut">
            <input list="dl-alat" value={f.alat} onChange={ev('alat')} />
            <datalist id="dl-alat">{ALAT.map((a) => <option key={a} value={a} />)}</datalist>
          </Field>
          <Field label="Tingkat biaya"><input list="dl-tingkat" value={f.tingkat} onChange={ev('tingkat')} /><datalist id="dl-tingkat">{['A', 'B', 'C', 'D'].map((a) => <option key={a} value={a} />)}</datalist></Field>
        </div>
        <Field label="Pengikut (opsional)" hint="Satu orang per baris: Nama | Tanggal lahir | Keterangan">
          <textarea rows="2" value={f.pengikut} onChange={ev('pengikut')} />
        </Field>
        <div className="grid2">
          <Field label="Pembebanan anggaran — instansi"><input value={f.instansi} onChange={ev('instansi')} /></Field>
          <Field label="Akun / kode rekening"><input value={f.akun} onChange={ev('akun')} /></Field>
        </div>
        <Field label="Keterangan lain-lain"><input value={f.keterangan} onChange={ev('keterangan')} /></Field>
        <div className="grid2">
          <Field label="Dikeluarkan di"><input value={f.tempat} onChange={ev('tempat')} /></Field>
          <Field label="Tanggal SPD"><input type="date" value={f.tanggal} onChange={ev('tanggal')} /></Field>
        </div>
        <div className="grid2">
          <Field label="Sebutan pejabat"><input list="dl-ppk" value={f.ppkLabel} onChange={ev('ppkLabel')} />
            <datalist id="dl-ppk">{['Pejabat Pembuat Komitmen', 'Pengguna Anggaran', 'Kuasa Pengguna Anggaran'].map((a) => <option key={a} value={a} />)}</datalist></Field>
          <Field label="Nama pejabat"><PilihPegawai value={f.ppkNip} onChange={(v) => upd('ppkNip', v)} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.ttd} onChange={ev('ttd')} /> Tempel TTD digital pejabat</label>
        {busy && <Progress value={1} max={1} label={busy} />}
        <button className="primary" disabled={!!busy} onClick={buat}>Buat SPD</button>
        {pdf && (
          <div className="row">
            <button onClick={() => downloadBlob(pdf, nama())}>Unduh PDF</button>
            <button onClick={() => openBlob(pdf)}>Buka / Cetak</button>
            <button className="primary" disabled={!!busy} onClick={simpan}>Simpan ke Arsip</button>
          </div>
        )}
      </div>
      <div className="preview card">{url && pdf ? <iframe title="Pratinjau SPD" src={url} /> : <div className="muted center pad">Pratinjau SPD (lembar depan & belakang)</div>}</div>
    </div>
  );
}

/* ===================== PENGATURAN KOP ===================== */
async function kecilkanLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 320 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}

export function PengaturanSurat({ set, onSaved }) {
  const { notify } = useApp();
  const [f, setF] = useState(set);
  const [busy, setBusy] = useState(false);
  const ev = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const simpan = async () => {
    setBusy(true);
    try { await call('pengaturan.save', { pengaturan: f }); notify('Pengaturan surat tersimpan'); onSaved(); } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="card form narrow wide-ok">
      <h3>Kop surat</h3>
      <div className="row">
        <img src={f.logo || '/logo-pemkab.png'} alt="" style={{ width: 64, height: 64, objectFit: 'contain', background: '#fff', border: '1px solid var(--line)', borderRadius: 8 }} />
        <div className="form">
          <label className="btn sm">Ganti logo kop<input type="file" hidden accept="image/png,image/jpeg" onChange={async (e) => { const fl = e.target.files[0]; if (fl) setF({ ...f, logo: await kecilkanLogo(fl) }); e.target.value = ''; }} /></label>
          {f.logo && <button className="sm" onClick={() => setF({ ...f, logo: '' })}>Pakai logo bawaan (Pemkab Bangkalan)</button>}
        </div>
      </div>
      <Field label="Baris 1"><input value={f.kop1} onChange={ev('kop1')} /></Field>
      <Field label="Baris 2 (nama instansi)"><input value={f.kop2} onChange={ev('kop2')} /></Field>
      <Field label="Alamat"><input value={f.alamat} onChange={ev('alamat')} placeholder="Jl. … No. … Bangkalan 691…" /></Field>
      <Field label="Telepon & laman"><input value={f.kontak} onChange={ev('kontak')} /></Field>
      <Field label="Pos-el"><input value={f.kontak2 || ''} onChange={ev('kontak2')} /></Field>
      <h3>Isian bawaan</h3>
      <Field label="Tempat surat dikeluarkan"><input value={f.tempat} onChange={ev('tempat')} /></Field>
      <Field label="Penanda tangan Surat Tugas"><PilihPegawai value={f.ttd_nip} onChange={(v) => setF({ ...f, ttd_nip: v })} /></Field>
      <Field label="Jabatan penanda tangan"><textarea rows="2" value={f.ttd_jabatan} onChange={ev('ttd_jabatan')} /></Field>
      <div className="grid2">
        <Field label="Sebutan pejabat di SPD"><input value={f.ppk_label} onChange={ev('ppk_label')} /></Field>
        <Field label="Pejabat SPD"><PilihPegawai value={f.ppk_nip} onChange={(v) => setF({ ...f, ppk_nip: v })} /></Field>
      </div>
      <Field label="Instansi / unit kerja"><input value={f.instansi} onChange={ev('instansi')} /></Field>
      <Field label="Akun / kode rekening perjalanan dinas"><input value={f.akun} onChange={ev('akun')} /></Field>
      <h3>Berkas cuti</h3>
      <div className="grid2">
        <Field label="Tujuan surat (Yth.)"><input value={f.cuti_kepada || ''} onChange={ev('cuti_kepada')} /></Field>
        <Field label="Kota tujuan"><input value={f.cuti_kota || ''} onChange={ev('cuti_kota')} /></Field>
      </div>
      <div className="grid2">
        <Field label="Paraf hierarki (satu per baris)"><textarea rows="3" value={f.cuti_paraf || ''} onChange={ev('cuti_paraf')} /></Field>
        <Field label="Tembusan (satu per baris)"><textarea rows="3" value={f.cuti_tembusan || ''} onChange={ev('cuti_tembusan')} /></Field>
      </div>
      <p className="muted small">Pejabat pemberi cuti & kop Surat Izin Cuti (Sekretariat Daerah):</p>
      <div className="grid2">
        <Field label="Nama pejabat"><input value={f.sekda_nama || ''} onChange={ev('sekda_nama')} /></Field>
        <Field label="NIP pejabat"><input value={f.sekda_nip || ''} onChange={ev('sekda_nip')} /></Field>
        <Field label="Pangkat"><input value={f.sekda_pangkat || ''} onChange={ev('sekda_pangkat')} /></Field>
        <Field label="Jabatan"><input value={f.sekda_jabatan || ''} onChange={ev('sekda_jabatan')} /></Field>
      </div>
      <Field label="Kop baris 2"><input value={f.setda_kop2 || ''} onChange={ev('setda_kop2')} /></Field>
      <div className="grid2">
        <Field label="Alamat & telepon"><input value={f.setda_alamat || ''} onChange={ev('setda_alamat')} /></Field>
        <Field label="Kota & kode pos"><input value={f.setda_alamat2 || ''} onChange={ev('setda_alamat2')} /></Field>
      </div>
      <button className="primary" disabled={busy} onClick={simpan}>{busy ? 'Menyimpan…' : 'Simpan pengaturan'}</button>
    </div>
  );
}
