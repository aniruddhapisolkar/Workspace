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

const packedHtml = html;
let bootEntries = [];
let bootChunks = [];
let styleReplaced = 0;
let appScriptCount = 0;
const foundVendors = new Set();

// Step 5: Keep @font-face rules inline and compress non-font CSS, the 6 app <script>
// blocks, and uncompressed vendor blocks (#math-engine-source, marked, DOMPurify,
// #workspace-pdfjs-licenses) into a single gzipped payload unpacked by a tiny bootloader.
let bootHtml = packedHtml.replace(/<style>([\s\S]*?)<\/style>/i, (full, css) => {
  styleReplaced++;
  const fontFaces = [];
  const nonFontCss = css.replace(/@font-face\s*\{[^}]*\}/g, match => {
    fontFaces.push(match);
    return '';
  });
  const buf = Buffer.from(nonFontCss, 'utf8');
  bootEntries.push(['css', '', buf.length]);
  bootChunks.push(buf);
  return `<style>${fontFaces.join('\n')}</style><style id="ws-boot-hide">body{visibility:hidden}</style>`;
});

if (styleReplaced !== 1) throw new Error(`Expected 1 <style> block, found ${styleReplaced}`);

bootHtml = bootHtml.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, body) => {
  const idMatch = attrs.match(/\bid="([^"]+)"/);
  const vendorMatch = attrs.match(/\bdata-vendor="([^"]+)"/);
  const typeMatch = attrs.match(/\btype="([^"]+)"/);
  const id = idMatch ? idMatch[1] : '';
  const vendor = vendorMatch ? vendorMatch[1] : '';
  const type = typeMatch ? typeMatch[1] : '';

  if (id === 'math-engine-source' || id === 'workspace-pdfjs-licenses') {
    foundVendors.add(id);
    const buf = Buffer.from(body, 'utf8');
    bootEntries.push(['text', id, buf.length]);
    bootChunks.push(buf);
    return `<script${attrs}></script>`;
  }
  if (vendor === 'marked' || vendor === 'purify') {
    foundVendors.add(vendor);
    const buf = Buffer.from(body, 'utf8');
    bootEntries.push(['js', '', buf.length]);
    bootChunks.push(buf);
    return '';
  }
  if (!type && !vendor) {
    appScriptCount++;
    const buf = Buffer.from(body, 'utf8');
    bootEntries.push(['js', '', buf.length]);
    bootChunks.push(buf);
    return '';
  }
  return full;
});

if (appScriptCount !== 6) throw new Error(`Expected 6 app <script> blocks, found ${appScriptCount}`);
for (const req of ['math-engine-source', 'workspace-pdfjs-licenses', 'marked', 'purify']) {
  if (!foundVendors.has(req)) throw new Error(`Missing vendor block: ${req}`);
}

const bootManifestBytes = Buffer.from(JSON.stringify(bootEntries), 'utf8');
const bootHeader = Buffer.alloc(4);
bootHeader.writeUInt32LE(bootManifestBytes.length, 0);
const bootPayload = Buffer.concat([bootHeader, bootManifestBytes, ...bootChunks]);
const bootGz = zlib.gzipSync(bootPayload, { level: 9 });

const bootLoader = `<script type="application/octet-stream" id="ws-boot-payload">${bootGz.toString('base64')}</script><script>(async()=>{try{const el=document.getElementById('ws-boot-payload'),raw=el.textContent.trim();el.remove();const bin=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(raw):Uint8Array.from(atob(raw),c=>c.charCodeAt(0));const buf=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();const all=new Uint8Array(buf),len=new DataView(buf).getUint32(0,true),td=new TextDecoder(),list=JSON.parse(td.decode(all.subarray(4,4+len)));let off=4+len;for(const [kind,id,size] of list){const text=td.decode(all.subarray(off,off+size));off+=size;if(kind==='css'){const s=document.createElement('style');s.textContent=text;document.head.append(s);document.getElementById('ws-boot-hide')?.remove();}else if(kind==='text'){document.getElementById(id).textContent=text;}else{const s=document.createElement('script');s.textContent=text;document.body.append(s);s.remove();}}}catch(e){console.error('Workspace boot failed:',e);document.getElementById('ws-boot-hide')?.remove();}})();</script>`;

if (!bootHtml.includes('</body>')) throw new Error('Missing </body> tag');
bootHtml = bootHtml.replace('</body>', () => `${bootLoader}</body>`);

const outBytes = Buffer.from(bootHtml, 'utf8');
fs.writeFileSync(outPath, outBytes);

console.log(`Built Workspace.html: ${outBytes.length} bytes`);
