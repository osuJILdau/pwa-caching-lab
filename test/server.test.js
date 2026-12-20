const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');

let server;
let base;

before(async () => {
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(() => {
  server.close();
  server.closeIdleConnections?.();
});

async function get(path) {
  const response = await fetch(base + path);
  assert.equal(response.status, 200, path);
  return response;
}

test('В ленте от 6 до 8 заметок с разными id и временем сервера', async () => {
  const { items, serverTime } = await (await get('/api/news')).json();
  assert.ok(items.length >= 6 && items.length <= 8);
  assert.equal(new Set(items.map(item => item.id)).size, items.length);
  for (const item of items) {
    assert.ok(item.id && item.title && item.category && item.summary);
  }
  assert.equal(new Date(serverTime).toISOString(), serverTime);
});

test('Шпаргалки приходят с задержкой и отметкой времени', async () => {
  const start = performance.now();
  const { items, updatedAt } = await (await get('/api/tips')).json();
  assert.ok(performance.now() - start >= 600);
  assert.ok(items.length >= 4 && items.length <= 5);
  assert.ok(items.every(item => item.title && item.code));
  assert.equal(new Date(updatedAt).toISOString(), updatedAt);
});

test('Главная подключает манифест с совпадающим цветом темы', async () => {
  const html = await (await get('/')).text();
  const manifest = await (await get('/manifest.webmanifest')).json();
  assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
  assert.ok(html.includes('name="theme-color" content="' + manifest.theme_color + '"'));
  assert.ok(manifest.name && manifest.short_name && manifest.background_color);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
});

test('Размеры PNG в манифесте совпадают с заголовками файлов', async () => {
  const manifest = await (await get('/manifest.webmanifest')).json();
  for (const size of ['192x192', '512x512']) {
    assert.ok(manifest.icons.some(icon => icon.sizes === size));
  }
  for (const image of [...manifest.icons, ...manifest.screenshots]) {
    const file = await get(image.src);
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.match(file.headers.get('content-type'), /image\/png/);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20), image.sizes);
  }
});

test('Скрипт доступен в корне, все адреса App Shell возвращают 200', async () => {
  const worker = await get('/sw.js');
  assert.match(worker.headers.get('content-type'), /javascript/);
  const source = await worker.text();
  const shell = source.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1];
  const paths = [...shell.matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]);
  for (const path of ['/', '/index.html', '/offline.html', '/styles.css', '/app.js']) {
    assert.ok(paths.includes(path), path);
  }
  for (const path of paths) {
    const file = await get(path);
    assert.ok((await file.arrayBuffer()).byteLength > 0, path);
  }
});

test('В сети неизвестный адрес возвращает 404', async () => {
  const response = await fetch(base + '/unknown-page');
  assert.equal(response.status, 404);
});
