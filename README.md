# SISATPOLPP — Administrasi Dokumen & E-Kinerja Satpol PP Kab. Bangkalan

| Bagian | Layanan | Folder |
|---|---|---|
| Tampilan web | **Vercel** (bisa disematkan di Google Sites) | `web/` |
| API + data teks | **Cloudflare Worker + D1** | `worker/` |
| File PDF / foto / TTD | **Cloudinary** (tipe *private*, hanya bisa dibuka lewat Worker) | — |

## Fitur
| Menu | Untuk | Fungsi |
|---|---|---|
| E-Kinerja Harian | semua | Jurnal harian per RHK SKP + lampiran SPT & foto, persetujuan atasan, rekap bulanan, cetak laporan PDF, **link bukti dukung** untuk e-Kinerja MyASN |
| Berkas Bulanan & QR | semua | Unggah PDF rekap presensi SIMPEG + dokumen evaluasi kinerja; % jam kerja terbaca otomatis; TTD pegawai (bisa digambar di layar) tertempel otomatis; **tiket QR + kode 6 karakter**; atasan setujui → TTD atasan tertempel; cari tiket per nama/NIP/kode; rekap bulanan + Excel + ZIP |
| Arsip Dokumen / Dokumen Saya | admin, operator / pegawai | Unggah, cari, lihat, unduh, tempel TTD. Pegawai hanya melihat dokumen atas namanya |
| Pecah PDF BKD | admin, operator | PDF gabungan → 1 file per pegawai (NIP terbaca otomatis) |
| Pembuatan Surat | admin, operator | Surat Pernyataan tidak e-presensi, **Surat Tugas / Surat Perintah Tugas** (A4/F4, lampiran daftar nama otomatis), **SPD**, **Berkas Cuti** (surat pengantar, konsep surat izin cuti, formulir cuti BKN), pengaturan kop & penanda tangan |
| Tempel TTD | admin, operator | TTD otomatis di atas nama pada PDF (SPP/SPM SIPD, evaluasi kinerja, dll.) |
| Data Pegawai | admin, operator | Impor Excel, atasan langsung, TTD |
| Pengguna & Akun | admin | Akun admin/operator/pegawai, **buat akun semua pegawai** (username = NIP), log |
| Sampah | admin | Data yang dihapus (dokumen, kegiatan e-Kinerja, pegawai) — **pulihkan** atau **hapus permanen** |
| Penyimpanan | admin | Meteran jatah Cloudinary & D1, **arsip ZIP + bersihkan lampiran per bulan** |

Role: **admin** (semua + hapus + pengguna), **operator** (kelola data), **pegawai** (isi jurnal sendiri; jika punya bawahan, otomatis bisa menyetujui).

---

## 1. Cloudinary
1. Daftar di cloudinary.com (gratis, tanpa kartu).
2. **Settings → Security → centang "Allow delivery of PDF and ZIP files" → Save.** (Tanpa ini PDF tidak bisa dibuka.)
3. Catat **Cloud name**, **API Key**, **API Secret** (Settings → API Keys).

## 2. Cloudflare Worker + D1 (lewat dashboard, tanpa terminal)
1. dash.cloudflare.com → **Storage & Databases → D1 → Create** → nama `simsatpolpp` → salin **Database ID**.
2. Di GitHub, edit `worker/wrangler.toml`: isi `database_id`, `CLOUDINARY_CLOUD_NAME`, `ALLOWED_ORIGINS` (domain Vercel; isi belakangan juga boleh) → Commit.
3. **Workers & Pages → Create → Import a repository** → pilih repo ini.
   - Project name: **`sisatpolpp-api`** (harus sama dengan `name` di wrangler.toml)
   - Root directory: **`worker`** · Deploy command: `npx wrangler deploy`
4. Setelah deploy pertama: Worker → **Settings → Variables and Secrets → Add** (tipe **Secret**):
   `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `TOKEN_SECRET` (teks acak ≥ 32 karakter), `SETUP_KEY` (kode bebas).
5. Catat URL Worker: `https://sisatpolpp-api.<akun>.workers.dev`.

Tabel database **dibuat otomatis** saat "Pemasangan pertama" — tidak perlu menjalankan schema.sql.
Setiap commit ke GitHub otomatis men-deploy ulang Worker (dan Vercel).

Alternatif lewat terminal: `cd worker && npm install && npx wrangler login && npx wrangler d1 create simsatpolpp`, isi wrangler.toml, `npx wrangler secret put …` (4 secret di atas), `npm run deploy`.

## 3. Vercel
Import repo → **Root Directory: `web`** → Environment Variable `VITE_API_URL` = URL Worker → Deploy.
Lalu isi domain Vercel ke `ALLOWED_ORIGINS` di `worker/wrangler.toml` (edit di GitHub) → Commit → Worker otomatis deploy ulang.

## 4. Pemakaian pertama
1. Buka app → **"Pemasangan pertama? Buat admin"** → isi SETUP_KEY + password admin.
2. **Data Pegawai → Unduh template** → isi (kolom NIP & nip_atasan format **Teks**) → Impor. **Atasan langsung wajib diisi** — ini yang menentukan siapa menyetujui jurnal siapa.
3. Unggah TTD tiap pegawai (atau pegawai unggah sendiri di E-Kinerja → *TTD Saya*).
4. **Pengguna & Akun → Buat akun semua pegawai** → file Excel berisi username (NIP) & password terunduh. Simpan dan bagikan ke masing-masing pegawai; password tidak bisa dilihat lagi (bisa di-reset admin).

## 5. Alur E-Kinerja
1. Pegawai mengisi **RHK SKP** tahun berjalan (salin dari e-Kinerja BKN, satu per baris).
2. Setiap hari: **+ Tambah kegiatan** → pilih RHK, uraian, output, volume, satuan, jam, lampiran SPT/foto → status *Menunggu*.
3. Atasan: tab **Persetujuan** → Setujui / Kembalikan (wajib catatan).
4. Pegawai: **Laporan & link bukti** → pilih RHK (atau semua) → **Buat laporan** (PDF + TTD + lampiran) → **Buat link bukti dukung** → tempel di kolom *Bukti Dukung* RHK pada e-Kinerja BKN (MyASN).
   - TTD atasan hanya tertempel bila **semua** kegiatan di laporan sudah disetujui.
   - Link bisa dibuka siapa saja yang memegangnya (agar penilai bisa membuka tanpa login). Link bisa **dicabut** kapan saja.
5. Admin/operator: tab **Rekap Bulanan** → unduh Excel.

> Tidak ada sinkron otomatis ke MyASN — BKN tidak membuka API untuk aplikasi luar. Integrasinya lewat link bukti dukung.

## 6. Supaya tetap gratis
- Menu **Penyimpanan** menampilkan kredit Cloudinary terpakai (dari 25/bulan) dan ukuran D1 (dari 500 MB).
- Rutin (mis. tiap 3 bulan), untuk bulan yang laporannya sudah dinilai: **Periksa → 1. Unduh ZIP arsip → 2. Hapus lampiran dari Cloudinary.**
  ZIP berisi Excel jurnal bulan itu + semua SPT & foto per pegawai. Simpan ZIP di flashdisk/Drive kantor.
  Teks jurnal, laporan bukti dukung, dan link MyASN **tidak ikut terhapus**.
- Foto dokumentasi otomatis diperkecil (±150 KB per foto).
- Jika kredit tetap mendekati penuh: buat akun Cloudinary baru, aktifkan PDF delivery, lalu ganti `CLOUDINARY_CLOUD_NAME` (wrangler.toml), `CLOUDINARY_API_KEY` & `CLOUDINARY_API_SECRET` (secret) dan `npm run deploy`. **Perhatian:** setelah ganti akun, file yang tersimpan di akun lama (TTD, arsip dokumen, lampiran, dan PDF di balik link bukti dukung) **tidak bisa dibuka lagi dari aplikasi**. Jadi arsipkan semua dulu, unggah ulang TTD, dan sebaiknya ganti akun di awal tahun setelah penilaian kinerja selesai.

## 7. Sematkan di Google Sites
Edit situs → **Sisipkan → Sematkan → Menurut URL** → URL Vercel → **Seluruh halaman** → perbesar kotak → Publikasikan. Jika unduhan diblokir di dalam Sites, klik **⤢ Layar penuh**.

## Catatan
- Maks **10 MB per file** (mengikuti batas umum paket gratis Cloudinary). Foto dokumentasi diperkecil otomatis.
- Semua file Cloudinary bertipe *private*: tidak bisa dibuka langsung, hanya lewat Worker setelah cek hak akses (pegawai hanya file miliknya / bawahannya).
- TTD gambar ≠ TTE BSrE. SPP/SPM tetap dibuat di SIPD; app ini menempel TTD & mengarsipkan.
- Login dikunci 15 menit setelah 5 kali salah; sesi berlaku 12 jam. Semua aksi penting tercatat di Log.
- Uji lokal: `cd worker && cp .dev.vars.example .dev.vars && npm run db:init:local && npm run dev`, lalu `cd web && npm run dev` dengan `VITE_API_URL=http://localhost:8787`.
