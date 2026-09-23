import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
await fs.mkdir('dist', { recursive: true });
const files = (await fs.readdir('www')).filter(file => !file.endsWith('.md'));
for (const file of files) await fs.copyFile(path.join('www', file), path.join('dist', file));
await build({ entryPoints: ['src/native-entry.js'], bundle: true, format: 'iife', target: 'es2020', outfile: 'dist/native.js', minify: true });
await build({ entryPoints: ['www/ranking.js'], bundle: true, format: 'iife', target: 'es2020', outfile: 'dist/ranking.js', minify: true, legalComments: 'linked' });
console.log(`Bundled ${files.length} web assets and native bridge.`);
const cached = (await fs.readdir('dist')).filter(file => file !== 'sw.js');
const hash = createHash('sha256');
for (const file of cached.sort()) hash.update(await fs.readFile(path.join('dist', file)));
await fs.writeFile('dist/sw.js', `const CACHE = 'sound-draw-${hash.digest('hex').slice(0, 16)}';
const ASSETS = ${JSON.stringify(cached.map(file => './' + file))};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('sound-draw-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).then(response => response.ok ? response : Promise.reject()).catch(async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(event.request, {ignoreSearch:true}) || (event.request.mode === 'navigate' ? await cache.match('./index.html') : new Response('Unavailable offline', {status:503}));
  }));
});
`);
