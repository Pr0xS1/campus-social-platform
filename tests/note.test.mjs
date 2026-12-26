import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getNoteTheme, getNoteTitle, splitNoteContent } from '../public/utils/note.js';

test('笔记首行作标题、其余行作正文，空白内容不会生成空标题', () => {
  assert.deepEqual(splitNoteContent('今晚去操场跑步\n七点东门见\n跑三公里'), {
    title: '今晚去操场跑步',
    body: '七点东门见\n跑三公里',
  });
  assert.deepEqual(splitNoteContent('  只有一行正文  '), { title: '只有一行正文', body: '' });
  assert.deepEqual(splitNoteContent('第一行\r\n第二行'), { title: '第一行', body: '第二行' });
  assert.deepEqual(splitNoteContent('   \n  '), { title: '', body: '' });
  assert.deepEqual(splitNoteContent(null), { title: '', body: '' });
  assert.equal(getNoteTitle('标题\n正文'), '标题');
});

test('纯文字封面主题由动态 ID 稳定决定', () => {
  const themes = new Set(['peach', 'lilac', 'mint', 'butter', 'sky']);
  for (const id of ['post-001', 'post-002', 'post-003', 'post-004', 'post-005']) {
    assert.equal(getNoteTheme(id), getNoteTheme(id));
    assert.ok(themes.has(getNoteTheme(id)));
  }
  assert.equal(getNoteTheme(undefined), 'peach');
});
