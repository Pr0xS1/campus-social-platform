import zh from '../locales/zh-CN.js';
import en, { messages } from '../locales/en-US.js';

const root = typeof document === 'undefined' ? null : document.documentElement;
export const language = () => root?.lang === 'en-US' ? 'en-US' : 'zh-CN';
export const theme = () => root?.dataset.theme === 'dark' ? 'dark' : 'light';

export function t(key, args = {}) {
  const strings = language() === 'en-US' ? en : zh;
  return (strings[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => args[name] ?? '');
}

// 只登记界面元素。切换语言时原位更新，不重建表单、图片、用户内容或路由。
const bindings = new WeakMap();
export function bind(element, key, args = {}, attr = 'textContent') {
  if (!bindings.has(element)) {
    bindings.set(element, new Map());
    element.dataset.localized = '';
  }
  const paint = () => {
    const value = typeof key === 'function' ? key() : t(key, args);
    if (attr === 'textContent') element.textContent = value;
    else element.setAttribute(attr, value);
  };
  bindings.get(element).set(attr, paint);
  paint();
}

export function localize(container = document) {
  for (const node of container.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of container.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of node.dataset.i18nAttr.split(' ')) {
      const [attr, key] = pair.split(':');
      node.setAttribute(attr, t(key));
    }
  }
  for (const node of container.querySelectorAll('[data-localized]')) {
    bindings.get(node)?.forEach(paint => paint());
  }
}

export function feedback(element, message = '') {
  bind(element, () => {
    if (language() === 'zh-CN' || !message) return message;
    if (Object.hasOwn(messages, message)) return messages[message];
    const limit = /^最多添加 (\d+) 张图片，目前还可添加 (\d+) 张$/.exec(message);
    if (limit) return `Up to ${limit[1]} photos. You can add ${limit[2]} more.`;
    return /[\u4e00-\u9fff]/.test(message) ? messages['请求失败，请稍后重试'] : message;
  });
}

export function setPreference(type, value) {
  if (type === 'language' && ['zh-CN', 'en-US'].includes(value)) {
    root.lang = value;
    localize();
  } else if (type === 'theme' && ['light', 'dark'].includes(value)) {
    root.dataset.theme = value;
  } else return;
  try { localStorage.setItem('litchi.' + type, value); } catch { /* 禁用存储时仍可在本页切换 */ }
  window.dispatchEvent(new Event('litchi-preference'));
}
