import { createContext, useContext } from 'react';
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const JENIS_DOKUMEN = [
  'Surat BKD', 'Surat Pernyataan', 'Surat Tugas', 'SPD', 'SPP/SPM GU', 'Evaluasi Kinerja', 'Rekap Presensi',
  'Aduan Pelanggaran', 'Lainnya'
];
