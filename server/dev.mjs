// 默认仅本机预览，使用 --lan 开启小组联调。
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccounts } from './accounts.mjs';
import { createApp } from './app.mjs';
import { defaultDatabasePath, openDatabase } from './database.mjs';
import { createPosts } from './posts.mjs';

const database = defaultDatabasePath();
const uploadDir = process.env.LITCHI_UPLOAD_DIR || fileURLToPath(new URL('../uploads/', import.meta.url));
const db = openDatabase(database);
const accounts = await createAccounts(db, process.env.ADMIN_PASSWORD);
const posts = createPosts(db, { uploadDir });
const app = createApp({ accounts, posts });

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
  if (path.startsWith('/api/') || path.startsWith('/uploads/')) return app(request, response);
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

const lan = process.argv.includes('--lan');
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`端口 ${port} 已被占用。请关闭已有的预览服务或指定其他 PORT。`);
  console.error('如需重启，请先在原服务的终端按 Ctrl+C。');
  process.exitCode = 1;
});

server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  const activePort = server.address().port;
  console.log(`Litchi  http://127.0.0.1:${activePort}/`);
  if (!lan) return;
  console.log('局域网联调已开启，请选择与手机处于同一网络的网卡地址');
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const { family, internal, address } of addresses) {
      if (family === 'IPv4' && !internal) console.log(`${name}  http://${address}:${activePort}/`);
    }
  }
});
