import { spawn } from 'node:child_process';
import { once } from 'node:events';
await import('./build.mjs');
let server;
try {
  try { await fetch('http://127.0.0.1:4173'); }
  catch {
    server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'inherit' });
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      try { await fetch('http://127.0.0.1:4173'); break; } catch { if (attempt === 39) throw new Error('Test server did not start'); }
    }
  }
  const child = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)], { stdio: 'inherit' });
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} finally { server?.kill(); }
