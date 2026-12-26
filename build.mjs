import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const B122_ILLEGAL = [0, 10, 13, 34, 38, 60, 92]; // NUL, LF, CR, ", &, <, \
const B122_INDEX = new Int8Array(128).fill(-1);
B122_ILLEGAL.forEach((byte, idx) => { B122_INDEX[byte] = idx; });

function encodeBase122(bytes) {
  const septets = [];
  let cur = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    cur = (cur << 8) | bytes[i];
    bits += 8;
    while (bits >= 7) {
      bits -= 7;
      septets.push((cur >> bits) & 127);
    }
  }
  if (bits > 0) septets.push((cur << (7 - bits)) & 127);

  const chunks = [];
  let out = '';
  for (let i = 0; i < septets.length; i++) {
    const v = septets[i];
    const idx = B122_INDEX[v];
    if (idx < 0) {
      out += String.fromCharCode(v);
    } else if (i + 1 < septets.length) {
      out += String.fromCharCode(0x100 + (idx << 7) + septets[++i]);
    } else {
      out += String.fromCharCode(0x480 + idx);
    }
    if (out.length >= 8192) {
      chunks.push(out);
      out = '';
    }
  }
  if (out) chunks.push(out);
  return chunks.join('');
}

function decodeBase122(str) {
  const out = [];
  let cur = 0;
  let bits = 0;
  const push = v => {
    cur = (cur << 7) | v;
    bits += 7;
    if (bits >= 8) {
      bits -= 8;
      out.push((cur >> bits) & 255);
    }
  };
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 128) push(c);
    else if (c >= 0x480) push(B122_ILLEGAL[c - 0x480]);
    else {
      const x = c - 0x100;
      push(B122_ILLEGAL[x >> 7]);
      push(x & 127);
    }
  }
  return Buffer.from(out);
}

function encodeCheckedBase122(label, buf) {
  const encoded = encodeBase122(buf);
  for (const ch of B122_ILLEGAL) {
    if (encoded.includes(String.fromCharCode(ch))) {
      throw new Error(`Base122 output for ${label} contained illegal byte 0x${ch.toString(16)}`);
    }
  }
  const roundTrip = decodeBase122(encoded);
  if (!roundTrip.equals(buf)) {
    throw new Error(`Base122 round-trip failed for ${label}`);
  }
  return encoded;
}

function rewriteExactlyOnce(source, target, replacement, label) {
  const first = source.indexOf(target);
  if (first < 0) throw new Error(`Missing expected snippet for ${label}`);
  if (source.indexOf(target, first + target.length) >= 0) {
    throw new Error(`Multiple matches for ${label}`);
  }
  return source.slice(0, first) + replacement + source.slice(first + target.length);
}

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

// Step 6: Re-encode the 5 embedded gzipped binary blocks from Base64 to UTF-8-safe Base122
// and rewrite only the 3 loader calls inside the emitted boot payload (src/Workspace.html stays untouched).
const b122Targets = new Set([
  'workspace-pdfjs-main',
  'workspace-pdfjs-worker',
  'workspace-pdfjs-resources',
  'offline-diagram-icons',
  'offline-pele',
]);
const reencodedIds = new Set();

bootHtml = bootHtml.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, body) => {
  const idMatch = attrs.match(/\bid="([^"]+)"/);
  const vendorMatch = attrs.match(/\bdata-vendor="([^"]+)"/);
  const typeMatch = attrs.match(/\btype="([^"]+)"/);
  const id = idMatch ? idMatch[1] : '';
  const vendor = vendorMatch ? vendorMatch[1] : '';
  const type = typeMatch ? typeMatch[1] : '';

  if (b122Targets.has(id)) {
    reencodedIds.add(id);
    const raw = Buffer.from(body.replace(/\s+/g, ''), 'base64');
    const encoded = encodeCheckedBase122(id, raw);
    return `<script${attrs} data-enc="b122">${encoded}</script>`;
  }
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
    let scriptBody = body;
    if (scriptBody.includes('function offlineBundle(')) {
      scriptBody = rewriteExactlyOnce(
        scriptBody,
        'base64Bytes(data.textContent.trim())',
        '__wsBin(data.id)',
        'offlineBundle loader'
      );
      scriptBody = rewriteExactlyOnce(
        scriptBody,
        "base64Bytes(document.getElementById('offline-diagram-icons').textContent.replace(/\\s/g,''))",
        "__wsBin('offline-diagram-icons')",
        'diagramIconLibrary loader'
      );
    }
    if (scriptBody.includes('async function unpackPdf(')) {
      scriptBody = rewriteExactlyOnce(
        scriptBody,
        "base64Bytes($('#'+id).textContent.trim())",
        '__wsBin(id)',
        'unpackPdf loader'
      );
    }
    const buf = Buffer.from(scriptBody, 'utf8');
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
for (const req of b122Targets) {
  if (!reencodedIds.has(req)) throw new Error(`Missing Base122 target block: ${req}`);
}

const bootManifestBytes = Buffer.from(JSON.stringify(bootEntries), 'utf8');
const bootHeader = Buffer.alloc(4);
bootHeader.writeUInt32LE(bootManifestBytes.length, 0);
const bootPayload = Buffer.concat([bootHeader, bootManifestBytes, ...bootChunks]);
const bootGz = zlib.gzipSync(bootPayload, { level: 9 });
const bootB122 = encodeCheckedBase122('ws-boot-payload', bootGz);

const bootLoader = `<script type="application/octet-stream" id="ws-boot-payload" data-enc="b122">${bootB122}</script><script>(()=>{const L=[0,10,13,34,38,60,92];const d=s=>{const o=[];let c=0,b=0,p=v=>{c=c<<7|v;b+=7;if(b>=8){b-=8;o.push(c>>b&255)}};for(let i=0;i<s.length;i++){const x=s.charCodeAt(i);if(x<128)p(x);else if(x>=1152)p(L[x-1152]);else{const y=x-256;p(L[y>>7]);p(y&127)}}return new Uint8Array(o)};globalThis.__wsBin=id=>{const e=document.getElementById(id),t=e.textContent;if(e.dataset.enc==='b122')return d(t);const r=t.trim();return typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(r):Uint8Array.from(atob(r),c=>c.charCodeAt(0))};(async()=>{try{const bin=__wsBin('ws-boot-payload');document.getElementById('ws-boot-payload').remove();const buf=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();const all=new Uint8Array(buf),len=new DataView(buf).getUint32(0,true),td=new TextDecoder(),list=JSON.parse(td.decode(all.subarray(4,4+len)));let off=4+len;for(const [kind,id,size] of list){const text=td.decode(all.subarray(off,off+size));off+=size;if(kind==='css'){const s=document.createElement('style');s.textContent=text;document.head.append(s);document.getElementById('ws-boot-hide')?.remove();}else if(kind==='text'){document.getElementById(id).textContent=text;}else{const s=document.createElement('script');s.textContent=text;document.body.append(s);s.remove();}}}catch(e){console.error('Workspace boot failed:',e);document.getElementById('ws-boot-hide')?.remove();}})();})();</script>`;

if (!bootHtml.includes('</body>')) throw new Error('Missing </body> tag');
bootHtml = bootHtml.replace('</body>', () => `${bootLoader}</body>`);

const outBytes = Buffer.from(bootHtml, 'utf8');
fs.writeFileSync(outPath, outBytes);

console.log(`Built Workspace.html: ${outBytes.length} bytes`);
