import test from 'node:test';
import assert from 'node:assert/strict';
import { recordHref, splitCommentHistory } from '../public/pages/account/commentHistory.js';
import { groupThreads, resolveCommentAnchor, visibleReplies } from '../public/pages/post/commentThreads.js';

test('个人评论按直接回复对象分类，保留时间倒序和旧记录', () => {
  const items = [
    { id: '4', parentId: '3' },
    { id: '3', parentId: '1' },
    { id: '2', parentId: null },
    { id: '1' },
  ];
  const { post, reply } = splitCommentHistory(items);
  assert.deepEqual(post.map(item => item.id), ['2', '1']);
  assert.deepEqual(reply.map(item => item.id), ['4', '3']);
  assert.deepEqual(splitCommentHistory([]), { post: [], reply: [] });
});

test('个人评论、引用和原帖预览分别指向自己的记录、直接上级和动态顶部', () => {
  const record = { id: 'a + b', parentId: 'p&1', rootId: 'r', post: { id: '校园#2' } };
  const route = id => new URLSearchParams(recordHref(record, id).split('?')[1]);
  assert.equal(route(record.id).get('commentId'), record.id);
  assert.equal(route(record.parentId).get('commentId'), record.parentId);
  assert.equal(route(record.parentId).get('rootId'), 'r');
  assert.equal(route().get('id'), record.post.id);
  assert.equal(route().has('commentId'), false);
  assert.equal(route().has('rootId'), false);
});

test('深层锚点展开实际所属楼层，已删除的目标只定位占位或退回所属楼层', () => {
  const comments = [{ id: 'root', createdAt: '1' }];
  for (let n = 2; n <= 5; n++) {
    comments.push({ id: String(n), rootId: 'root', parentId: 'root', createdAt: String(n) });
  }
  const deleted = { id: 'gone', rootId: 'root', parentId: '5', deletedAt: '7', createdAt: '6' };
  comments.push({ id: 'mine', rootId: 'root', parentId: 'gone', createdAt: '7' });
  const { threads, byId } = groupThreads(comments, [deleted]);
  assert.deepEqual(resolveCommentAnchor(byId, 'mine', 'wrong'), { id: 'mine', rootId: 'root', deleted: false });
  const anchor = resolveCommentAnchor(byId, 'gone');
  assert.deepEqual(anchor, { id: 'gone', rootId: 'root', deleted: true });
  const floor = threads.find(thread => thread.root.id === anchor.rootId);
  assert.ok(!visibleReplies(floor, byId, false).items.includes(deleted));
  assert.ok(visibleReplies(floor, byId, true).items.includes(deleted));
  assert.deepEqual(resolveCommentAnchor(byId, 'missing', 'root'), { id: null, rootId: 'root', deleted: true });
  assert.equal(resolveCommentAnchor(byId, 'missing', 'mine').rootId, null);
});
