import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));

// icon must exist before manifest copy is validated by Chrome
spawnSync(process.execPath, [resolve(root, 'make-icon.mjs')], { stdio: 'inherit' });

const dist = resolve(root, '../dist');
const src = resolve(root, '..');

mkdirSync(dist, { recursive: true });

for (const file of ['manifest.json', 'sidepanel.html']) {
  const from = resolve(src, file);
  const to = resolve(dist, file);
  if (!existsSync(from)) {
    console.error(`missing static file: ${from}`);
    process.exitCode = 1;
    continue;
  }
  copyFileSync(from, to);
  console.log(`copied ${file}`);
}