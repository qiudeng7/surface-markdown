import * as esbuild from 'esbuild';
import { resolve } from 'node:path';

const watch = process.argv.includes('--watch');

const ctx = await esbuild.context({
  entryPoints: [resolve('src/host/extension.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  outfile: resolve('dist/host/extension.js'),
  external: ['vscode'],
  sourcemap: true,
  logLevel: 'info',
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
