import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const macosDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(macosDir, '..');
const outDir = resolve(macosDir, 'dist-desktop');

mkdirSync(outDir, { recursive: true });
copyFileSync(resolve(repoRoot, 'Workspace.html'), resolve(outDir, 'index.html'));
console.log('Prepared macos/dist-desktop/index.html from Workspace.html');
