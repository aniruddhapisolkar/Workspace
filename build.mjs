import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(rootDir, 'src', 'Workspace.html');
const outPath = path.join(rootDir, 'Workspace.html');

const source = fs.readFileSync(srcPath);
fs.writeFileSync(outPath, source);

console.log(`Built Workspace.html: ${source.length} bytes`);
