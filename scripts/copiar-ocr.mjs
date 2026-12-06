// Copia a public/ocr/ los archivos que el lector de facturas carga en el navegador (solo cuando se usa).
import { cpSync, mkdirSync, rmSync } from 'node:fs';
const nm = 'node_modules/', dst = 'public/ocr/';
rmSync(dst, { recursive: true, force: true });
for (const d of ['core', 'lang']) mkdirSync(dst + d, { recursive: true });
const cp = (a, b) => cpSync(nm + a, dst + b);
cp('pdfjs-dist/build/pdf.min.mjs', 'pdf.min.mjs');
cp('pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs');
cp('tesseract.js/dist/tesseract.min.js', 'tesseract.min.js');
cp('tesseract.js/dist/worker.min.js', 'worker.min.js');
for (const c of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) cp(`tesseract.js-core/tesseract-core-${c}.wasm.js`, `core/tesseract-core-${c}.wasm.js`);
cp('@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz', 'lang/spa.traineddata.gz');
console.log('OCR: archivos copiados en public/ocr/');
