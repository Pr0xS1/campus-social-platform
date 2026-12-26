import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { createAccounts } from '../server/accounts.mjs';
import { createApp } from '../server/app.mjs';
import { openDatabase } from '../server/database.mjs';
import { createPosts, POST_LIMITS } from '../server/posts.mjs';

const ADMIN_PASSWORD = 'testAdmin123';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZkWQAAAAASUVORK5CYII=',
  'base64',
);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch({ database = ':memory:', uploadDir } = {}) {
  const directory = uploadDir ?? await mkdtemp(join(tmpdir(), 'litchi-posts-test-'));
  const db = openDatabase(database);
  const accounts = await createAccounts(db, ADMIN_PASSWORD);
  const posts = createPosts(db, { uploadDir: directory });
  const server = createServer(createApp({ accounts, posts }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    directory,
    db,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

async function api(app, path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (cookie) requestHeaders.cookie = cookie;
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!requestHeaders['content-type'] && typeof body !== 'string') {
      requestHeaders['content-type'] = 'application/json';
    }
  }
  const response = await fetch(app.base + path, { method, headers: requestHeaders, body: payload });
  const buffer = Buffer.from(await response.arrayBuffer());
  let json = null;
  if ((response.headers.get('content-type') || '').includes('application/json')) {
    json = JSON.parse(buffer.toString('utf8'));
  }
  return {
    status: response.status,
    data: json?.data,
    error: json?.error,
    buffer,
    headers: response.headers,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}

async function register(app, studentId, nickname) {
  const response = await api(app, '/api/auth/register', {
    method: 'POST',
    body: {
      studentId,
      password: 'student123',
      nickname,
      bio: '',
      interests: [],
    },
  });
  assert.equal(response.status, 200, JSON.stringify(response.error));
  return { cookie: response.cookie, user: response.data };
}

async function publish(app, cookie, data) {
  return api(app, '/api/posts', {
    method: 'POST',
    cookie,
    body: { content: '测试动态', imageUrls: [], visibility: 'public', ...data },
  });
}

function pngForm(bytes = PNG_1X1, name = 'pixel.png', type = 'image/png') {
  const form = new FormData();
  form.append('image', new File([bytes], name, { type }));
  return form;
}

test('发布、可见范围、作者筛选与会话身份', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000001', '小甲');
  const bob = await register(app, '10000002', '小乙');

  const alicePublic = await publish(app, alice.cookie, { content: '  小甲的公开动态  ' });
  assert.equal(alicePublic.status, 201);
  assert.equal(alicePublic.data.content, '小甲的公开动态');
  assert.equal(alicePublic.data.author.id, alice.user.id);
  assert.equal(alicePublic.data.author.nickname, '小甲');
  assert.equal(alicePublic.data.studentId, undefined);
  assert.equal(alicePublic.data.likeCount, 0);
  assert.equal(alicePublic.data.commentCount, 0);
  assert.equal(alicePublic.data.likedByMe, false);
  assert.deepEqual(alicePublic.data.comments, []);
  assert.deepEqual(alicePublic.data.imageUrls, []);
  assert.equal(alicePublic.data.visibility, 'public');
  assert.equal(Number.isNaN(Date.parse(alicePublic.data.createdAt)), false);

  await sleep(2);
  const alicePrivate = await publish(app, alice.cookie, { content: '小甲的私密树洞', visibility: 'private' });
  assert.equal(alicePrivate.status, 201);
  await sleep(2);
  const bobPublic = await publish(app, bob.cookie, { content: '小乙的公开动态' });
  assert.equal(bobPublic.status, 201);

  const guestList = await api(app, '/api/posts?scope=all');
  assert.equal(guestList.status, 200);
  assert.deepEqual(guestList.data.items.map((post) => post.id), [bobPublic.data.id, alicePublic.data.id]);
  assert.equal(guestList.data.nextCursor, null);
  assert.ok(guestList.data.items.every((post) => post.visibility === 'public' && post.likedByMe === false));

  const aliceList = await api(app, '/api/posts', { cookie: alice.cookie });
  assert.deepEqual(aliceList.data.items.map((post) => post.id), [bobPublic.data.id, alicePrivate.data.id, alicePublic.data.id]);

  const bobList = await api(app, '/api/posts', { cookie: bob.cookie });
  assert.equal(bobList.data.items.some((post) => post.id === alicePrivate.data.id), false);

  const byAuthorGuest = await api(app, `/api/posts?authorId=${alice.user.id}`);
  assert.deepEqual(byAuthorGuest.data.items.map((post) => post.id), [alicePublic.data.id]);
  const byAuthorSelf = await api(app, `/api/posts?authorId=${alice.user.id}`, { cookie: alice.cookie });
  assert.deepEqual(byAuthorSelf.data.items.map((post) => post.id), [alicePrivate.data.id, alicePublic.data.id]);
  const byAuthorOther = await api(app, `/api/posts?authorId=${alice.user.id}`, { cookie: bob.cookie });
  assert.deepEqual(byAuthorOther.data.items.map((post) => post.id), [alicePublic.data.id]);

  const publicDetail = await api(app, `/api/posts/${alicePublic.data.id}`);
  assert.equal(publicDetail.status, 200);
  assert.equal(publicDetail.data.content, '小甲的公开动态');
  assert.deepEqual(publicDetail.data.comments, []);
  const privateAsGuest = await api(app, `/api/posts/${alicePrivate.data.id}`);
  assert.equal(privateAsGuest.status, 404);
  assert.equal(privateAsGuest.error.code, 'NOT_FOUND');
  const privateAsOther = await api(app, `/api/posts/${alicePrivate.data.id}`, { cookie: bob.cookie });
  assert.equal(privateAsOther.status, 404);
  const privateAsOwner = await api(app, `/api/posts/${alicePrivate.data.id}`, { cookie: alice.cookie });
  assert.equal(privateAsOwner.status, 200);
  assert.equal(privateAsOwner.data.visibility, 'private');
  const missing = await api(app, '/api/posts/not-a-real-post');
  assert.equal(missing.status, 404);
});

test('分页游标稳定、无重复漏项，非法参数校验', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000011', '分页同学');
  const ids = [];
  for (let index = 1; index <= 5; index += 1) {
    const created = await publish(app, alice.cookie, { content: `分页动态 ${index}` });
    assert.equal(created.status, 201);
    ids.push(created.data.id);
    await sleep(2);
  }

  const first = await api(app, '/api/posts?limit=2');
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.items.map((post) => post.id), [ids[4], ids[3]]);
  assert.ok(first.data.nextCursor);

  // 翻页期间插入新动态，不改变旧游标代表的边界。
  const newest = await publish(app, alice.cookie, { content: '翻页时的新动态' });
  assert.equal(newest.status, 201);
  const second = await api(app, `/api/posts?limit=2&cursor=${encodeURIComponent(first.data.nextCursor)}`);
  assert.deepEqual(second.data.items.map((post) => post.id), [ids[2], ids[1]]);
  assert.ok(second.data.nextCursor);
  const third = await api(app, `/api/posts?limit=2&cursor=${encodeURIComponent(second.data.nextCursor)}`);
  assert.deepEqual(third.data.items.map((post) => post.id), [ids[0]]);
  assert.equal(third.data.nextCursor, null);

  const seen = [first, second, third].flatMap((page) => page.data.items.map((post) => post.id));
  assert.equal(new Set(seen).size, 5);
  assert.equal((await api(app, '/api/posts?cursor=not-valid')).status, 400);
  assert.equal((await api(app, '/api/posts?limit=0')).status, 400);
  assert.equal((await api(app, `/api/posts?limit=${POST_LIMITS.maxPageSize + 1}`)).status, 400);
  assert.equal((await api(app, '/api/posts?scope=following')).status, 400);
});

test('发布输入校验覆盖正文、可见范围、图片数量和来源', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000021', '发帖同学');
  const bob = await register(app, '10000022', '其他同学');

  const guest = await publish(app, '', { content: '游客发布' });
  assert.equal(guest.status, 401);
  assert.equal(guest.error.code, 'UNAUTHORIZED');
  const emptyBody = await api(app, '/api/posts', { method: 'POST', cookie: alice.cookie, body: {} });
  assert.equal(emptyBody.status, 400);
  assert.equal(emptyBody.error.code, 'VALIDATION_ERROR');
  const cases = [
    { content: '   ', imageUrls: [] },
    { content: 12 },
    { content: '字'.repeat(POST_LIMITS.contentMaxLength + 1) },
    { content: '范围错误', visibility: 'friends' },
    { content: '图片不是数组', imageUrls: 'https://example.com/a.png' },
    { content: '图片过多', imageUrls: Array.from({ length: POST_LIMITS.maxImages + 1 }, (_, i) => `https://example.com/${i}.png`) },
    { content: '危险地址', imageUrls: ['javascript:alert(1)'] },
    { content: '过长地址', imageUrls: ['https://example.com/' + 'a'.repeat(2100)] },
    { content: '未上传的本地图片', imageUrls: ['/uploads/not-uploaded.png'] },
  ];
  for (const body of cases) {
    const result = await publish(app, alice.cookie, body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.error.code, 'VALIDATION_ERROR');
  }

  const external = await publish(app, alice.cookie, {
    content: '',
    imageUrls: ['https://example.com/one.png', 'http://example.com/two.jpg'],
  });
  assert.equal(external.status, 201);
  assert.equal(external.data.content, '');
  assert.deepEqual(external.data.imageUrls, ['https://example.com/one.png', 'http://example.com/two.jpg']);

  const uploaded = await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  assert.equal(uploaded.status, 201);
  const borrowed = await publish(app, bob.cookie, { content: '借用别人图片', imageUrls: [uploaded.data.url] });
  assert.equal(borrowed.status, 400);
  const owned = await publish(app, alice.cookie, { content: '使用自己的图片', imageUrls: [uploaded.data.url] });
  assert.equal(owned.status, 201);
  assert.deepEqual(owned.data.imageUrls, [uploaded.data.url]);
});

test('上传接口校验登录、MIME、文件签名、大小并可通过静态地址读取', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000031', '上传同学');
  const bob = await register(app, '10000032', '另一位上传测试同学');

  const guest = await api(app, '/api/uploads', { method: 'POST', body: pngForm() });
  assert.equal(guest.status, 401);

  const uploaded = await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  assert.equal(uploaded.status, 201);
  assert.match(uploaded.data.url, /^\/uploads\/[0-9a-f-]{36}\.png$/);
  assert.equal(uploaded.data.mime, 'image/png');
  assert.equal(uploaded.data.size, PNG_1X1.length);
  const savedPath = join(app.directory, basename(uploaded.data.url));
  assert.equal(existsSync(savedPath), true);
  assert.equal(app.db.prepare('SELECT userId FROM uploads WHERE url=?').get(uploaded.data.url).userId, alice.user.id);

  const served = await api(app, uploaded.data.url, { cookie: alice.cookie });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(served.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(served.buffer, PNG_1X1);
  assert.equal((await api(app, uploaded.data.url)).status, 404);
  assert.equal((await api(app, uploaded.data.url, { cookie: bob.cookie })).status, 404);
  assert.equal((await api(app, '/uploads/missing.png')).status, 404);

  const missingFileField = new FormData();
  missingFileField.append('other', 'value');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: missingFileField })).status, 400);
  const twoImages = new FormData();
  twoImages.append('image', new File([PNG_1X1], 'a.png', { type: 'image/png' }));
  twoImages.append('image', new File([PNG_1X1], 'b.png', { type: 'image/png' }));
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: twoImages })).status, 400);

  const svg = pngForm(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'x.svg', 'image/svg+xml');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: svg })).status, 400);
  const fakePng = pngForm(Buffer.from('not really a png'), 'fake.png', 'image/png');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: fakePng })).status, 400);
  const mismatch = pngForm(PNG_1X1, 'photo.jpg', 'image/jpeg');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: mismatch })).status, 400);
  const empty = pngForm(Buffer.alloc(0), 'empty.png', 'image/png');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: empty })).status, 400);
  const huge = Buffer.alloc(POST_LIMITS.maxImageBytes + 1);
  PNG_1X1.copy(huge, 0, 0, 8);
  const tooLarge = pngForm(huge, 'huge.png', 'image/png');
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: tooLarge })).status, 413);
  const wrongType = await api(app, '/api/uploads', {
    method: 'POST', cookie: alice.cookie, headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(wrongType.status, 415);
  assert.equal((await api(app, '/api/uploads', { cookie: alice.cookie })).status, 405);
  assert.equal((await api(app, '/uploads/not-valid.txt')).status, 404);
});

test('上传图片按引用可见性授权：未引用/私密仅作者，公开引用后公开，删除后再收回', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000033', '图片所有者');
  const bob = await register(app, '10000034', '其他登录用户');

  const privateUpload = await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  assert.equal(privateUpload.status, 201);
  const privateUrl = privateUpload.data.url;
  assert.equal((await api(app, privateUrl)).status, 404);
  assert.equal((await api(app, privateUrl, { cookie: bob.cookie })).status, 404);
  assert.equal((await api(app, privateUrl, { cookie: alice.cookie })).status, 200);

  const privatePost = await publish(app, alice.cookie, {
    content: '私密图片动态', imageUrls: [privateUrl], visibility: 'private',
  });
  assert.equal(privatePost.status, 201);
  assert.equal((await api(app, `/api/posts/${privatePost.data.id}`)).status, 404);
  assert.equal((await api(app, `/api/posts/${privatePost.data.id}`, { cookie: bob.cookie })).status, 404);
  assert.equal((await api(app, privateUrl)).status, 404);
  assert.equal((await api(app, privateUrl, { cookie: bob.cookie })).status, 404);
  const ownerPrivateImage = await api(app, privateUrl, { cookie: alice.cookie });
  assert.equal(ownerPrivateImage.status, 200);
  assert.equal(ownerPrivateImage.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(ownerPrivateImage.buffer, PNG_1X1);

  const publicUpload = await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  assert.equal((await api(app, publicUpload.data.url)).status, 404);
  const publicPost = await publish(app, alice.cookie, {
    content: '公开图片动态', imageUrls: [publicUpload.data.url],
  });
  assert.equal(publicPost.status, 201);
  const publicImage = await api(app, publicUpload.data.url);
  assert.equal(publicImage.status, 200);
  assert.equal(publicImage.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await api(app, publicUpload.data.url, { cookie: bob.cookie })).status, 200);
  assert.equal((await api(app, privateUrl)).status, 404);

  assert.equal((await api(app, `/api/posts/${publicPost.data.id}`, { method: 'DELETE', cookie: alice.cookie })).status, 200);
  assert.equal((await api(app, publicUpload.data.url)).status, 404);
  assert.equal((await api(app, publicUpload.data.url, { cookie: bob.cookie })).status, 404);
  const ownerAfterDelete = await api(app, publicUpload.data.url, { cookie: alice.cookie });
  assert.equal(ownerAfterDelete.status, 200);
  assert.equal(ownerAfterDelete.headers.get('cache-control'), 'private, no-store');
  assert.equal((await api(app, privateUrl, { cookie: alice.cookie })).status, 200);
});

test('点赞和取消点赞幂等，次数与 likedByMe 同步到列表和详情', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000041', '被点赞同学');
  const bob = await register(app, '10000042', '点赞同学');
  const created = await publish(app, alice.cookie, { content: '等待点赞的动态' });
  const postId = created.data.id;

  assert.equal((await api(app, `/api/posts/${postId}/like`, { method: 'PUT' })).status, 401);
  assert.equal((await api(app, `/api/posts/${postId}/like`, { method: 'DELETE' })).status, 401);
  const badOrigin = await api(app, `/api/posts/${postId}/like`, {
    method: 'PUT', cookie: bob.cookie, headers: { origin: 'http://evil.example' },
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.error.code, 'FORBIDDEN');
  const first = await api(app, `/api/posts/${postId}/like`, { method: 'PUT', cookie: bob.cookie });
  assert.deepEqual(first.data, { likedByMe: true, likeCount: 1 });
  const repeated = await api(app, `/api/posts/${postId}/like`, { method: 'PUT', cookie: bob.cookie });
  assert.deepEqual(repeated.data, { likedByMe: true, likeCount: 1 });
  const detailAsBob = await api(app, `/api/posts/${postId}`, { cookie: bob.cookie });
  assert.equal(detailAsBob.data.likeCount, 1);
  assert.equal(detailAsBob.data.likedByMe, true);
  const detailAsGuest = await api(app, `/api/posts/${postId}`);
  assert.equal(detailAsGuest.data.likeCount, 1);
  assert.equal(detailAsGuest.data.likedByMe, false);
  const listAsBob = await api(app, '/api/posts', { cookie: bob.cookie });
  assert.equal(listAsBob.data.items[0].likedByMe, true);
  const listAsAlice = await api(app, '/api/posts', { cookie: alice.cookie });
  assert.equal(listAsAlice.data.items[0].likedByMe, false);

  const removed = await api(app, `/api/posts/${postId}/like`, { method: 'DELETE', cookie: bob.cookie });
  assert.deepEqual(removed.data, { likedByMe: false, likeCount: 0 });
  const removedAgain = await api(app, `/api/posts/${postId}/like`, { method: 'DELETE', cookie: bob.cookie });
  assert.deepEqual(removedAgain.data, { likedByMe: false, likeCount: 0 });
  assert.equal((await api(app, '/api/posts/missing/like', { method: 'PUT', cookie: bob.cookie })).status, 404);
  const secret = await publish(app, alice.cookie, { content: '私密动态', visibility: 'private' });
  assert.equal((await api(app, `/api/posts/${secret.data.id}/like`, { method: 'PUT', cookie: bob.cookie })).status, 404);
  assert.equal((await api(app, `/api/posts/${secret.data.id}/like`, { method: 'PUT', cookie: alice.cookie })).status, 200);
});

test('评论校验、时间顺序、数量同步与可见性', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000051', '楼主');
  const bob = await register(app, '10000052', '评论者');
  const created = await publish(app, alice.cookie, { content: '等待评论的动态' });
  const postId = created.data.id;

  assert.equal((await api(app, `/api/posts/${postId}/comments`, { method: 'POST', body: { content: '游客评论' } })).status, 401);
  for (const content of ['', '   ', '字'.repeat(POST_LIMITS.commentMaxLength + 1), 123]) {
    const result = await api(app, `/api/posts/${postId}/comments`, { method: 'POST', cookie: bob.cookie, body: { content } });
    assert.equal(result.status, 400);
    assert.equal(result.error.code, 'VALIDATION_ERROR');
  }

  const first = await api(app, `/api/posts/${postId}/comments`, { method: 'POST', cookie: bob.cookie, body: { content: '  第一条评论  ' } });
  assert.equal(first.status, 201);
  assert.equal(first.data.comment.content, '第一条评论');
  assert.equal(first.data.comment.author.id, bob.user.id);
  assert.equal(first.data.commentCount, 1);
  await sleep(2);
  const second = await api(app, `/api/posts/${postId}/comments`, { method: 'POST', cookie: alice.cookie, body: { content: '楼主回复' } });
  assert.equal(second.status, 201);
  assert.equal(second.data.commentCount, 2);

  const detail = await api(app, `/api/posts/${postId}`);
  assert.deepEqual(detail.data.comments.map((comment) => comment.content), ['第一条评论', '楼主回复']);
  assert.equal(detail.data.commentCount, 2);
  assert.equal(detail.data.comments[0].author.nickname, '评论者');
  assert.equal(Number.isNaN(Date.parse(detail.data.comments[0].createdAt)), false);
  assert.equal((await api(app, '/api/posts')).data.items[0].commentCount, 2);
  assert.equal((await api(app, '/api/posts/missing/comments', { method: 'POST', cookie: bob.cookie, body: { content: 'x' } })).status, 404);

  const secret = await publish(app, alice.cookie, { content: '私密动态', visibility: 'private' });
  const denied = await api(app, `/api/posts/${secret.data.id}/comments`, { method: 'POST', cookie: bob.cookie, body: { content: '偷看评论' } });
  assert.equal(denied.status, 404);
  const owner = await api(app, `/api/posts/${secret.data.id}/comments`, { method: 'POST', cookie: alice.cookie, body: { content: '自己的评论' } });
  assert.equal(owner.status, 201);
});

test('删除仅作者可用，外键级联清理图片、评论与点赞', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000061', '作者');
  const bob = await register(app, '10000062', '路人');
  const uploaded = await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  const created = await publish(app, alice.cookie, { content: '将被删除的动态', imageUrls: [uploaded.data.url] });
  const postId = created.data.id;
  await api(app, `/api/posts/${postId}/like`, { method: 'PUT', cookie: bob.cookie });
  await api(app, `/api/posts/${postId}/comments`, { method: 'POST', cookie: bob.cookie, body: { content: '评论' } });

  assert.equal((await api(app, `/api/posts/${postId}`, { method: 'DELETE' })).status, 401);
  const denied = await api(app, `/api/posts/${postId}`, { method: 'DELETE', cookie: bob.cookie });
  assert.equal(denied.status, 403);
  assert.equal(denied.error.code, 'FORBIDDEN');
  assert.equal((await api(app, `/api/posts/${postId}`)).status, 200);

  const removed = await api(app, `/api/posts/${postId}`, { method: 'DELETE', cookie: alice.cookie });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { id: postId });
  assert.equal((await api(app, `/api/posts/${postId}`)).status, 404);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM posts WHERE id=?').get(postId).count, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM post_images WHERE postId=?').get(postId).count, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM comments WHERE postId=?').get(postId).count, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM likes WHERE postId=?').get(postId).count, 0);
  assert.equal((await api(app, `/api/posts/${postId}`, { method: 'DELETE', cookie: alice.cookie })).status, 404);
  assert.equal((await api(app, `/api/posts/anything`, { method: 'DELETE', cookie: bob.cookie })).status, 404);

  const secret = await publish(app, alice.cookie, { content: '私密动态', visibility: 'private' });
  assert.equal((await api(app, `/api/posts/${secret.data.id}`, { method: 'DELETE', cookie: bob.cookie })).status, 404);
  assert.equal((await api(app, uploaded.data.url)).status, 404);
  assert.equal((await api(app, uploaded.data.url, { cookie: alice.cookie })).status, 200);
});

test('封禁后旧会话失去写入权限，公开内容仍可读', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000071', '将被封禁');
  const created = await publish(app, alice.cookie, { content: '封禁前的公开动态' });
  const adminLogin = await api(app, '/api/auth/login', {
    method: 'POST', body: { studentId: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  const banned = await api(app, `/api/admin/users/${alice.user.id}/status`, {
    method: 'PATCH', cookie: adminLogin.cookie, body: { banned: true },
  });
  assert.equal(banned.status, 200);
  assert.equal((await api(app, '/api/auth/me', { cookie: alice.cookie })).data, null);
  assert.equal((await publish(app, alice.cookie, { content: '封禁后发帖' })).status, 401);
  assert.equal((await api(app, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() })).status, 401);
  assert.equal((await api(app, `/api/posts/${created.data.id}/like`, { method: 'PUT', cookie: alice.cookie })).status, 401);
  assert.equal((await api(app, `/api/posts/${created.data.id}/comments`, { method: 'POST', cookie: alice.cookie, body: { content: '评论' } })).status, 401);
  assert.equal((await api(app, `/api/posts/${created.data.id}`, { method: 'DELETE', cookie: alice.cookie })).status, 401);
  const guestDetail = await api(app, `/api/posts/${created.data.id}`);
  assert.equal(guestDetail.status, 200);
  assert.equal(guestDetail.data.likedByMe, false);
});

test('两个服务连接同一个 SQLite 文件与上传目录时共享动态、点赞和评论', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'litchi-shared-test-'));
  const database = join(directory, 'shared.db');
  const uploadDir = join(directory, 'uploads');
  const first = await launch({ database, uploadDir });
  let second;
  t.after(async () => {
    await first.close().catch(() => {});
    await second?.close().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  });
  second = await launch({ database, uploadDir });

  const alice = await register(first, '10000081', '设备甲');
  const bob = await register(second, '10000082', '设备乙');
  const uploaded = await api(first, '/api/uploads', { method: 'POST', cookie: alice.cookie, body: pngForm() });
  assert.equal(uploaded.status, 201);
  const created = await publish(first, alice.cookie, { content: '电脑发布，手机可见', imageUrls: [uploaded.data.url] });
  assert.equal(created.status, 201);

  const fromSecond = await api(second, `/api/posts/${created.data.id}`, { cookie: bob.cookie });
  assert.equal(fromSecond.status, 200);
  assert.equal(fromSecond.data.content, '电脑发布，手机可见');
  assert.deepEqual(fromSecond.data.imageUrls, [uploaded.data.url]);
  assert.equal((await api(second, uploaded.data.url)).status, 200);

  const liked = await api(second, `/api/posts/${created.data.id}/like`, { method: 'PUT', cookie: bob.cookie });
  assert.deepEqual(liked.data, { likedByMe: true, likeCount: 1 });
  const commented = await api(second, `/api/posts/${created.data.id}/comments`, {
    method: 'POST', cookie: bob.cookie, body: { content: '手机上的评论' },
  });
  assert.equal(commented.status, 201);

  const seenByFirst = await api(first, `/api/posts/${created.data.id}`, { cookie: bob.cookie });
  assert.equal(seenByFirst.data.likeCount, 1);
  assert.equal(seenByFirst.data.likedByMe, true);
  assert.equal(seenByFirst.data.commentCount, 1);
  assert.equal(seenByFirst.data.comments[0].content, '手机上的评论');
  const byAuthor = await api(first, `/api/posts?authorId=${alice.user.id}`);
  assert.equal(byAuthor.data.items.length, 1);
});

test('我的评论与我的点赞只返回本人记录，并带原动态预览和稳定分页', async (t) => {
  const app = await launch();
  t.after(async () => { await app.close(); await rm(app.directory, { recursive: true, force: true }); });
  const alice = await register(app, '10000091', '我的主页同学');
  const bob = await register(app, '10000092', '另一位同学');
  const alicePublic = await publish(app, alice.cookie, {
    content: '小甲的公开笔记', imageUrls: ['https://example.com/cover.png'],
  });
  const alicePrivate = await publish(app, alice.cookie, { content: '小甲的私密笔记', visibility: 'private' });
  const bobPublic = await publish(app, bob.cookie, { content: '小乙的公开笔记' });

  await api(app, `/api/posts/${bobPublic.data.id}/comments`, {
    method: 'POST', cookie: alice.cookie, body: { content: '小甲在小乙动态下的评论' },
  });
  await sleep(2);
  await api(app, `/api/posts/${alicePublic.data.id}/comments`, {
    method: 'POST', cookie: bob.cookie, body: { content: '小乙在小甲动态下的评论' },
  });
  await sleep(2);
  const ownPrivateComment = await api(app, `/api/posts/${alicePrivate.data.id}/comments`, {
    method: 'POST', cookie: alice.cookie, body: { content: '小甲在私密笔记下的自评' },
  });
  assert.equal(ownPrivateComment.status, 201);

  assert.equal((await api(app, '/api/me/comments')).status, 401);
  assert.equal((await api(app, '/api/me/likes')).status, 401);
  const allMyComments = await api(app, '/api/me/comments', { cookie: alice.cookie });
  assert.equal(allMyComments.status, 200);
  assert.deepEqual(allMyComments.data.items.map((item) => item.content), [
    '小甲在私密笔记下的自评',
    '小甲在小乙动态下的评论',
  ]);
  assert.ok(allMyComments.data.items.every((item) => item.id && item.createdAt && item.post));
  assert.equal(allMyComments.data.items[0].post.id, alicePrivate.data.id);
  assert.equal(allMyComments.data.items[0].post.visibility, 'private');
  assert.equal(allMyComments.data.items[0].post.commentCount, 1);
  assert.equal(allMyComments.data.items[0].post.likedByMe, false);
  assert.equal(allMyComments.data.items[1].post.id, bobPublic.data.id);
  assert.equal(allMyComments.data.items[1].post.author.id, bob.user.id);
  assert.equal(allMyComments.data.nextCursor, null);

  const oneComment = await api(app, '/api/me/comments?limit=1', { cookie: alice.cookie });
  assert.equal(oneComment.data.items.length, 1);
  assert.ok(oneComment.data.nextCursor);
  const nextComment = await api(app, `/api/me/comments?limit=1&cursor=${encodeURIComponent(oneComment.data.nextCursor)}`, { cookie: alice.cookie });
  assert.equal(nextComment.data.items.length, 1);
  assert.equal(nextComment.data.nextCursor, null);
  assert.notEqual(nextComment.data.items[0].id, oneComment.data.items[0].id);
  assert.equal((await api(app, '/api/me/comments?cursor=bad', { cookie: alice.cookie })).status, 400);

  const bobComments = await api(app, '/api/me/comments', { cookie: bob.cookie });
  assert.deepEqual(bobComments.data.items.map((item) => item.content), ['小乙在小甲动态下的评论']);
  assert.equal(bobComments.data.items[0].post.id, alicePublic.data.id);
  assert.equal(bobComments.data.items[0].post.author.id, alice.user.id);

  await api(app, `/api/posts/${bobPublic.data.id}/like`, { method: 'PUT', cookie: alice.cookie });
  await sleep(2);
  await api(app, `/api/posts/${alicePrivate.data.id}/like`, { method: 'PUT', cookie: alice.cookie });
  await sleep(2);
  await api(app, `/api/posts/${alicePublic.data.id}/like`, { method: 'PUT', cookie: alice.cookie });
  await api(app, `/api/posts/${alicePublic.data.id}/like`, { method: 'PUT', cookie: bob.cookie });

  const myLikes = await api(app, '/api/me/likes', { cookie: alice.cookie });
  assert.equal(myLikes.status, 200);
  assert.deepEqual(myLikes.data.items.map((post) => post.id), [
    alicePublic.data.id,
    alicePrivate.data.id,
    bobPublic.data.id,
  ]);
  assert.ok(myLikes.data.items.every((post) => post.likedByMe === true));
  const likedPublic = myLikes.data.items.find((post) => post.id === alicePublic.data.id);
  assert.equal(likedPublic.author.id, alice.user.id);
  assert.equal(likedPublic.likeCount, 2);
  assert.deepEqual(likedPublic.imageUrls, ['https://example.com/cover.png']);
  assert.equal(myLikes.data.items.find((post) => post.id === bobPublic.data.id).likeCount, 1);
  assert.equal(myLikes.data.nextCursor, null);

  const bobLikes = await api(app, '/api/me/likes', { cookie: bob.cookie });
  assert.deepEqual(bobLikes.data.items.map((post) => post.id), [alicePublic.data.id]);
  const oneLike = await api(app, '/api/me/likes?limit=1', { cookie: alice.cookie });
  assert.equal(oneLike.data.items.length, 1);
  assert.ok(oneLike.data.nextCursor);
  const nextLike = await api(app, `/api/me/likes?limit=1&cursor=${encodeURIComponent(oneLike.data.nextCursor)}`, { cookie: alice.cookie });
  assert.equal(nextLike.data.items.length, 1);
  assert.notEqual(nextLike.data.items[0].id, oneLike.data.items[0].id);
  assert.equal((await api(app, '/api/me/likes?cursor=bad', { cookie: alice.cookie })).status, 400);
  assert.equal((await api(app, '/api/me/likes', { method: 'POST', cookie: alice.cookie })).status, 405);

  await api(app, `/api/posts/${bobPublic.data.id}/like`, { method: 'DELETE', cookie: alice.cookie });
  const myLikesAfterUnlike = await api(app, '/api/me/likes', { cookie: alice.cookie });
  assert.equal(myLikesAfterUnlike.data.items.some((post) => post.id === bobPublic.data.id), false);
});
