import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export function openPdf(bytes) {
  // salinan agar buffer asli tidak "detached" oleh worker
  return pdfjsLib.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
}
export { pdfjsLib };
