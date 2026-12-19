import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Next dev writes .next, next-env.d.ts and sometimes tsconfig.json. Keep the
// running developer server and its API rewrites independent of the test server.
const source = resolve('apps/web');
const cwd = mkdtempSync(join(tmpdir(), 'tuitioni-web-'));
process.on('exit', () => rmSync(cwd, { recursive: true, force: true }));
for (const item of [
  'src',
  'package.json',
  'tsconfig.json',
  'next.config.mjs',
  'postcss.config.mjs',
  'tailwind.config.ts',
]) {
  cpSync(join(source, item), join(cwd, item), { recursive: true });
}
symlinkSync(join(source, 'node_modules'), join(cwd, 'node_modules'), 'junction');
const next = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', '3100'],
  {
    cwd,
    stdio: 'inherit',
  },
);
process.on('SIGTERM', () => next.kill('SIGTERM'));
next.on('exit', (code) => {
  process.exitCode = code ?? 0;
});
