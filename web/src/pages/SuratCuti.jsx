import { useEffect, useState } from 'react';
import { useApp } from '../ctx.js';
import { getTtd, simpanDokumen } from '../api.js';
import { PilihPegawai, Field, Progress } from '../components.jsx';
import { buatBerkasCuti, JENIS_CUTI, STATUS_PEG, KEPUTUSAN } from '../lib/cuti.js';
import { hariKerja, statusDariNip } from '../lib/naskah.js';
import { todayISO } from '../lib/terbilang.js';
import { downloadBlob, openBlob } from '../lib/files.js';

/** Masa kerja dari TMT pada NIP PNS (digit 9–14 = tahun & bulan pengangkatan) */
function masaKerjaNip(nip) {
  const n = String(nip || '').replace(/\D/g, '');
  const y = +n.slice(8, 12), m = +n.slice(12, 14);
  if (n.length !== 18 || !(m >= 1 && m <= 12) || y < 1960) return '';
  const now = new Date();
  let bln = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  if (bln < 0) return '';
  const th = Math.floor(bln / 12); bln %= 12;
  return [th && `${th} tahun`, bln && `${bln} bulan`].filter(Boolean).join(' ') || '0 bulan';
}

export default function SuratCuti({ set }) {
  const { pegawaiByNip, notify } = useApp();
  const [f, setF] = useState({
    nip: '', status: 'PNS', masaKerja: '', jenis: JENIS_CUTI[0], alasan: JENIS_CUTI[0], mulai: todayISO(), selesai: todayISO(), lama: 1,
    n2: '', n1: '', n: '', alamatCuti: '', telp: '', tanggal: todayISO(), nomorPengantar: '', nomorIzin: '',
    atasan: set.ttd_nip || '', jabatanAtasan: set.ttd_jabatan || '', putusAtasan: 'DISETUJUI', putusPejabat: 'DISETUJUI',
    pengantar: true, izin: true, formulir: true, ttd: true
  });
  const [pdf, setPdf] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const upd = (o) => { setF((x) => ({ ...x, ...o })); setPdf(null); };
  const ev = (k) => (e) => upd({ [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const peg = pegawaiByNip(f.nip);
  const atasan = pegawaiByNip(f.atasan);

  const pilihPegawai = (nip) => {
    const st = statusDariNip(nip);
    upd({ nip, status: st === 'PNS' ? 'PNS' : (f.status === 'PNS' ? 'PPPK PW' : f.status), masaKerja: st === 'PNS' ? masaKerjaNip(nip) : '' });
  };
  const ubahTgl = (k) => (e) => {
    const o = { ...f, [k]: e.target.value };
    if (k === 'mulai' && o.selesai < o.mulai) o.selesai = o.mulai;
    upd({ [k]: e.target.value, selesai: o.selesai, lama: hariKerja(o.mulai, o.selesai) || 1 });
  };
  const ubahJenis = (e) => upd({ jenis: e.target.value, alasan: !f.alasan || JENIS_CUTI.includes(f.alasan) ? e.target.value : f.alasan });

  const buat = async () => {
    if (!peg) return notify('Pilih pegawai yang mengajukan cuti', 'err');
    if (f.selesai < f.mulai) return notify('Tanggal selesai tidak boleh sebelum tanggal mulai', 'err');
    if (!f.pengantar && !f.izin && !f.formulir) return notify('Centang minimal satu dokumen', 'err');
    setBusy('Menyusun berkas cuti…');
    try {
      let m = {};
      if (f.ttd) {
        m = await getTtd([peg.nip, atasan?.nip].filter(Boolean));
        const kosong = [peg, atasan].filter((p) => p && !m[p.nip]).map((p) => p.nama);
        if (kosong.length) notify(`Belum punya TTD: ${kosong.join(', ')} — kolom TTD dikosongkan`, 'err');
      }
      const bytes = await buatBerkasCuti({
        set, peg, status: f.status, masaKerja: f.masaKerja, jenis: f.jenis, alasan: f.alasan, lama: f.lama, mulai: f.mulai, selesai: f.selesai,
        catatan: { n2: f.n2, n1: f.n1, n: f.n }, alamatCuti: f.alamatCuti, telp: f.telp, tanggal: f.tanggal,
        nomorPengantar: f.nomorPengantar, nomorIzin: f.nomorIzin, atasan, jabatanAtasan: f.jabatanAtasan,
        putusAtasan: f.putusAtasan, putusPejabat: f.putusPejabat, ttdPegawai: m[peg.nip], ttdAtasan: atasan ? m[atasan.nip] : null,
        dokumen: { pengantar: f.pengantar, izin: f.izin, formulir: f.formulir }
      });
      setPdf(bytes);
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  const nama = () => `${f.jenis.replace(/\s+/g, '_')}_${peg?.nip}_${f.mulai}.pdf`;
  const simpan = async () => {
    setBusy('Menyimpan ke arsip…');
    try {
      await simpanDokumen(pdf, nama(), 'application/pdf', {
        jenis: 'Cuti', judul: `Berkas ${f.jenis} — ${peg.nama}`, nip: peg.nip, nama: peg.nama, tanggal: f.mulai,
        keterangan: `${f.lama} hari kerja, ${f.mulai} s/d ${f.selesai}. ${f.alasan}`.slice(0, 290)
      });
      notify('Berkas cuti tersimpan di Arsip');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <div className="split">
      <div className="card form">
        <Field label="Pegawai yang mengajukan cuti"><PilihPegawai value={f.nip} onChange={pilihPegawai} /></Field>
        <div className="grid2">
          <Field label="Status pegawai" hint="Menentukan kalimat surat & label NIP/NIK.">
            <select value={f.status} onChange={ev('status')}>{Object.keys(STATUS_PEG).map((k) => <option key={k} value={k}>{k === 'PPPK PW' ? 'PPPK Paruh Waktu' : k}</option>)}</select>
          </Field>
          <Field label="Masa kerja"><input value={f.masaKerja} onChange={ev('masaKerja')} placeholder="mis. 12 tahun" /></Field>
        </div>
        <div className="grid2">
          <Field label="Jenis cuti"><select value={f.jenis} onChange={ubahJenis}>{JENIS_CUTI.map((j) => <option key={j}>{j}</option>)}</select></Field>
          <Field label="Alasan cuti"><input value={f.alasan} onChange={ev('alasan')} /></Field>
          <Field label="Mulai tanggal"><input type="date" value={f.mulai} onChange={ubahTgl('mulai')} /></Field>
          <Field label="Sampai tanggal"><input type="date" value={f.selesai} min={f.mulai} onChange={ubahTgl('selesai')} /></Field>
        </div>
        <Field label="Lama cuti (hari kerja)" hint="Dihitung otomatis Senin–Jumat. Kurangi sendiri bila ada hari libur nasional.">
          <input type="number" min="1" value={f.lama} onChange={ev('lama')} style={{ maxWidth: 120 }} />
        </Field>
        <Field label="Sisa cuti tahunan (catatan kepegawaian, opsional)">
          <div className="grid3">
            <input value={f.n2} onChange={ev('n2')} placeholder="N-2" />
            <input value={f.n1} onChange={ev('n1')} placeholder="N-1" />
            <input value={f.n} onChange={ev('n')} placeholder="N (tahun ini)" />
          </div>
        </Field>
        <div className="grid2">
          <Field label="Alamat selama cuti"><input value={f.alamatCuti} onChange={ev('alamatCuti')} /></Field>
          <Field label="Telepon"><input value={f.telp} onChange={ev('telp')} /></Field>
        </div>
        <div className="grid2">
          <Field label="Tanggal surat"><input type="date" value={f.tanggal} onChange={ev('tanggal')} /></Field>
          <Field label="Nomor surat pengantar"><input value={f.nomorPengantar} onChange={ev('nomorPengantar')} placeholder="800.1.11.4/…/433.120/2026" /></Field>
        </div>
        <Field label="Nomor surat izin cuti" hint="Boleh dikosongkan — biasanya diisi Sekretariat Daerah."><input value={f.nomorIzin} onChange={ev('nomorIzin')} /></Field>
        <Field label="Atasan langsung / penanda tangan pengantar"><PilihPegawai value={f.atasan} exclude={f.nip} onChange={(v) => upd({ atasan: v })} /></Field>
        <Field label="Jabatan atasan"><textarea rows="2" value={f.jabatanAtasan} onChange={ev('jabatanAtasan')} /></Field>
        <div className="grid2">
          <Field label="Pertimbangan atasan"><select value={f.putusAtasan} onChange={ev('putusAtasan')}><option value="">(dikosongkan)</option>{KEPUTUSAN.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Keputusan pejabat berwenang"><select value={f.putusPejabat} onChange={ev('putusPejabat')}><option value="">(dikosongkan)</option>{KEPUTUSAN.map((k) => <option key={k}>{k}</option>)}</select></Field>
        </div>
        <div>
          <p className="muted small">Dokumen yang dibuat (jadi satu PDF):</p>
          <label className="check"><input type="checkbox" checked={f.pengantar} onChange={ev('pengantar')} /> Surat pengantar ke Bupati</label>
          <label className="check"><input type="checkbox" checked={f.izin} onChange={ev('izin')} /> Konsep Surat Izin Cuti (kop Sekretariat Daerah)</label>
          <label className="check"><input type="checkbox" checked={f.formulir} onChange={ev('formulir')} /> Formulir permintaan & pemberian cuti</label>
        </div>
        <label className="check"><input type="checkbox" checked={f.ttd} onChange={ev('ttd')} /> Tempel TTD digital pegawai & atasan</label>
        {busy && <Progress value={1} max={1} label={busy} />}
        <button className="primary" disabled={!peg || !!busy} onClick={buat}>Buat berkas cuti</button>
        {pdf && (
          <div className="row">
            <button onClick={() => downloadBlob(pdf, nama())}>Unduh PDF</button>
            <button onClick={() => openBlob(pdf)}>Buka / Cetak</button>
            <button className="primary" disabled={!!busy} onClick={simpan}>Simpan ke Arsip</button>
          </div>
        )}
      </div>
      <div className="preview card">{url && pdf ? <iframe title="Pratinjau berkas cuti" src={url} /> : <div className="muted center pad">Pratinjau berkas cuti</div>}</div>
    </div>
  );
}
