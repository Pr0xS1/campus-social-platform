import { bind } from '../../services/preferenceService.js';
import { getFollowingFeed } from '../../services/feedService.js';
import { renderPosts } from '../../components/post-card/post-card.js';

function authorLink(user, selectedId) {
  const link = document.createElement('a');
  link.href = '#/following';
  if (user.id === selectedId) link.setAttribute('aria-current', 'true');

  if (user.id === null) {
    link.innerHTML = '<span class="all-icon" aria-hidden="true"></span>';
  } else {
    link.href += '?author=' + encodeURIComponent(user.id);
    const avatar = document.createElement('img');
    avatar.src = user.avatarUrl;
    avatar.alt = '';
    link.append(avatar);
  }

  const name = document.createElement('span');
  name.className = 'nickname';
  if (user.id === null) bind(name, 'all');
  else name.textContent = user.nickname;
  link.append(name);
  return link;
}

export async function followingPage(params) {
  const { users, selectedId, posts, signedIn } = await getFollowingFeed(params.get('author'));
  const page = document.createDocumentFragment();
  if (!signedIn || !users.length) {
    const prompt = document.createElement('p');
    prompt.className = 'login-required';
    prompt.innerHTML = signedIn
      ? '<span data-i18n="emptyFollowing"></span><a href="#/home" data-i18n="explore"></a>'
      : '<span data-i18n="loginFollowing"></span><a href="#/login" data-i18n="goLogin"></a>';
    page.append(prompt);
    return page;
  }
  const bar = document.createElement('div');
  bar.className = 'following-bar';
  bar.innerHTML = `
    <button type="button" data-i18n-attr="aria-label:left" hidden>‹</button>
    <div class="authors" role="group" data-i18n-attr="aria-label:filterAuthor"></div>
    <button type="button" data-i18n-attr="aria-label:right" hidden>›</button>`;
  const authors = bar.querySelector('.authors');
  const all = { id: null };
  authors.append(...[all, ...users].map(user => authorLink(user, selectedId)));
  page.append(bar, renderPosts(posts));

  const [prev, next] = bar.querySelectorAll('button');
  prev.onclick = () => authors.scrollBy({ left: -authors.clientWidth, behavior: 'smooth' });
  next.onclick = () => authors.scrollBy({ left: authors.clientWidth, behavior: 'smooth' });
  function updateArrows() {
    prev.hidden = authors.scrollLeft < 1;
    next.hidden = authors.scrollLeft + authors.clientWidth >= authors.scrollWidth - 1;
  }
  authors.addEventListener('scroll', updateArrows);
  new ResizeObserver(updateArrows).observe(authors);
  requestAnimationFrame(() => {
    authors.querySelector('[aria-current]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  return page;
}
