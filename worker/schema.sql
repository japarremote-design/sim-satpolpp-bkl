-- SISATPOLPP — skema D1
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operator','pegawai')),
  nip TEXT,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_nip ON users(nip);

CREATE TABLE IF NOT EXISTS pegawai (
  nip TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  pangkat TEXT DEFAULT '',
  golongan TEXT DEFAULT '',
  jabatan TEXT DEFAULT '',
  unit_kerja TEXT DEFAULT '',
  nip_atasan TEXT DEFAULT '',
  ttd_file_id INTEGER,
  updated_at TEXT,
  updated_by TEXT,
  deleted_at TEXT,
  deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_pegawai_atasan ON pegawai(nip_atasan);

-- semua file di Cloudinary (type=private)
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  format TEXT DEFAULT '',
  mime TEXT NOT NULL,
  bytes INTEGER DEFAULT 0,
  name TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('ttd','dokumen','lampiran','bukti')),
  owner_nip TEXT DEFAULT '',
  created_at TEXT,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_nip);

CREATE TABLE IF NOT EXISTS dokumen (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL,
  jenis TEXT,
  judul TEXT,
  nip TEXT DEFAULT '',
  nama TEXT DEFAULT '',
  tanggal TEXT,
  keterangan TEXT DEFAULT '',
  created_at TEXT,
  created_by TEXT,
  deleted_at TEXT,
  deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_dokumen_nip ON dokumen(nip);

-- E-Kinerja
CREATE TABLE IF NOT EXISTS rhk (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nip TEXT NOT NULL,
  tahun INTEGER NOT NULL,
  uraian TEXT NOT NULL,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_rhk_nip ON rhk(nip, tahun);

CREATE TABLE IF NOT EXISTS jurnal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nip TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  rhk_id INTEGER,
  kegiatan TEXT NOT NULL,
  uraian TEXT NOT NULL,
  output TEXT DEFAULT '',
  volume REAL DEFAULT 0,
  satuan TEXT DEFAULT '',
  jam REAL DEFAULT 0,
  keterangan TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','disetujui','dikembalikan')),
  catatan TEXT DEFAULT '',
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT,
  updated_at TEXT,
  deleted_at TEXT,
  deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_jurnal_nip ON jurnal(nip, tanggal);

CREATE TABLE IF NOT EXISTS jurnal_lampiran (
  jurnal_id INTEGER NOT NULL,
  file_id INTEGER NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('spt','foto','lain')),
  PRIMARY KEY (jurnal_id, file_id)
);

-- link bukti dukung publik (untuk kolom Bukti Dukung e-Kinerja BKN)
CREATE TABLE IF NOT EXISTS bukti (
  token TEXT PRIMARY KEY,
  nip TEXT NOT NULL,
  bulan TEXT NOT NULL,
  rhk_id INTEGER,
  judul TEXT,
  file_id INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_bukti_nip ON bukti(nip);

-- Berkas bulanan (PDF presensi + PDF evaluasi kinerja) dengan tiket QR untuk persetujuan atasan
CREATE TABLE IF NOT EXISTS berkas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL UNIQUE,
  nip TEXT NOT NULL,
  bulan TEXT NOT NULL,
  nip_atasan TEXT DEFAULT '',
  persen_jam REAL,
  persen_hadir REAL,
  file_presensi INTEGER,
  file_kinerja INTEGER,
  status TEXT NOT NULL DEFAULT 'menunggu',
  catatan TEXT DEFAULT '',
  created_at TEXT,
  created_by TEXT,
  updated_at TEXT,
  approved_at TEXT,
  approved_by TEXT,
  UNIQUE (nip, bulan)
);
CREATE INDEX IF NOT EXISTS idx_berkas_bulan ON berkas(bulan);
CREATE INDEX IF NOT EXISTS idx_berkas_atasan ON berkas(nip_atasan);

CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  waktu TEXT,
  username TEXT,
  aksi TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS login_fail (
  username TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
