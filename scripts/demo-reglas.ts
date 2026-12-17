// Reglas de lectura para la página /demo-escaner/ (sin Astro). Se genera con:
// npx esbuild scripts/demo-reglas.ts --bundle --minify --format=iife --outfile=public/demo-escaner/reglas.js
import jsQR from 'jsqr';
import { extraer, leeQR, conQR, cuadra } from '../src/lib/ocr';
import { analizaFiscal } from '../src/lib/fiscal';
(window as any).Reglas = { extraer, leeQR, conQR, cuadra, fiscal: analizaFiscal };
(window as any).jsQR = jsQR;
