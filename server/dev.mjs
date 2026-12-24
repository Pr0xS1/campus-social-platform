// 仅用于本地预览。/ 对应 public/，/mock/ 对应同级的 mock/。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createAccounts } from './accounts.mjs';

const database = process.env.LITCHI_DB || new URL('../database/campus.db', import.meta.url);
const accounts = await createAccounts(database, process.env.ADMIN_PASSWORD);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
};

const port = Number(process.env.PORT || 3000);
const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (path.startsWith('/api/')) return accounts(request, response);
  const file = path === '/' ? '/index.html' : path;
  const type = types[extname(file)];
  if (!type || !/^\/(?:[\w-]+\/)*[\w-]+\.[a-z0-9]+$/.test(file)) {
    response.writeHead(404).end();
    return;
  }

  const root = file.startsWith('/mock/') ? '..' : '../public';
  try {
    const data = await readFile(new URL(root + file, import.meta.url));
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
});

const url = `http://127.0.0.1:${port}/`;
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`端口 ${port} 已被占用。如果 Litchi 已启动，直接打开 ${url}`);
  console.error('如需重启，请先在原服务的终端按 Ctrl+C。');
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Litchi  ${url}`);
});
