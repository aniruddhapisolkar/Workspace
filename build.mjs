import { copyFileSync } from 'node:fs';

copyFileSync(new URL('./src/Workspace.html', import.meta.url), new URL('./Workspace.html', import.meta.url));
