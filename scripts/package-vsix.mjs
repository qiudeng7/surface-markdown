import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const readmePath = path.join(rootDir, 'README.md');
const rawReadme = fs.readFileSync(readmePath, 'utf8');

// VSCode vsce disallows SVG image links in packaged README; strip them only for VSIX metadata
const sanitizedReadme = rawReadme.replace(/^!\[[^\]]*\]\([^)]*\.svg\)\s*$/gim, '');
const tmpReadmeName = '.README.vsix.md';
const tmpReadmePath = path.join(rootDir, tmpReadmeName);
fs.writeFileSync(tmpReadmePath, sanitizedReadme, 'utf8');

try {
  execFileSync(
    path.join(rootDir, 'node_modules', '.bin', 'vsce'),
    ['package', '--no-dependencies', '--skip-license', '--readme-path', tmpReadmeName],
    { cwd: rootDir, stdio: 'inherit' },
  );
} finally {
  fs.rmSync(tmpReadmePath, { force: true });
}
