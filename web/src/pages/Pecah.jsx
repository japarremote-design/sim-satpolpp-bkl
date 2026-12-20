import { useRef, useState } from 'react';
import JSZip from 'jszip';
import { useApp } from '../ctx.js';
import { call, simpanDokumen } from '../api.js';
import { openPdf } from '../lib/pdfjs.js';
import { analyzePdf, loadSource, extractGroup, fileNameFor } from '../lib/split.js';
import { readBytes, downloadBlob, openBlob, fmtSize } from '../lib/files.js';
import { Progress, Field } from '../components.jsx';
import { todayISO } from '../lib/terbilang.js';

export default function Pecah() {
  const { pegawai, notify, reloadPegawai } = useApp();
  const [file, setFile] = useState(null);
  const [groups, setGroups] = useState([]);
  const [prog, setProg] = useState(null);
  const [meta, setMeta] = useState({ jenis: 'Surat BKD', judul: '', tanggal: todayISO(), keterangan: '' });
  const src = useRef(null);

  const muat = async (f) => {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return notify('Pilih file PDF', 'err');
    setGroups([]); setFile(f); src.current = null;
    try {
      const bytes = await readBytes(f);
      setProg({ v: 0, m: 1, l: 'Membaca PDF…' });
      const pdf = await openPdf(bytes);
      const map = Object.fromEntries(pegawai.map((p) => [p.nip, p]));
      const g = await analyzePdf(pdf, map, (i, n) => setProg({ v: i, m: n, l: `Membaca halaman ${i} / ${n}` }));
      pdf.destroy();
      src.current = { bytes, doc: await loadSource(bytes) };
      setGroups(g);
      setMeta((m) => ({ ...m, judul: g[0]?.judul ? toTitle(g[0].judul) : m.judul }));
      const tanpa = g.filter((x) => !x.nip).length;
      notify(`${g.length} dokumen ditemukan${tanpa ? `, ${tanpa} tanpa NIP (cek manual)` : ''}`);
    } catch (e) { notify('Gagal membaca PDF: ' + e.message, 'err'); } finally { setProg(null); }
  };

  const upd = (i, k, v) => setGroups(groups.map((g, j) => (j === i ? { ...g, [k]: v } : g)));
  const pilih = groups.filter((g) => g.pilih);
  const buat = (g) => extractGroup(src.current.doc, g.pages);

  const baru = groups.filter((g) => g.pilih && g.nip.length >= 8 && g.nama && !pegawai.some((p) => p.nip === g.nip));
  const keMaster = async () => {
    if (!confirm(`Tambahkan ${baru.length} pegawai baru (NIP, nama, jabatan) ke Data Pegawai?`)) return;
    try {
      const r = await call('pegawai.import', { rows: baru.map((g) => ({ nip: g.nip, nama: g.nama, jabatan: g.jabatan })) });
      notify(`${r.baru} pegawai ditambahkan. Lengkapi atasan & TTD di menu Data Pegawai.`);
      setGroups(groups.map((g) => (baru.includes(g) ? { ...g, dikenal: true } : g)));
      reloadPegawai();
    } catch (e) { notify(e.message, 'err'); }
  };

  const zip = async () => {
    const z = new JSZip();
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (!g.pilih) continue;
      setProg({ v: i + 1, m: groups.length, l: 'Menyusun ZIP…' });
      z.file(fileNameFor(g, i), await buat(g));
    }
    const blob = await z.generateAsync({ type: 'blob' });
    setProg(null);
    downloadBlob(blob, file.name.replace(/\.pdf$/i, '') + '_per_pegawai.zip', 'application/zip');
  };

  const simpan = async () => {
    if (!meta.judul.trim()) return notify('Isi judul dokumen dulu', 'err');
    let ok = 0;
    const gagal = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (!g.pilih || g.tersimpan) continue;
      setProg({ v: ok + gagal.length + 1, m: pilih.length, l: `Menyimpan ${g.nama || g.nip}…` });
      try {
        const bytes = await buat(g);
        await simpanDokumen(bytes, fileNameFor(g, i), 'application/pdf', { ...meta, nip: g.nip, nama: g.nama });
        g.tersimpan = true; ok++;
      } catch (e) { gagal.push(`${g.nama || g.nip}: ${e.message}`); }
    }
    setGroups([...groups]); setProg(null);
    notify(gagal.length ? `${ok} tersimpan, ${gagal.length} gagal (klik Simpan lagi untuk mengulang)` : `${ok} dokumen tersimpan ke Arsip`, gagal.length ? 'err' : 'ok');
  };

  return (
    <section>
      <div className="head">
        <h2>Pecah PDF BKD per Pegawai</h2>
        <p className="muted">Unggah PDF gabungan (mis. dari BKD). Sistem membaca NIP di tiap halaman, lalu memecahnya jadi satu file per pegawai.</p>
      </div>

      <label className="drop-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); muat(e.dataTransfer.files[0]); }}>
        <input type="file" hidden accept="application/pdf" onChange={(e) => { muat(e.target.files[0]); e.target.value = ''; }} />
        {file ? <><b>{file.name}</b><span className="muted">{fmtSize(file.size)} · klik untuk ganti file</span></> : <><b>Pilih / tarik file PDF ke sini</b><span className="muted">PDF berisi teks (bukan hasil scan foto)</span></>}
      </label>
      {prog && <Progress value={prog.v} max={prog.m} label={prog.l} />}

      {groups.length > 0 && (
        <>
          <div className="card grid4">
            <Field label="Jenis dokumen"><input value={meta.jenis} onChange={(e) => setMeta({ ...meta, jenis: e.target.value })} /></Field>
            <Field label="Judul"><input value={meta.judul} onChange={(e) => setMeta({ ...meta, judul: e.target.value })} /></Field>
            <Field label="Tanggal dokumen"><input type="date" value={meta.tanggal} onChange={(e) => setMeta({ ...meta, tanggal: e.target.value })} /></Field>
            <Field label="Keterangan"><input value={meta.keterangan} onChange={(e) => setMeta({ ...meta, keterangan: e.target.value })} /></Field>
          </div>
          <div className="toolbar">
            <label className="check"><input type="checkbox" checked={pilih.length === groups.length} onChange={(e) => setGroups(groups.map((g) => ({ ...g, pilih: e.target.checked })))} /> Pilih semua ({pilih.length}/{groups.length})</label>
            <button className="sm" onClick={() => setGroups(groups.map((g) => ({ ...g, pilih: g.dikenal })))}>Pilih yang ada di Data Pegawai saja</button>
            <span className="grow" />
            {baru.length > 0 && <button disabled={!!prog} onClick={keMaster}>+ {baru.length} terpilih ke Data Pegawai</button>}
            <button disabled={!pilih.length || !!prog} onClick={zip}>Unduh ZIP</button>
            <button className="primary" disabled={!pilih.length || !!prog} onClick={simpan}>Simpan ke Arsip</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th></th><th>Hal.</th><th>NIP</th><th>Nama</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {groups.map((g, i) => (
                  <tr key={i} className={!g.nip ? 'warnrow' : ''}>
                    <td><input type="checkbox" checked={g.pilih} onChange={(e) => upd(i, 'pilih', e.target.checked)} /></td>
                    <td className="small">{g.pages.map((p) => p + 1).join(', ')}</td>
                    <td><input className="mono sm-input" value={g.nip} onChange={(e) => upd(i, 'nip', e.target.value.replace(/\D/g, ''))} /></td>
                    <td><input className="sm-input wide" value={g.nama} onChange={(e) => upd(i, 'nama', e.target.value)} /></td>
                    <td>
                      {g.tersimpan ? <span className="tag ok">Tersimpan</span> : g.dikenal ? <span className="tag ok">Ada di master</span> : g.nip ? <span className="tag">Belum di master</span> : <span className="tag warn">NIP tak terbaca</span>}
                    </td>
                    <td className="actions">
                      <button className="sm" onClick={async () => openBlob(await buat(g))}>Lihat</button>
                      <button className="sm" onClick={async () => downloadBlob(await buat(g), fileNameFor(g, i))}>Unduh</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

const toTitle = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
