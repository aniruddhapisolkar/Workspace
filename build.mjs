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

const outBytes = Buffer.from(html, 'utf8');
fs.writeFileSync(outPath, outBytes);

console.log(`Built Workspace.html: ${outBytes.length} bytes`);
