import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatDateTime,
  formatRelativeTime,
  formatShortDate,
  toDateTimeAttribute,
} from '../public/utils/time.js';

test('列表相对时间覆盖刚刚、分钟、小时、天和日期', () => {
  const now = new Date(2026, 11, 23, 12, 0, 0);
  const secondsAgo = (seconds) => new Date(now.getTime() - seconds * 1000);
  assert.equal(formatRelativeTime(secondsAgo(30), now.getTime()), '刚刚');
  assert.equal(formatRelativeTime(secondsAgo(5 * 60), now.getTime()), '5分钟前');
  assert.equal(formatRelativeTime(secondsAgo(60 * 60), now.getTime()), '1小时前');
  assert.equal(formatRelativeTime(secondsAgo(24 * 60 * 60), now.getTime()), '1天前');
  assert.equal(formatRelativeTime(secondsAgo(7 * 24 * 60 * 60), now.getTime()), '12月16日');
  assert.equal(formatRelativeTime('not-a-date', now.getTime()), '');
});

test('跨年日期带上年份，详情展示本地完整时间', () => {
  const now = new Date(2026, 0, 2, 12, 0, 0);
  assert.equal(formatShortDate(new Date(2025, 11, 31), now), '2025年12月31日');
  assert.equal(formatShortDate('bad-date', now), '');
  const date = new Date(2026, 0, 5, 9, 7);
  assert.equal(formatDateTime(date), '2026年1月5日 09:07');
  assert.equal(formatDateTime('bad-date'), '');
  assert.equal(toDateTimeAttribute(date), date.toISOString());
  assert.equal(toDateTimeAttribute('bad-date'), '');
});
