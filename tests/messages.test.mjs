import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccounts } from '../server/accounts.mjs';
import { openDatabase, initializeDatabase } from '../server/database.mjs';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'litchi-dm-'));
  const filename = join(dir, 'test.db');
  const servers = [];
  t.after(async () => {
    for (const { server, db } of servers) {
      await new Promise(resolve => server.close(resolve));
      db.close();
    }
    await rm(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 2; i++) {
    const db = openDatabase(filename);
    const server = createServer(await createAccounts(db));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    servers.push({ db, server, base: 'http://127.0.0.1:' + server.address().port + '/api' });
  }
  const cookies = {};
  async function call(who, path, method = 'GET', data, status = 200, headers = {}) {
    const resp = await fetch(servers[who === 'a2' ? 1 : 0].base + path, {
      method, body: JSON.stringify(data),
      headers: { cookie: cookies[who] ?? '', 'Content-Type': 'application/json', ...headers },
    });
    const result = await resp.json();
    if (status) assert.equal(resp.status, status, path + JSON.stringify(result.error));
    if (resp.headers.has('set-cookie')) cookies[who] = resp.headers.get('set-cookie').split(';')[0];
    return status ? result.data : resp.status;
  }
  const ids = {};
  for (const [i, key] of ['a','b','c'].entries()) {
    ids[key] = (await call(key, '/auth/register', 'POST',
      { studentId: String(170000 + i), nickname: key, password: 'testing123' })).id;
  }
  await call('a2', '/auth/login', 'POST', { studentId: '170000', password: 'testing123' });
  const chat = peer => '/me/chats/' + ids[peer];
  const send = (from, to, key, text = key, status = 200) => call(from, chat(to) + '/messages', 'POST',
    { kind: 'text', text, clientMessageId: key }, status);
  const follow = (from, to, yes = true) => call(from, '/users/' + ids[to] + '/follow', yes ? 'PUT' : 'DELETE', {});
  return { db: servers[0].db, call, ids, chat, send, follow };
}

test('私信首次并发只落一条，忽略对发件人不可见，重新打开并回复后双方可聊', async t => {
  const { db, call, chat, send, follow } = await setup(t);
  await follow('a','b');
  assert.equal((await call('a', chat('b'))).state, 'new');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM conversations').get().n, 0);
  const results = await Promise.all([send('a','b','one','你好',0), send('a2','b','two','你好',0)]);
  assert.deepEqual(results.sort(), [200,409]);
  assert.equal((await call('b','/me/unread-counts')).requests, 1);
  assert.equal((await call('b','/me/conversations')).items.length, 0);
  assert.equal((await call('b','/me/conversations?box=requests')).items[0].lastMessage.text, '你好');
  assert.equal((await call('a','/me/conversations')).items[0].state, 'waiting');
  await call('a',chat('b')+'/request','PUT',{action:'accept'},403);
  await call('b',chat('a')+'/request','PUT',{action:'ignore'});
  assert.equal((await call('b','/me/unread-counts')).requests, 0);
  assert.equal((await call('b','/me/conversations?box=requests')).items.length, 0);
  assert.equal((await call('a2',chat('b'))).state, 'waiting');
  await send('a2','b','extra','再打招呼',409);
  await follow('b','a');
  assert.equal((await call('a',chat('b'))).state, 'direct');
  await follow('b','a',false);
  assert.equal((await call('b',chat('a'))).state,'ignored');
  await send('b','a','answer');
  await send('a','b','next');
  assert.equal((await call('b',chat('a')+'/messages')).items.length, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM conversation_members').get().n,2);
});

test('互关、单方取关、明确接受、已读单调推进和重新初始化保留历史', async t => {
  const { db, call, chat, send, follow } = await setup(t);
  await follow('b','a');
  await send('a','b','first');
  await send('a','b','second','第二条',409);
  await follow('a','b');
  assert.equal((await call('b','/me/unread-counts')).messages,1);
  const second = await send('a','b','second');
  await call('b',chat('a')+'/read','PUT',{throughMessageId:second.message.id});
  await follow('b','a',false);
  await send('a','b','third','第三条',409);
  await call('b',chat('a')+'/request','PUT',{action:'accept'});
  assert.equal((await call('b','/me/unread-counts')).messages,0);
  await send('a','b','third');
  const { message: x } = await send('b','a','x');
  const { message: y } = await send('b','a','y');
  assert.equal((await call('a','/me/unread-counts')).messages,2);
  await call('a2',chat('b')+'/read','PUT',{throughMessageId:y.id});
  await call('a',chat('b')+'/read','PUT',{throughMessageId:x.id});
  initializeDatabase(db);
  assert.equal((await call('a','/me/unread-counts')).messages,0);
  assert.equal((await call('a',chat('b'))).state,'direct');
  assert.equal((await call('a2',chat('b')+'/messages')).items.length,5);
});

test('双方同时发起合并，消息 ID 幂等，历史与会话分页可增量同步', async t => {
  const { call, chat, send } = await setup(t);
  const [a,b] = await Promise.all([send('a','b','same'),send('b','a','same')]);
  assert.equal(a.chat.conversationId,b.chat.conversationId);
  assert.equal((await send('a2','b','same')).message.id,a.message.id);
  await send('a','b','same','改内容',409);
  await send('a','c','same','same',409);
  for (let i=0;i<22;i++) await send('a','b','message'+i);
  const path = chat('a')+'/messages';
  const page = await call('b',path);
  assert.equal(page.items.length,20);
  assert.equal(page.items[0].text,'message2');
  const older = await call('b',path+'?before='+page.nextCursor);
  assert.equal(older.items.length,4);
  assert.equal(older.nextCursor,null);
  const newer = await call('b',path+'?after='+older.items.at(-1).id+'&limit=2');
  assert.deepEqual(newer.items,page.items.slice(0,2));
  await call('b',path+'?before=1&after=2','GET',undefined,400);
  await send('a','c','hello');
  const box = await call('a','/me/conversations?limit=1');
  assert.equal(box.items[0].peer.nickname,'c');
  assert.equal((await call('a','/me/conversations?cursor='+box.nextCursor)).items[0].peer.nickname,'b');
});

test('游客、第三人、封禁、账号切换和非法内容不能越权，文本按码点计数', async t => {
  const { db, call, ids, chat, send } = await setup(t);
  await call('guest','/me/unread-counts','GET',undefined,401);
  await call('a',chat('a'),'GET',undefined,400);
  await call('a',chat('b'),'GET',undefined,401,{'X-Litchi-User':ids.c});
  for (const value of ['  ','😀'.repeat(501)]) await send('a','b','bad',value,400);
  await call('a',chat('b')+'/messages','POST',{kind:'post',postId:'bad',clientMessageId:'card'},403);
  const {message} = await send('a','b','text','  '+'😀'.repeat(500)+'  ');
  assert.equal([...message.text].length,500);
  assert.deepEqual((await call('c',chat('a')+'/messages')).items,[]);
  await call('c',chat('a')+'/read','PUT',{throughMessageId:message.id},404);
  await call('c',chat('b')+'/request','PUT',{action:'accept'},403);
  db.prepare('UPDATE users SET banned=1 WHERE id=?').run(ids.a);
  await call('a2',chat('b'),'GET',undefined,401);
  await send('b','a','no','no',403);
  assert.equal((await call('b',chat('a')+'/messages')).items[0].id,message.id);
});

test('未查看的请求转为互关后只计一次，双方发言后取关不撤销许可', async t => {
  const { call, chat, send, follow, db } = await setup(t);
  await send('a','b','first');
  await follow('a','b');
  await follow('b','a');
  const counts = await call('b','/me/unread-counts');
  assert.equal(counts.messages,1);
  assert.equal(counts.requests,0);
  assert.equal((await call('b','/me/conversations?box=requests')).items.length,0);
  await send('b','a','response');
  await follow('a','b',false);
  await follow('b','a',false);
  assert.equal((await call('a',chat('b'))).state,'direct');
  await send('a','b','after');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n,1);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

function addPost(db, author, id, visibility = 'public', content = '校园活动') {
  db.prepare('INSERT INTO posts(id, authorId, content, visibility, createdAt) VALUES(?,?,?,?,?)')
    .run(id, author, content, visibility, new Date().toISOString());
}

test('转发对象包含互关但没聊过的用户和已接受会话，按最近聊天排序、分页、去重并排除封禁', async t => {
  const { db, call, ids, follow, send, chat } = await setup(t);
  const targets = query => call('a', '/me/share-targets' + (query || ''));
  await call('guest', '/me/share-targets', 'GET', undefined, 401);
  await follow('b', 'a');
  await send('a', 'c', 'ask');
  assert.deepEqual((await targets()).items, []);
  assert.deepEqual((await call('c','/me/share-targets')).items, []);
  await follow('a', 'b');
  assert.deepEqual((await targets()).items.map(p => p.id), [ids.b]);
  assert.equal((await call('a',chat('b'))).conversationId, null);
  await call('c', chat('a')+'/request', 'PUT', {action:'accept'});
  const first = await targets('?limit=1');
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['avatarUrl','id','nickname']);
  assert.equal(first.items[0].id, ids.c);
  const next = await targets('?limit=1&cursor=' + encodeURIComponent(first.nextCursor));
  assert.equal(next.items[0].id, ids.b);
  assert.equal(next.nextCursor, null);
  await follow('c','a');
  await follow('a','c');
  await send('b','a','newest');
  assert.deepEqual((await targets()).items.map(p => p.id), [ids.b,ids.c]);
  db.prepare('UPDATE users SET banned=1 WHERE id=?').run(ids.c);
  assert.deepEqual((await targets()).items.map(p => p.id), [ids.b]);
  await call('a','/me/share-targets?cursor=bad','GET',undefined,400);
});

test('转发仅允许直接聊天和公开帖，禁止借卡片发起或接受请求，关系变化后重验', async t => {
  const { db, call, ids, follow, send, chat } = await setup(t);
  addPost(db,ids.c,'event');
  addPost(db,ids.a,'secret','private');
  const post = { kind:'post', postId:'event', clientMessageId:'event-share' };
  const share = (who,peer,status,body = post) => call(who,chat(peer)+'/messages','POST',body,status);
  await share('guest','b',401);
  await share('a','a',400);
  await share('a','b',403);
  await follow('a','b');
  await follow('b','a');
  await share('a','b',404,{...post,postId:'secret'});
  await share('a','b',404,{...post,postId:'gone'});
  await share('a','b',400,{...post,text:'伪造预览'});
  await share('a','b',400,{...post,kind:'text',text:'带引用'});
  assert.equal((await call('a','/me/share-targets')).items.length,1);
  await follow('a','b',false);
  await share('a','b',403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n,0);
  await send('a','b','greeting');
  await share('b','a',403);
  await share('a','b',403);
  await call('b',chat('a')+'/request','PUT',{action:'ignore'});
  await share('b','a',403);
  await call('b',chat('a')+'/request','PUT',{action:'accept'});
  const result = await share('a','b',200);
  assert.equal(result.message.post.author,'c');
  db.prepare('UPDATE users SET banned=1 WHERE id=?').run(ids.b);
  await share('a','b',403,{...post,clientMessageId:'banned'});
});

test('互关首条卡片支持幂等重试、未读同步、实时预览和原帖失效清理', async t => {
  const { db, call, ids, follow, chat } = await setup(t);
  await follow('a','b');
  await follow('b','a');
  addPost(db,ids.c,'event');
  addPost(db,ids.c,'photos','public','');
  const img = db.prepare('INSERT INTO post_images(postId,url,position) VALUES(?,?,?)');
  img.run('photos','/uploads/second.png',1);
  img.run('photos','/uploads/first.png',0);
  const share = (actor,id,key,status=200) => call(actor,chat('b')+'/messages','POST',
    {kind:'post',postId:id,clientMessageId:key},status);
  const [first, retry] = await Promise.all([share('a','event','retry'),share('a2','event','retry')]);
  assert.equal(first.message.id,retry.message.id);
  assert.equal(first.message.post.thumbnail,null);
  await share('a','photos','retry',409);
  const { message } = await share('a','photos','images');
  assert.equal(message.post.thumbnail,'/uploads/first.png');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM posts').get().n,2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE text IS NOT NULL').get().n,0);
  assert.equal((await call('b','/me/unread-counts')).messages,2);
  assert.equal((await call('c','/me/unread-counts')).messages,0);
  const inbox = await call('b','/me/conversations');
  assert.equal(inbox.items[0].lastMessage.kind,'post');
  assert.equal(inbox.items[0].lastMessage.text,null);
  const path = chat('a')+'/messages';
  db.prepare('UPDATE posts SET content=? WHERE id=?').run('最新正文','event');
  assert.equal((await call('b',path)).items[0].post.excerpt,'最新正文');
  db.prepare("UPDATE posts SET visibility='private' WHERE id='event'").run();
  db.prepare("DELETE FROM posts WHERE id='photos'").run();
  const invalid = await call('b',path+'?after='+message.id+'&refreshFrom='+first.message.id);
  assert.deepEqual(invalid.invalidated.sort(),[first.message.id,message.id].sort());
  for (const who of ['a','b']) {
    const data = await call(who,chat(who === 'a' ? 'b' : 'a')+'/messages');
    assert.equal(data.items.length,2);
    assert.ok(data.items.every(item => item.kind === 'post' && item.post === null && item.postId === null));
    assert.doesNotMatch(JSON.stringify(data), /最新正文|first.png/);
  }
  assert.deepEqual((await call('c',path+'?after='+message.id+'&refreshFrom=1')).invalidated,[]);
  await call('b',chat('a')+'/read','PUT',{throughMessageId:message.id});
  assert.equal((await call('b','/me/unread-counts')).messages,0);
});
