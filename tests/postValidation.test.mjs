import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POST_LIMITS,
  assertValidImageFile,
  isValidImageLink,
  normalizePostDraft,
} from '../public/services/postService.js';

test('发布草稿校验正文、图片列表和可见范围', () => {
  assert.deepEqual(
    normalizePostDraft({ content: '  新动态  ', imageUrls: ['https://example.com/a.png'], visibility: 'private' }),
    { content: '新动态', imageUrls: ['https://example.com/a.png'], visibility: 'private' },
  );
  assert.deepEqual(
    normalizePostDraft({ content: '', imageUrls: ['/uploads/demo.png'] }),
    { content: '', imageUrls: ['/uploads/demo.png'], visibility: 'public' },
  );
  assert.throws(() => normalizePostDraft({ content: '  ', imageUrls: [] }), (error) => error.code === 'VALIDATION_ERROR');
  assert.throws(
    () => normalizePostDraft({ content: '字'.repeat(POST_LIMITS.contentMaxLength + 1), imageUrls: [] }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => normalizePostDraft({ content: '图片过多', imageUrls: Array.from({ length: 10 }, (_, i) => `https://example.com/${i}.png`) }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => normalizePostDraft({ content: '不安全地址', imageUrls: ['javascript:alert(1)'] }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => normalizePostDraft({ content: '未知范围', imageUrls: [], visibility: 'friends' }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});

test('图片链接只接受 http/https，本地图片校验类型和大小', () => {
  assert.equal(isValidImageLink('https://example.com/a.png'), true);
  assert.equal(isValidImageLink('http://example.com/a.png'), true);
  assert.equal(isValidImageLink('javascript:alert(1)'), false);
  assert.equal(isValidImageLink('data:image/png;base64,AAAA'), false);
  assert.equal(isValidImageLink('ftp://example.com/a.png'), false);
  assert.equal(isValidImageLink('/uploads/a.png'), false);
  assert.equal(isValidImageLink('not a url'), false);

  assert.doesNotThrow(() => assertValidImageFile({ type: 'image/png', size: 1024 }));
  assert.throws(
    () => assertValidImageFile({ type: 'image/svg+xml', size: 1024 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => assertValidImageFile({ type: 'image/png', size: POST_LIMITS.maxImageBytes + 1 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => assertValidImageFile({ type: 'image/png', size: 0 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});
