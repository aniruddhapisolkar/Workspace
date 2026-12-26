import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(rootDir, 'src', 'Workspace.html');
const outPath = path.join(rootDir, 'Workspace.html');

let html = fs.readFileSync(srcPath, 'utf8');

// Step 2: Gzip-compress #offline-pele payload (raw JS stored as base64 in source).
const peleRe = /(<script type="application\/octet-stream" id="offline-pele">)([\s\S]*?)(<\/script>)/;
const peleMatch = html.match(peleRe);
if (!peleMatch) throw new Error('Missing #offline-pele block');
const peleRaw = Buffer.from(peleMatch[2].trim(), 'base64');
const peleGz = peleRaw[0] === 0x1f && peleRaw[1] === 0x8b
  ? peleRaw
  : zlib.gzipSync(peleRaw, { level: 9 });
html = html.replace(peleRe, () => `${peleMatch[1]}${peleGz.toString('base64')}${peleMatch[3]}`);

// Step 3 & 4: Repack #workspace-pdfjs-resources into a single binary bundle
// ([uint32LE manifestLen][UTF-8 JSON [[path, byteLength], ...]][concatenated raw bytes]),
// gzipped once and base64-encoded once. Drops openjpeg_nowasm_fallback.js and cMapUrl/*.bcmap
// (CMaps fall back to pinned PDF.js 5.6.205 CDN when online and never throw offline).
const pdfResRe = /(<script type="application\/octet-stream" id="workspace-pdfjs-resources"[^>]*>)([\s\S]*?)(<\/script>)/;
const pdfResMatch = html.match(pdfResRe);
if (!pdfResMatch) throw new Error('Missing #workspace-pdfjs-resources block');
const pdfResRaw = zlib.gunzipSync(Buffer.from(pdfResMatch[2].trim(), 'base64'));
if (pdfResRaw[0] === 0x7b) {
  const pdfResJson = JSON.parse(pdfResRaw.toString('utf8'));
  const entries = Object.entries(pdfResJson)
    .filter(([key]) => key !== 'wasmUrl/openjpeg_nowasm_fallback.js' && !key.startsWith('cMapUrl/'))
    .sort(([a], [b]) => a.localeCompare(b));
  const manifest = [];
  const chunks = [];
  for (const [key, b64] of entries) {
    const bytes = Buffer.from(b64, 'base64');
    manifest.push([key, bytes.length]);
    chunks.push(bytes);
  }
  const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(manifestBytes.length, 0);
  const packed = Buffer.concat([header, manifestBytes, ...chunks]);
  const packedGz = zlib.gzipSync(packed, { level: 9 });
  html = html.replace(pdfResRe, () => `${pdfResMatch[1]}${packedGz.toString('base64')}${pdfResMatch[3]}`);
}

const outBytes = Buffer.from(html, 'utf8');
fs.writeFileSync(outPath, outBytes);

console.log(`Built Workspace.html: ${outBytes.length} bytes`);
