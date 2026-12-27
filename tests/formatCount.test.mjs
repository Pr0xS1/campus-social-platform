import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFollowerCount } from '../public/utils/formatCount.js';

test('旧接口未返回关注者数或数据无效时显示 0', () => {
  for (const value of [undefined, null, NaN, -1, Infinity]) {
    assert.equal(formatFollowerCount(value), '0');
  }
});

test('关注者数按 K、M 保留两位，边界舍入后进位', () => {
  for (const [count, expected] of [
    [0, '0'], [999, '999'], [1000, '1.00K'], [1258, '1.26K'], [12345, '12.35K'],
    [999994, '999.99K'], [999995, '1.00M'], [1000000, '1.00M'],
    [1005000, '1.01M'], [2987654311, '2987.65M'],
  ]) {
    assert.equal(formatFollowerCount(count), expected, String(count));
  }
});
