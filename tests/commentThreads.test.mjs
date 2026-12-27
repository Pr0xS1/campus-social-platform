import test from 'node:test';
import assert from 'node:assert/strict';
import { groupThreads, visibleReplies } from '../public/pages/post/commentThreads.js';

function row(id, parentId = null, rootId = null) {
  return { id, parentId, rootId, createdAt: '2026-12-27T12:00:0' + id + '.000Z' };
}

test('多个楼层按一级评论时间排序，深层回复只缩进一次，收起时仅显示前三条有效回复', () => {
  const active = [row('1'), row('2', '1', '1'), row('3'), row('4', '2', '1'),
    row('5', '3', '3'), row('6', '4', '1'), row('7', '1', '1')];
  const { threads, byId } = groupThreads(active);
  assert.deepEqual(threads.map(t => t.root.id), ['1', '3']);
  const collapsed = visibleReplies(threads[0], byId, false);
  assert.deepEqual(collapsed.items.map(c => c.id), ['2', '4', '6']);
  assert.equal(collapsed.extra, 1);
  assert.deepEqual(visibleReplies(threads[0], byId, true).items.map(c => c.id), ['2', '4', '6', '7']);
  assert.deepEqual(visibleReplies(threads[1], byId, false), { items: [active[4]], extra: 0 });
});

test('连续删除的祖先只占位一次，隐藏回复的占位随展开出现，最后一条有效回复删除后整楼消失', () => {
  const deleted = [row('1'), row('3', '1', '1'), row('4', '3', '1'), row('8', '1', '1')]
    .map(comment => ({ ...comment, deletedAt: '2026-12-27T12:10:00Z' }));
  const active = [row('2'), row('5', '4', '1'), row('6', '4', '1'), row('7', '1', '1'), row('9', '8', '1')];
  const { threads, byId } = groupThreads(active, deleted);
  assert.deepEqual(threads.map(t => t.root.id), ['1', '2']);
  const collapsed = visibleReplies(threads[0], byId, false);
  assert.deepEqual(collapsed.items.map(c => c.id), ['3', '4', '5', '6', '7']);
  assert.equal(collapsed.extra, 1);
  assert.deepEqual(visibleReplies(threads[0], byId, true).items.map(c => c.id), ['3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual(groupThreads([active[0]], deleted).threads.map(t => t.root.id), ['2']);
  assert.deepEqual(groupThreads([], deleted).threads, []);
});
