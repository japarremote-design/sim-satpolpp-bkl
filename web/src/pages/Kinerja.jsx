import { useCallback, useEffect, useMemo, useState } from 'react';
import writeExcelFile from 'write-excel-file/browser';
import { useApp } from '../ctx.js';
import { call, uploadFile, getFileBytes, buktiUrl, MAX_UPLOAD } from '../api.js';
import { Modal, PilihPegawai, Field, Progress } from '../components.jsx';
import { FormTtd } from './Pegawai.jsx';
import { buatLaporan, namaBulan, bulanIni } from '../lib/laporan.js';
import { kompresFoto } from '../lib/img.js';
import { HARI, BULAN, parseISO, todayISO } from '../lib/terbilang.js';
import { downloadBlob, openBlob, fmtSize } from '../lib/files.js';

const SATUAN = ['Berkas', 'Dokumen', 'Laporan', 'Kegiatan', 'Jam'];
const OUTPUT = ['Berkas terverifikasi', 'Laporan tersusun', 'Data terinput', 'Kegiatan terlaksana', 'Dokumen tersusun'];
const STATUS = { menunggu: ['Menunggu', 'tag'], disetujui: ['Disetujui', 'tag ok'], dikembalikan: ['Dikembalikan', 'tag warn'] };
const hariPanjang = (iso) => { const d = parseISO(iso); return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`; };
const n1 = (v) => (Number(v) % 1 ? Number(v).toFixed(1) : String(Number(v) || 0));

function Status({ s }) { const [l, c] = STATUS[s] || [s, 'tag']; return <span className={c}>{l}</span>; }

async function bukaLampiran(l, notify) {
  try { openBlob(await getFileBytes(l.file_id), l.mime); } catch (e) { notify(e.message, 'err'); }
}

function Lampiran({ list }) {
  const { notify } = useApp();
  if (!list?.length) return null;
  return (
    <div className="chips">
      {list.map((l) => (
        <button key={l.file_id} className="chip" onClick={() => bukaLampiran(l, notify)} title={l.name}>
          {l.jenis === 'spt' ? '📄 SPT' : l.jenis === 'foto' ? '📷 Foto' : '📎 File'}
        </button>
      ))}
    </div>
  );
}

export default function Kinerja() {
  const { user } = useApp();
  const staff = user.role === 'admin' || user.role === 'operator';
  const tabs = [
    (user.nip || staff) && ['jurnal', 'Jurnal Harian'],
    (user.punya_bawahan || user.role === 'admin') && ['setuju', 'Persetujuan'],
    staff && ['rekap', 'Rekap Bulanan'],
    user.nip && ['profil', 'TTD Saya']
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs[0]?.[0]);
  const [lihatNip, setLihatNip] = useState('');

  if (!tabs.length) return <section><div className="card muted">Akun ini belum terhubung dengan NIP pegawai. Minta admin menghubungkannya.</div></section>;
  return (
    <section>
      <div className="head">
        <h2>E-Kinerja Harian</h2>
        <p className="muted">Catat progres harian sesuai RHK SKP, lampirkan SPT & foto, lalu buat link bukti dukung untuk e-Kinerja MyASN.</p>
      </div>
      <div className="tabs">
        {tabs.map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      {tab === 'jurnal' && <Jurnal initNip={lihatNip} />}
      {tab === 'setuju' && <Persetujuan />}
      {tab === 'rekap' && <Rekap onOpen={(nip) => { setLihatNip(nip); setTab('jurnal'); }} />}
      {tab === 'profil' && <Profil />}
    </section>
  );
}

/* ================= Jurnal ================= */
function Jurnal({ initNip }) {
  const { user, notify, pegawaiByNip } = useApp();
  const staff = user.role === 'admin' || user.role === 'operator';
  const [nip, setNip] = useState(initNip || user.nip || '');
  const [bulan, setBulan] = useState(bulanIni());
  const [list, setList] = useState(null);
  const [rhk, setRhk] = useState([]);
  const [form, setForm] = useState(null);
  const [cetak, setCetak] = useState(false);
  const [bukti, setBukti] = useState([]);
  const tahun = Number(bulan.slice(0, 4));
  const bolehTulis = staff || nip === user.nip;
  const peg = pegawaiByNip(nip);

  useEffect(() => { if (initNip) setNip(initNip); }, [initNip]);

  const load = useCallback(async () => {
    if (!nip) return;
    setList(null);
    try {
      const [j, r, b] = await Promise.all([
        call('jurnal.list', { nip, bulan }), call('rhk.list', { nip, tahun }), call('bukti.list', { nip })
      ]);
      setList(j); setRhk(r); setBukti(b);
    } catch (e) { notify(e.message, 'err'); setList([]); }
  }, [nip, bulan, tahun, notify]);
  useEffect(() => { load(); }, [load]);

  const hari = useMemo(() => {
    const g = {};
    (list || []).forEach((k) => (g[k.tanggal] = g[k.tanggal] || []).push(k));
    return Object.entries(g).sort((a, b) => b[0].localeCompare(a[0]));
  }, [list]);
  const sum = useMemo(() => {
    const l = list || [];
    return {
      n: l.length, jam: l.reduce((s, k) => s + (Number(k.jam) || 0), 0),
      ok: l.filter((k) => k.status === 'disetujui').length, wait: l.filter((k) => k.status === 'menunggu').length,
      back: l.filter((k) => k.status === 'dikembalikan').length
    };
  }, [list]);

  const hapus = async (k) => {
    if (!confirm('Hapus kegiatan ini?\n\nKegiatan dipindah ke Sampah. Admin masih bisa memulihkannya.')) return;
    try { await call('jurnal.delete', { id: k.id }); notify('Kegiatan dihapus'); load(); } catch (e) { notify(e.message, 'err'); }
  };
  const cabut = async (b) => {
    if (!confirm('Cabut link ini? Link yang sudah ditempel di MyASN tidak bisa dibuka lagi.')) return;
    try { await call('bukti.revoke', { token: b.token }); notify('Link dicabut'); load(); } catch (e) { notify(e.message, 'err'); }
  };
  const salin = async (t) => {
    try { await navigator.clipboard.writeText(buktiUrl(t)); notify('Link disalin'); } catch { prompt('Salin link ini:', buktiUrl(t)); }
  };

  return (
    <>
      <div className="toolbar">
        {staff && <div className="picker-w wide"><PilihPegawai value={nip} onChange={setNip} placeholder="Pilih pegawai…" /></div>}
        <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} style={{ width: 170 }} />
        <span className="grow" />
        {nip && <button onClick={() => setCetak(true)} disabled={!list}>🖨️ Laporan & link bukti</button>}
        {nip && bolehTulis && <button className="primary" onClick={() => setForm({ tanggal: bulan === bulanIni() ? todayISO() : `${bulan}-01` })}>+ Tambah kegiatan</button>}
      </div>
      {!nip && <div className="card muted center pad">Pilih pegawai untuk melihat jurnalnya.</div>}
      {nip && (
        <div className="split kinerja">
          <div>
            <div className="stats">
              <div><b>{sum.n}</b><span>kegiatan</span></div>
              <div><b>{n1(sum.jam)}</b><span>jam</span></div>
              <div><b>{sum.ok}</b><span>disetujui</span></div>
              <div><b>{sum.wait}</b><span>menunggu</span></div>
              <div className={sum.back ? 'warn' : ''}><b>{sum.back}</b><span>dikembalikan</span></div>
            </div>
            {list === null && <div className="card muted center pad">Memuat…</div>}
            {list?.length === 0 && <div className="card muted center pad">Belum ada kegiatan di {namaBulan(bulan)}.</div>}
            {hari.map(([tgl, items]) => (
              <div key={tgl} className="card day">
                <div className="day-h"><b>{hariPanjang(tgl)}</b><span className="muted small">{n1(items.reduce((s, k) => s + (+k.jam || 0), 0))} jam</span></div>
                {items.map((k) => (
                  <div key={k.id} className="entry">
                    <div className="entry-h">
                      <b>{k.kegiatan}</b>
                      <Status s={k.status} />
                    </div>
                    <div>{k.uraian}</div>
                    <div className="muted small">{[k.output, `${n1(k.volume)} ${k.satuan || ''}`.trim(), `${n1(k.jam)} jam`, k.keterangan].filter(Boolean).join(' · ')}</div>
                    {k.status === 'dikembalikan' && k.catatan && <div className="alert err small">Catatan atasan: {k.catatan}</div>}
                    <div className="entry-f">
                      <Lampiran list={k.lampiran} />
                      {bolehTulis && (
                        <span className="actions">
                          <button className="sm" title="Salin ke tanggal lain" onClick={() => setForm({ ...k, id: undefined, lampiran: [], tanggal: todayISO() })}>Duplikat</button>
                          {(k.status !== 'disetujui' || staff) && <button className="sm" onClick={() => setForm(k)}>Ubah</button>}
                          {(k.status !== 'disetujui' || staff) && <button className="sm danger" onClick={() => hapus(k)}>Hapus</button>}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <aside>
            <RhkPanel nip={nip} tahun={tahun} list={rhk} boleh={bolehTulis} onChange={load} />
            <div className="card">
              <h3>Link bukti dukung</h3>
              {!bukti.length && <p className="muted small">Belum ada. Buat dari tombol "Laporan & link bukti".</p>}
              {bukti.map((b) => (
                <div key={b.token} className="bukti">
                  <div><b className="small">{b.judul || namaBulan(b.bulan)}</b><div className="muted small">{namaBulan(b.bulan)}</div></div>
                  <span className="actions">
                    <button className="sm" onClick={() => salin(b.token)}>Salin</button>
                    {bolehTulis && <button className="sm danger" onClick={() => cabut(b)}>Cabut</button>}
                  </span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}
      {form && <FormJurnal nip={nip} init={form} rhk={rhk} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {cetak && <Cetak nip={nip} peg={peg} bulan={bulan} rhk={rhk} boleh={bolehTulis} onClose={() => setCetak(false)} onBukti={load} />}
    </>
  );
}

function RhkPanel({ nip, tahun, list, boleh, onChange }) {
  const { notify } = useApp();
  const [teks, setTeks] = useState('');
  const [buka, setBuka] = useState(false);
  const tambah = async () => {
    const items = teks.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!items.length) return;
    try { await call('rhk.save', { nip, tahun, items }); setTeks(''); setBuka(false); notify(`${items.length} RHK ditambahkan`); onChange(); } catch (e) { notify(e.message, 'err'); }
  };
  const hapus = async (r) => {
    if (!confirm('Hapus RHK ini? Kegiatan yang sudah tercatat tetap ada.')) return;
    try { await call('rhk.delete', { id: r.id }); onChange(); } catch (e) { notify(e.message, 'err'); }
  };
  return (
    <div className="card">
      <div className="row between"><h3>RHK SKP {tahun}</h3>{boleh && <button className="sm" onClick={() => setBuka(!buka)}>{buka ? 'Tutup' : '+ RHK'}</button>}</div>
      {buka && (
        <div className="form">
          <textarea rows="4" value={teks} onChange={(e) => setTeks(e.target.value)} placeholder="Satu RHK per baris (salin dari SKP di e-Kinerja)" />
          <button className="primary sm" onClick={tambah}>Simpan RHK</button>
        </div>
      )}
      {!list.length && !buka && <p className="muted small">Belum ada RHK. Tambahkan supaya kegiatan harian bisa dipilih dari daftar.</p>}
      <ol className="rhk">
        {list.map((r) => <li key={r.id}><span>{r.uraian}</span>{boleh && <button className="sm ghost danger" onClick={() => hapus(r)}>×</button>}</li>)}
      </ol>
    </div>
  );
}

function FormJurnal({ nip, init, rhk, onClose, onSaved }) {
  const { notify } = useApp();
  const manualAwal = !init.rhk_id && !!init.kegiatan;
  const [f, setF] = useState({
    id: init.id, tanggal: init.tanggal || todayISO(), rhk_id: init.rhk_id || '', kegiatan: init.kegiatan || '',
    uraian: init.uraian || '', output: init.output || '', volume: init.volume ?? 1, satuan: init.satuan || 'Kegiatan',
    jam: init.jam ?? 1, keterangan: init.keterangan || ''
  });
  const [manual, setManual] = useState(manualAwal || !rhk.length);
  const [lama, setLama] = useState(init.lampiran || []);
  const [hapus, setHapus] = useState([]);
  const [baru, setBaru] = useState([]); // {file, jenis}
  const [prog, setProg] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const pilihRhk = (v) => {
    if (v === '__manual') { setManual(true); setF({ ...f, rhk_id: '' }); return; }
    const r = rhk.find((x) => String(x.id) === v);
    setF({ ...f, rhk_id: v, kegiatan: r?.uraian || '' });
  };
  const tambahFile = (files, jenis) => {
    const l = [...files].filter((x) => /^(image\/(jpeg|png)|application\/pdf)$/.test(x.type));
    if (l.length < files.length) notify('Hanya PDF, JPG, atau PNG', 'err');
    setBaru((b) => [...b, ...l.map((file) => ({ file, jenis }))]);
  };

  const simpan = async (e) => {
    e.preventDefault();
    if (!f.kegiatan.trim()) return notify('Isi Kegiatan Tugas Jabatan', 'err');
    if (!f.uraian.trim()) return notify('Isi Uraian Kegiatan', 'err');
    try {
      const lampiran = [];
      for (let i = 0; i < baru.length; i++) {
        const { file, jenis } = baru[i];
        setProg({ v: i + 1, m: baru.length + 1, l: `Mengunggah ${file.name}…` });
        let data = file, mime = file.type, name = file.name;
        if (jenis === 'foto' && /^image\//.test(file.type)) {
          data = await kompresFoto(file); mime = data.type || 'image/jpeg';
          name = name.replace(/\.\w+$/, '') + '.jpg';
        }
        if (data.size > MAX_UPLOAD) throw new Error(`${file.name} lebih dari 10 MB`);
        lampiran.push({ file_id: await uploadFile(data, { name, mime, kind: 'lampiran', owner_nip: nip }), jenis });
      }
      setProg({ v: baru.length + 1, m: baru.length + 1, l: 'Menyimpan…' });
      await call('jurnal.save', { jurnal: { ...f, nip }, lampiran, hapus });
      notify(f.id ? 'Kegiatan diperbarui, menunggu persetujuan atasan' : 'Kegiatan tersimpan, menunggu persetujuan atasan');
      onSaved();
    } catch (x) { notify(x.message, 'err'); setProg(null); }
  };

  return (
    <Modal title={f.id ? 'Ubah kegiatan' : 'Tambah progres harian'} onClose={onClose}>
      <form className="form" onSubmit={simpan}>
        <Field label="Tanggal"><input type="date" value={f.tanggal} onChange={set('tanggal')} required /></Field>
        <Field label="Kegiatan Tugas Jabatan" hint={!rhk.length ? 'Belum ada RHK SKP — tambahkan di panel RHK agar bisa dipilih.' : ''}>
          {rhk.length > 0 && (
            <select value={manual ? '__manual' : String(f.rhk_id)} onChange={(e) => pilihRhk(e.target.value)}>
              <option value="">— Pilih dari RHK SKP —</option>
              {rhk.map((r) => <option key={r.id} value={r.id}>{r.uraian}</option>)}
              <option value="__manual">✏️ Tulis manual…</option>
            </select>
          )}
          {manual && <input value={f.kegiatan} onChange={set('kegiatan')} placeholder="Tulis kegiatan sesuai tugas jabatan" />}
        </Field>
        <Field label="Uraian Kegiatan" hint="Singkat, jelas, terukur. Contoh: Melakukan verifikasi berkas permohonan layanan administrasi kepegawaian.">
          <textarea rows="3" value={f.uraian} onChange={set('uraian')} required />
        </Field>
        <Field label="Output / Hasil">
          <input list="dl-output" value={f.output} onChange={set('output')} placeholder="Berkas terverifikasi" />
          <datalist id="dl-output">{OUTPUT.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
        <div className="grid3">
          <Field label="Volume"><input type="number" min="0" step="any" value={f.volume} onChange={set('volume')} /></Field>
          <Field label="Satuan">
            <input list="dl-satuan" value={f.satuan} onChange={set('satuan')} />
            <datalist id="dl-satuan">{SATUAN.map((o) => <option key={o} value={o} />)}</datalist>
          </Field>
          <Field label="Waktu (jam)"><input type="number" min="0" max="24" step="0.5" value={f.jam} onChange={set('jam')} /></Field>
        </div>
        <Field label="Keterangan (opsional)"><input value={f.keterangan} onChange={set('keterangan')} /></Field>
        <div className="field">
          <span>Lampiran</span>
          <div className="chips">
            {lama.filter((l) => !hapus.includes(l.file_id)).map((l) => (
              <span key={l.file_id} className="chip">{l.jenis === 'spt' ? '📄 SPT' : '📷 Foto'} <button type="button" className="x" onClick={() => setHapus([...hapus, l.file_id])}>×</button></span>
            ))}
            {baru.map((b, i) => (
              <span key={i} className="chip new">{b.jenis === 'spt' ? '📄' : '📷'} {b.file.name.slice(0, 18)} <small>{fmtSize(b.file.size)}</small>
                <button type="button" className="x" onClick={() => setBaru(baru.filter((_, j) => j !== i))}>×</button></span>
            ))}
          </div>
          <div className="row">
            <label className="btn sm">+ SPT (PDF/gambar)<input type="file" hidden multiple accept="application/pdf,image/jpeg,image/png" onChange={(e) => { tambahFile(e.target.files, 'spt'); e.target.value = ''; }} /></label>
            <label className="btn sm">+ Foto dokumentasi<input type="file" hidden multiple accept="image/jpeg,image/png" onChange={(e) => { tambahFile(e.target.files, 'foto'); e.target.value = ''; }} /></label>
          </div>
          <small className="muted">Foto otomatis diperkecil. Maks 10 MB per file.</small>
        </div>
        {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}
        <div className="row end"><button type="button" onClick={onClose}>Batal</button><button className="primary" disabled={!!prog}>Simpan</button></div>
      </form>
    </Modal>
  );
}

function Cetak({ nip, peg, bulan, rhk, boleh, onClose, onBukti }) {
  const { notify } = useApp();
  const [o, setO] = useState({ rhk_id: '', hanyaDisetujui: true, lampiran: true, ttd: true });
  const [pdf, setPdf] = useState(null);
  const [url, setUrl] = useState('');
  const [prog, setProg] = useState(null);
  const [link, setLink] = useState('');
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const set = (k, v) => { setO({ ...o, [k]: v }); setPdf(null); setLink(''); };

  const judul = () => {
    const r = rhk.find((x) => String(x.id) === String(o.rhk_id));
    return r ? r.uraian.slice(0, 120) : `Laporan kinerja harian ${namaBulan(bulan)}`;
  };
  const namaFile = () => `Laporan_Kinerja_${nip}_${bulan}${o.rhk_id ? '_RHK' + o.rhk_id : ''}.pdf`;

  const buat = async () => {
    try {
      setProg({ v: 0, m: 1, l: 'Mengambil data…' });
      const d = await call('laporan.data', { nip, bulan, rhk_id: o.rhk_id || undefined, hanyaDisetujui: o.hanyaDisetujui, ttd: o.ttd });
      if (!d.kegiatan.length) notify(o.hanyaDisetujui ? 'Belum ada kegiatan yang disetujui pada periode ini' : 'Belum ada kegiatan pada periode ini', 'err');
      if (o.ttd && d.kegiatan.length && !d.ttdAtasan) notify('TTD atasan tidak ditempel: masih ada kegiatan yang belum disetujui, atau atasan belum unggah TTD', 'err');
      const bytes = await buatLaporan(d, {
        bulan, lampiran: o.lampiran, getBytes: getFileBytes,
        onProgress: (v, m) => setProg({ v, m, l: `Menyusun lampiran ${v} / ${m}…` })
      });
      setPdf(bytes);
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
      return bytes;
    } catch (e) { notify(e.message, 'err'); return null; } finally { setProg(null); }
  };

  const buatLink = async () => {
    const bytes = pdf || (await buat());
    if (!bytes) return;
    try {
      setProg({ v: 1, m: 2, l: 'Mengunggah laporan…' });
      const file_id = await uploadFile(bytes, { name: namaFile(), mime: 'application/pdf', kind: 'bukti', owner_nip: nip });
      setProg({ v: 2, m: 2, l: 'Membuat link…' });
      const { token } = await call('bukti.create', { nip, bulan, rhk_id: o.rhk_id || undefined, judul: judul(), file_id });
      setLink(buktiUrl(token));
      onBukti();
    } catch (e) { notify(e.message, 'err'); } finally { setProg(null); }
  };
  const salin = async () => { try { await navigator.clipboard.writeText(link); notify('Link disalin'); } catch { prompt('Salin link ini:', link); } };

  return (
    <Modal title={`Laporan ${namaBulan(bulan)} — ${peg?.nama || nip}`} onClose={onClose} wide>
      <div className="split cetak">
        <div className="form">
          <Field label="Rencana Hasil Kerja (RHK)" hint="Di e-Kinerja, bukti dukung diisi per RHK — buat link per RHK bila perlu.">
            <select value={o.rhk_id} onChange={(e) => set('rhk_id', e.target.value)}>
              <option value="">Semua kegiatan</option>
              {rhk.map((r) => <option key={r.id} value={r.id}>{r.uraian}</option>)}
            </select>
          </Field>
          <label className="check"><input type="checkbox" checked={o.hanyaDisetujui} onChange={(e) => set('hanyaDisetujui', e.target.checked)} /> Hanya kegiatan yang sudah disetujui</label>
          <label className="check"><input type="checkbox" checked={o.lampiran} onChange={(e) => set('lampiran', e.target.checked)} /> Sertakan lampiran SPT & foto</label>
          <label className="check"><input type="checkbox" checked={o.ttd} onChange={(e) => set('ttd', e.target.checked)} /> Tempel TTD digital</label>
          {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}
          <button className="primary" disabled={!!prog} onClick={buat}>Buat laporan</button>
          {pdf && (
            <div className="row">
              <button onClick={() => downloadBlob(pdf, namaFile())}>Unduh PDF</button>
              <button onClick={() => openBlob(pdf)}>Buka / Cetak</button>
            </div>
          )}
          {boleh && (
            <>
              <hr />
              <b>Link bukti dukung MyASN</b>
              <p className="muted small">Laporan diunggah lalu dibuatkan link yang bisa dibuka atasan/penilai tanpa login. Tempel link ini di kolom <i>Bukti Dukung</i> RHK pada e-Kinerja BKN.</p>
              <button disabled={!!prog} onClick={buatLink}>🔗 Buat link bukti dukung</button>
              {link && (
                <div className="linkbox">
                  <input readOnly value={link} onFocus={(e) => e.target.select()} />
                  <button className="primary sm" onClick={salin}>Salin</button>
                </div>
              )}
            </>
          )}
        </div>
        <div className="preview card">{url && pdf ? <iframe title="Pratinjau laporan" src={url} /> : <div className="muted center pad">Pratinjau laporan</div>}</div>
      </div>
    </Modal>
  );
}

/* ================= Persetujuan ================= */
function Persetujuan() {
  const { user, notify } = useApp();
  const [bulan, setBulan] = useState(bulanIni());
  const [status, setStatus] = useState('menunggu');
  const [semua, setSemua] = useState(!user.nip && user.role === 'admin');
  const [list, setList] = useState(null);
  const [pilih, setPilih] = useState([]);
  const [catatan, setCatatan] = useState(null);

  const load = useCallback(async () => {
    setList(null); setPilih([]);
    try { setList(await call('jurnal.pending', { bulan, status, semua })); } catch (e) { notify(e.message, 'err'); setList([]); }
  }, [bulan, status, semua, notify]);
  useEffect(() => { load(); }, [load]);

  const proses = async (st, cat = '') => {
    try {
      let n = 0;
      for (let i = 0; i < pilih.length; i += 90) n += (await call('jurnal.approve', { ids: pilih.slice(i, i + 90), status: st, catatan: cat })).jumlah;
      notify(`${n} kegiatan ${st}`); setCatatan(null); load();
    } catch (e) { notify(e.message, 'err'); }
  };
  const grup = useMemo(() => {
    const g = {};
    (list || []).forEach((k) => (g[k.nama] = g[k.nama] || []).push(k));
    return Object.entries(g);
  }, [list]);
  const toggle = (id) => setPilih((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <>
      <div className="toolbar">
        <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} style={{ width: 170 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 170 }}>
          <option value="menunggu">Menunggu</option><option value="dikembalikan">Dikembalikan</option><option value="disetujui">Disetujui</option>
        </select>
        {user.role === 'admin' && <label className="check"><input type="checkbox" checked={semua} onChange={(e) => setSemua(e.target.checked)} /> Semua pegawai</label>}
        <span className="grow" />
        {list?.length > 0 && <label className="check"><input type="checkbox" checked={pilih.length === list.length} onChange={(e) => setPilih(e.target.checked ? list.map((k) => k.id) : [])} /> Pilih semua</label>}
        <button disabled={!pilih.length} onClick={() => setCatatan('')}>Kembalikan ({pilih.length})</button>
        <button className="primary" disabled={!pilih.length} onClick={() => proses('disetujui')}>Setujui ({pilih.length})</button>
      </div>
      {list === null && <div className="card muted center pad">Memuat…</div>}
      {list?.length === 0 && <div className="card muted center pad">Tidak ada kegiatan berstatus "{status}" dari bawahan Anda di {namaBulan(bulan)}.</div>}
      {grup.map(([nama, items]) => (
        <div key={nama} className="card">
          <h3>{nama} <span className="muted small">· {items.length} kegiatan</span></h3>
          {items.map((k) => (
            <label key={k.id} className="entry selectable">
              <input type="checkbox" checked={pilih.includes(k.id)} onChange={() => toggle(k.id)} />
              <div className="grow">
                <div className="entry-h"><b>{hariPanjang(k.tanggal)} — {k.kegiatan}</b><Status s={k.status} /></div>
                <div>{k.uraian}</div>
                <div className="muted small">{[k.output, `${n1(k.volume)} ${k.satuan || ''}`.trim(), `${n1(k.jam)} jam`, k.keterangan].filter(Boolean).join(' · ')}</div>
                {k.catatan && <div className="muted small">Catatan: {k.catatan}</div>}
                <Lampiran list={k.lampiran} />
              </div>
            </label>
          ))}
        </div>
      ))}
      {catatan !== null && (
        <Modal title={`Kembalikan ${pilih.length} kegiatan`} onClose={() => setCatatan(null)}>
          <Field label="Catatan untuk pegawai (wajib)"><textarea rows="3" value={catatan} onChange={(e) => setCatatan(e.target.value)} autoFocus /></Field>
          <div className="row end"><button onClick={() => setCatatan(null)}>Batal</button><button className="primary" disabled={!catatan.trim()} onClick={() => proses('dikembalikan', catatan)}>Kembalikan</button></div>
        </Modal>
      )}
    </>
  );
}

/* ================= Rekap ================= */
function Rekap({ onOpen }) {
  const { notify } = useApp();
  const [bulan, setBulan] = useState(bulanIni());
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    setList(null);
    call('jurnal.rekap', { bulan }).then(setList).catch((e) => { notify(e.message, 'err'); setList([]); });
  }, [bulan, notify]);
  const rows = (list || []).filter((r) => !q || (r.nama + r.nip).toLowerCase().includes(q.toLowerCase()));

  const excel = async () => {
    const head = ['NIP', 'Nama', 'Jabatan', 'Hari terisi', 'Kegiatan', 'Jam', 'Disetujui', 'Menunggu', 'Dikembalikan'].map((v) => ({ value: v, fontWeight: 'bold' }));
    const data = rows.map((r) => [
      { value: r.nip, type: String }, { value: r.nama }, { value: r.jabatan || '' }, { value: r.hari, type: Number },
      { value: r.kegiatan, type: Number }, { value: Number(r.jam) || 0, type: Number }, { value: r.disetujui || 0, type: Number },
      { value: r.menunggu || 0, type: Number }, { value: r.dikembalikan || 0, type: Number }
    ]);
    const blob = await writeExcelFile([head, ...data], { columns: [{ width: 22 }, { width: 32 }, { width: 32 }, ...Array(6).fill({ width: 12 })] }).toBlob();
    downloadBlob(blob, `Rekap_E-Kinerja_${bulan}.xlsx`, blob.type);
  };

  return (
    <>
      <div className="toolbar">
        <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} style={{ width: 170 }} />
        <input className="grow" placeholder="Cari nama / NIP…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={excel} disabled={!rows.length}>Unduh Excel</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Pegawai</th><th>Hari terisi</th><th>Kegiatan</th><th>Jam</th><th>Disetujui</th><th>Menunggu</th><th>Dikembalikan</th><th></th></tr></thead>
          <tbody>
            {list === null && <tr><td colSpan="8" className="center muted pad">Memuat…</td></tr>}
            {rows.map((r) => (
              <tr key={r.nip} className={!r.kegiatan ? 'dim' : ''}>
                <td><b>{r.nama}</b><div className="muted mono">{r.nip}</div></td>
                <td>{r.hari}</td><td>{r.kegiatan}</td><td>{n1(r.jam)}</td>
                <td>{r.disetujui || 0}</td><td>{r.menunggu ? <span className="tag">{r.menunggu}</span> : 0}</td>
                <td>{r.dikembalikan ? <span className="tag warn">{r.dikembalikan}</span> : 0}</td>
                <td className="actions"><button className="sm" onClick={() => onOpen(r.nip)}>Lihat</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ================= Profil / TTD Saya ================= */
function Profil() {
  const { user, pegawaiByNip, reloadPegawai } = useApp();
  const p = pegawaiByNip(user.nip);
  const atasan = p ? pegawaiByNip(p.nip_atasan) : null;
  const [ttd, setTtd] = useState(false);
  if (!p) return <div className="card muted">Data pegawai NIP {user.nip} belum ada.</div>;
  return (
    <div className="card narrow form">
      <div><div className="muted small">Nama</div><b>{p.nama}</b></div>
      <div><div className="muted small">NIP</div><span className="mono">{p.nip}</span></div>
      <div><div className="muted small">Jabatan</div>{p.jabatan || '-'}</div>
      <div><div className="muted small">Atasan langsung (penyetuju)</div>{atasan?.nama || <span className="tag warn">Belum diatur — hubungi admin</span>}</div>
      <div><div className="muted small">Tanda tangan</div>{p.ada_ttd ? <span className="tag ok">Sudah diunggah</span> : <span className="tag warn">Belum ada</span>}</div>
      <button className="primary" onClick={() => setTtd(true)}>{p.ada_ttd ? 'Ganti' : 'Unggah'} tanda tangan</button>
      {ttd && <FormTtd p={p} onClose={() => setTtd(false)} onSaved={() => { setTtd(false); reloadPegawai(); }} />}
    </div>
  );
}
