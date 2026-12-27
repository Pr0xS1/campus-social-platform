import { bind } from '../services/preferenceService.js';

export function authorLink(author, ...children) {
  const link = document.createElement('a');
  link.className = 'author-link';
  link.href = '#/user?id=' + encodeURIComponent(author.id);
  bind(link, 'viewUser', { name: author.nickname }, 'aria-label');
  link.append(...children);
  return link;
}
