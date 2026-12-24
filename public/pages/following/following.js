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
  name.textContent = user.nickname;
  link.append(name);
  return link;
}

export async function followingPage(params) {
  const { users, selectedId, posts } = await getFollowingFeed(params.get('author'));
  const page = document.createDocumentFragment();
  const bar = document.createElement('div');
  bar.className = 'following-bar';
  bar.innerHTML = `
    <button type="button" aria-label="向左滚动" hidden>‹</button>
    <div class="authors" role="group" aria-label="筛选关注用户"></div>
    <button type="button" aria-label="向右滚动" hidden>›</button>`;
  const authors = bar.querySelector('.authors');
  const all = { id: null, nickname: '全部' };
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
