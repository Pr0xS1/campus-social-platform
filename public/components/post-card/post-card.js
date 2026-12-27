import { openShareDialog } from '../share/share.js';
import { createPostMedia } from '../media/media.js';
import { bind, t } from '../../services/preferenceService.js';
import { likePost, unlikePost, setBookmark } from '../../services/postService.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';
import { showToast } from '../toast/toast.js';
import { authorLink } from '../../utils/authorLink.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
const heartPath = 'M12 21C10 19.45 2 13.75 2 8.5A5.5 5.5 0 0 1 12 5.34A5.5 5.5 0 0 1 22 8.5C22 13.75 14 19.45 12 21Z';

function iconUrl(name) {
  return new URL(`../../logo/${name}.svg`, import.meta.url).href;
}

function detailHref(post) {
  return '#/post?id=' + encodeURIComponent(post.id);
}

function actionIcon(iconClass, shape) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(iconClass);
  const path = document.createElementNS(svgNamespace, 'path');
  path.setAttribute('d', shape);
  svg.append(path);
  return svg;
}

export function createLikeButton(post, { variant = 'card', onChange } = {}) {
  let liked = Boolean(post.likedByMe);
  let likeCount = Number(post.likeCount) || 0;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = variant === 'detail' ? 'like-button like-button--detail' : 'like-button';
  button.setAttribute('aria-pressed', String(liked));

  const count = document.createElement('span');
  count.className = 'like-count';
  button.append(actionIcon('heart-icon', heartPath), count);

  function paint() {
    button.setAttribute('aria-pressed', String(liked));
    bind(button, liked ? 'unlike' : 'like', { count: likeCount }, 'aria-label');
    count.textContent = String(likeCount);
  }

  button.addEventListener('click', async () => {
    if (button.dataset.pending === 'true') return;
    button.dataset.pending = 'true';
    button.disabled = true;
    try {
      const state = liked ? await unlikePost(post.id) : await likePost(post.id);
      liked = state.likedByMe;
      likeCount = state.likeCount;
      post.likedByMe = liked;
      post.likeCount = likeCount;
      paint();
      onChange?.({ post, liked, likeCount });
    } catch (error) {
      const fallback = error?.code === 'UNAUTHORIZED' ? '请先登录后再点赞' : '点赞失败，请稍后重试';
      showToast(error?.code === 'NOT_FOUND' ? error.message : fallback, { type: 'error' });
    } finally {
      delete button.dataset.pending;
      button.disabled = false;
    }
  });

  paint();
  return button;
}

function createHeader(post) {
  const header = document.createElement('header');
  const avatar = document.createElement('img');
  avatar.className = 'note-avatar';
  avatar.src = post.author.avatarUrl || iconUrl('litchi');
  avatar.alt = '';
  const name = document.createElement('strong');
  name.className = 'note-author-name';
  if (post.author.nickname) name.textContent = post.author.nickname;
  else bind(name, 'unknown');
  const author = authorLink(post.author, avatar, name);

  const time = document.createElement('time');
  time.className = 'note-time';
  const attribute = toDateTimeAttribute(post.createdAt);
  if (attribute) time.dateTime = attribute;
  bind(time, () => post.createdAt ? formatRelativeTime(post.createdAt) : (post.timeLabel ?? ''));
  if (post.createdAt) bind(time, () => formatDateTime(post.createdAt), {}, 'title');
  header.append(author, time);

  if (post.visibility === 'private') {
    const badge = document.createElement('span');
    badge.className = 'visibility-badge';
    bind(badge, 'private');
    header.append(badge);
  }
  return header;
}

function createBody(post) {
  const body = document.createElement('a');
  body.className = 'post-body';
  body.href = detailHref(post);
  if (post.content) {
    const content = document.createElement('p');
    content.className = 'post-content';
    content.textContent = post.content;
    body.append(content);
  } else {
    bind(body, 'viewPost', { name: post.author.nickname }, 'aria-label');
  }

  return body;
}

function createCommentLink(post, onComment) {
  const link = document.createElement(onComment ? 'button' : 'a');
  link.className = 'note-comment-button';
  if (onComment) {
    link.type = 'button';
    link.classList.add('comment-jump-button');
    link.addEventListener('click', onComment);
    bind(link, 'comment', {}, 'aria-label');
  } else {
    link.href = detailHref(post) + '&compose=1';
    bind(link, 'viewComments', { count: Number(post.commentCount) || 0 }, 'aria-label');
  }
  const icon = document.createElement('img');
  icon.src = iconUrl('comment');
  icon.alt = '';
  icon.setAttribute('aria-hidden', 'true');
  const count = document.createElement('span');
  count.className = 'comment-count';
  count.dataset.commentCount = '';
  count.textContent = String(Number(post.commentCount) || 0);
  link.append(icon, count);
  return link;
}

function createBookmarkButton(post, onChange) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'bookmark-button';
  button.append(actionIcon('bookmark-icon', 'M5 21V5.5A2.5 2.5 0 0 1 7.5 3h9A2.5 2.5 0 0 1 19 5.5V21l-7-4.5Z'));
  function paint() {
    const label = post.bookmarkedByMe ? 'unbookmark' : 'bookmark';
    button.setAttribute('aria-pressed', String(Boolean(post.bookmarkedByMe)));
    bind(button, label, {}, 'aria-label');
    bind(button, label, {}, 'title');
  }
  paint();
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const { bookmarkedByMe } = await setBookmark(post.id, !post.bookmarkedByMe);
      if (!button.isConnected) return;
      post.bookmarkedByMe = bookmarkedByMe;
      paint();
      showToast(bookmarkedByMe ? '已收藏' : '已取消收藏', {
        action: bookmarkedByMe ? { href: '#/profile/bookmarks', label: 'viewBookmarks' } : null,
      });
      onChange?.({ post, bookmarkedByMe });
    } catch (error) {
      if (!button.isConnected) return;
      if (error.status === 401) {
        showToast('请先登录后再收藏', {
          action: { href: '#/login?returnTo=' + encodeURIComponent(location.hash), label: 'goLogin' },
        });
      } else {
        showToast(error.status === 404 ? error.message : '收藏操作失败，请稍后重试', { type: 'error' });
      }
    } finally {
      button.disabled = false;
    }
  };
  return button;
}

function createShareButton(post) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'share-button';
  const enabled = post.visibility === 'public';
  const label = enabled ? 'sharePost' : 'sharePrivate';
  bind(button, label, {}, 'title');
  bind(button, label, {}, 'aria-label');
  const icon = document.createElement('img');
  icon.src = iconUrl('share');
  icon.alt = '';
  button.append(icon);
  if (enabled) {
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => openShareDialog(post, button);
  } else {
    // 保留焦点和点击提示，让触屏用户也能看到禁用原因。
    button.setAttribute('aria-disabled', 'true');
    button.onclick = () => showToast(() => t('sharePrivate'));
  }
  return button;
}

export function createPostActions(post, { onLikeChange, onBookmarkChange, onComment } = {}) {
  const actions = document.createElement('footer');
  actions.className = 'post-actions';
  actions.append(
    createLikeButton(post, { onChange: onLikeChange }),
    createCommentLink(post, onComment),
    createBookmarkButton(post, onBookmarkChange),
    createShareButton(post),
  );
  return actions;
}

export function createPostCard(post, options = {}) {
  const card = document.createElement('article');
  card.className = 'note-card';
  card.dataset.postId = post.id;
  card.append(createHeader(post), createBody(post));
  const media = createPostMedia(post);
  if (media) card.append(media);
  card.append(createPostActions(post, options));
  card.addEventListener('click', event => {
    if (event.target.closest('a, button') || window.getSelection()?.toString()) return;
    location.hash = card.querySelector('.post-body').hash;
  });
  return card;
}

export function renderPosts(posts, options = {}) {
  const feed = document.createElement('section');
  feed.className = 'post-feed';
  bind(feed, 'feed', {}, 'aria-label');
  if (!posts.length) {
    const empty = document.createElement('p');
    empty.className = 'feed-empty';
    bind(empty, options.emptyMessage ?? 'emptyFeed');
    feed.append(empty);
    return feed;
  }
  feed.append(...posts.map((post) => createPostCard(post, options)));
  return feed;
}
