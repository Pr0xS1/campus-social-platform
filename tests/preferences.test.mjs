import test from 'node:test';
import assert from 'node:assert/strict';
import zh from '../public/locales/zh-CN.js';
import en from '../public/locales/en-US.js';
import { bind, language, localize, theme } from '../public/services/preferenceService.js';

test('中英文界面文案的键名和占位符一致', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  const placeholders = value => (value.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(zh)) {
    assert.deepEqual(placeholders(en[key]), placeholders(zh[key]), key);
  }
  assert.equal(en.following, 'Following');
  assert.equal(en.follow, 'Follow');
});

test('默认中文亮色，更新界面标签时保留同名用户内容和输入值', () => {
  assert.equal(language(), 'zh-CN');
  assert.equal(theme(), 'light');
  const title = { dataset: { i18n: 'home' } };
  const post = { textContent: 'Home' };
  const draft = {
    dataset: { i18nAttr: 'placeholder:thoughts' },
    value: '关注',
    setAttribute(name, value) { this[name] = value; },
  };
  const author = { dataset: {}, textContent: '首页', setAttribute: draft.setAttribute };
  bind(author, 'viewUser', { name: '首页' }, 'aria-label');
  const nodes = [title, post, draft, author];
  localize({
    querySelectorAll(selector) {
      const key = { '[data-i18n]': 'i18n', '[data-i18n-attr]': 'i18nAttr', '[data-localized]': 'localized' }[selector];
      return nodes.filter(node => node.dataset?.[key] !== undefined);
    },
  });
  assert.equal(title.textContent, '首页');
  assert.equal(post.textContent, 'Home');
  assert.equal(draft.value, '关注');
  assert.equal(draft.placeholder, zh.thoughts);
  assert.equal(author.textContent, '首页');
  assert.match(author['aria-label'], /首页/);
});
