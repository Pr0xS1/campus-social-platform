import { likePost, unlikePost } from '../../services/postService.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';
import { getNoteTheme, getNoteTitle } from '../../utils/note.js';
import { showToast } from '../toast/toast.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
const heartPath = 'M12 21C10 19.45 2 13.75 2 8.5A5.5 5.5 0 0 1 12 5.34A5.5 5.5 0 0 1 22 8.5C22 13.75 14 19.45 12 21Z';

function iconUrl(name) {
  return new URL(`../../logo/${name}.svg`, import.meta.url).href;
}

function detailHref(post) {
  return '#/post?id=' + encodeURIComponent(post.id);
}

function createHeartIcon() {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('heart-icon');
  const path = document.createElementNS(svgNamespace, 'path');
  path.setAttribute('d', heartPath);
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
  button.append(createHeartIcon(), count);

  function paint() {
    button.setAttribute('aria-pressed', String(liked));
    button.setAttribute('aria-label', liked ? `取消点赞，当前 ${likeCount} 个赞` : `点赞，当前 ${likeCount} 个赞`);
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

function appendCoverBadges(cover, post, imageCount = 0) {
  if (post.visibility === 'private') {
    const badge = document.createElement('span');
    badge.className = 'note-cover-badge note-cover-badge--private';
    badge.textContent = '仅自己可见';
    cover.append(badge);
  }
  if (imageCount > 1) {
    const count = document.createElement('span');
    count.className = 'note-cover-badge note-cover-badge--count';
    count.textContent = `1/${imageCount}`;
    cover.append(count);
  }
}

function attachImageFallback(image, cover, post) {
  image.addEventListener('error', () => {
    image.remove();
    cover.classList.add('note-cover--fallback');
    const fallback = document.createElement('span');
    fallback.className = 'note-cover-fallback';
    fallback.textContent = getNoteTitle(post.content) || '图片暂时无法显示';
    cover.prepend(fallback);
  }, { once: true });
}

function createTextCover(post) {
  const cover = document.createElement('a');
  cover.className = `note-cover note-cover--text note-cover--${getNoteTheme(post.id)}`;
  cover.href = detailHref(post);

  const kicker = document.createElement('span');
  kicker.className = 'note-text-kicker';
  kicker.textContent = 'Litchi · 校园笔记';
  const excerpt = document.createElement('p');
  excerpt.className = 'note-text-excerpt';
  excerpt.textContent = post.content.trim();
  cover.append(kicker, excerpt);
  if (post.visibility === 'private') cover.classList.add('note-cover--private');
  appendCoverBadges(cover, post);
  return cover;
}

function createMediaCover(post) {
  const images = post.imageUrls ?? [];
  const cover = document.createElement('a');
  cover.className = post.video && !images.length
    ? 'note-cover note-cover--media note-cover--video'
    : 'note-cover note-cover--media';
  cover.href = detailHref(post);
  cover.setAttribute('aria-label', `查看${post.author.nickname}发布的动态`);

  if (images.length) {
    const image = document.createElement('img');
    image.className = 'note-cover-image';
    image.src = images[0];
    image.alt = post.imageDescriptions?.[0] ?? `${post.author.nickname}发布的动态图片`;
    image.decoding = 'async';
    attachImageFallback(image, cover, post);
    cover.append(image);
    appendCoverBadges(cover, post, images.length);
  } else if (post.video) {
    const poster = document.createElement('img');
    poster.className = 'note-cover-image note-cover-video-poster';
    poster.src = post.video.poster;
    poster.alt = '视频封面：' + post.video.description;
    poster.decoding = 'async';
    attachImageFallback(poster, cover, post);
    const play = document.createElement('span');
    play.className = 'note-play';
    play.setAttribute('aria-hidden', 'true');
    const duration = document.createElement('span');
    duration.className = 'note-duration';
    duration.textContent = post.video.duration;
    cover.append(poster, play, duration);
    appendCoverBadges(cover, post);
  }
  return cover;
}

function createCommentLink(post) {
  const link = document.createElement('a');
  link.className = 'note-comment-button';
  link.href = detailHref(post);
  link.setAttribute('aria-label', `查看评论，共 ${Number(post.commentCount) || 0} 条`);
  const icon = document.createElement('img');
  icon.src = iconUrl('comment');
  icon.alt = '';
  icon.setAttribute('aria-hidden', 'true');
  const count = document.createElement('span');
  count.className = 'comment-count';
  count.textContent = String(Number(post.commentCount) || 0);
  link.append(icon, count);
  return link;
}

function createCardFooter(post, onLikeChange) {
  const footer = document.createElement('footer');
  footer.className = 'note-footer';

  const author = document.createElement('div');
  author.className = 'note-author';
  const avatar = document.createElement('img');
  avatar.className = 'note-avatar';
  avatar.src = post.author?.avatarUrl ?? '';
  avatar.alt = '';
  const meta = document.createElement('div');
  meta.className = 'note-author-meta';
  const name = document.createElement('span');
  name.className = 'note-author-name';
  name.textContent = post.author?.nickname ?? '未知用户';
  const time = document.createElement('time');
  time.className = 'note-time';
  const attribute = toDateTimeAttribute(post.createdAt);
  if (attribute) time.dateTime = attribute;
  time.textContent = post.createdAt ? formatRelativeTime(post.createdAt) : (post.timeLabel ?? '');
  const absolute = formatDateTime(post.createdAt);
  if (absolute) time.title = absolute;
  meta.append(name, time);
  author.append(avatar, meta);

  const actions = document.createElement('div');
  actions.className = 'note-actions';
  actions.append(createCommentLink(post), createLikeButton(post, { onChange: onLikeChange }));
  footer.append(author, actions);
  return footer;
}

export function createPostCard(post, { onLikeChange } = {}) {
  const card = document.createElement('article');
  card.className = 'note-card';
  if (post.id != null) card.dataset.postId = String(post.id);

  const images = post.imageUrls ?? [];
  const hasMedia = images.length > 0 || Boolean(post.video);
  if (hasMedia) {
    card.append(createMediaCover(post));
    const title = getNoteTitle(post.content);
    if (title) {
      const heading = document.createElement('h3');
      heading.className = 'note-title';
      const link = document.createElement('a');
      link.href = detailHref(post);
      link.textContent = title;
      heading.append(link);
      card.append(heading);
    }
  } else {
    card.append(createTextCover(post));
  }
  card.append(createCardFooter(post, onLikeChange));
  return card;
}

export function renderPosts(posts, options = {}) {
  const feed = document.createElement('section');
  feed.setAttribute('aria-label', '动态列表');
  if (!posts.length) {
    feed.className = 'note-grid note-grid--empty';
    const empty = document.createElement('p');
    empty.className = 'feed-empty';
    empty.textContent = options.emptyMessage ?? '这里还没有动态';
    feed.append(empty);
    return feed;
  }
  feed.className = 'note-grid';
  feed.append(...posts.map((post) => createPostCard(post, options)));
  return feed;
}
