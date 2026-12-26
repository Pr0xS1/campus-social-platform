import { likePost, unlikePost } from '../../services/postService.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';
import { showToast } from '../toast/toast.js';

const staticActions = [
  ['bookmark', '收藏', 'bookmarkCount'],
  ['share', '转发', 'shareCount'],
];

function iconUrl(name) {
  return new URL(`../../logo/${name}.svg`, import.meta.url).href;
}

function detailHref(post) {
  return '#/post?id=' + encodeURIComponent(post.id);
}

function createTime(post, detailed) {
  const time = document.createElement('time');
  time.className = 'time';
  const attribute = toDateTimeAttribute(post.createdAt);
  if (attribute) time.dateTime = attribute;
  const absolute = formatDateTime(post.createdAt);
  time.textContent = detailed
    ? (absolute || post.timeLabel || '')
    : (post.createdAt ? formatRelativeTime(post.createdAt) : (post.timeLabel || ''));
  if (absolute) time.title = absolute;
  return time;
}

function createBody(post, detailed) {
  const body = document.createElement(detailed ? 'div' : 'a');
  body.className = detailed ? 'post-body' : 'post-body post-body-link';
  if (!detailed) body.href = detailHref(post);

  const content = document.createElement('p');
  content.className = 'content';
  content.textContent = post.content;
  body.append(content);

  (post.imageUrls ?? []).forEach((url, index) => {
    const photo = document.createElement('img');
    photo.className = 'media';
    photo.src = url;
    photo.alt = post.imageDescriptions?.[index] ?? '动态配图';
    body.append(photo);
  });

  if (post.video) {
    const preview = document.createElement('div');
    preview.className = 'video';
    preview.innerHTML = '<img class="media"><span class="duration"></span>';
    const poster = preview.querySelector('img');
    poster.src = post.video.poster;
    poster.alt = '视频封面：' + post.video.description;
    preview.querySelector('.duration').textContent = post.video.duration;
    body.append(preview);
  }
  return body;
}

function createLikeButton(post) {
  let liked = Boolean(post.likedByMe);
  let likeCount = Number(post.likeCount) || 0;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'post-action like-button';
  button.setAttribute('aria-pressed', String(liked));

  const icon = document.createElement('img');
  icon.src = iconUrl('like');
  icon.alt = '';
  icon.setAttribute('aria-hidden', 'true');
  const count = document.createElement('span');
  count.className = 'action-count';
  count.textContent = String(likeCount);
  button.append(icon, count);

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

function createCommentAction(post, detailed, onCommentRequest) {
  const control = document.createElement(detailed ? 'button' : 'a');
  control.className = 'post-action comment-action';
  if (detailed) {
    control.type = 'button';
    control.title = '写评论';
    control.addEventListener('click', () => onCommentRequest?.());
  } else {
    control.href = detailHref(post);
    control.title = '查看评论';
  }

  const icon = document.createElement('img');
  icon.src = iconUrl('comment');
  icon.alt = '';
  icon.setAttribute('aria-hidden', 'true');
  const count = document.createElement('span');
  count.className = 'action-count';
  count.dataset.commentCount = '';
  count.textContent = String(Number(post.commentCount) || 0);
  const suffix = document.createElement('span');
  suffix.className = 'visually-hidden';
  suffix.textContent = '条评论';
  control.append(icon, count, suffix);
  return control;
}

export function createPostCard(post, { detailed = false, onCommentRequest } = {}) {
  const card = document.createElement('article');
  card.className = detailed ? 'post post--detail' : 'post';
  if (post.id != null) card.dataset.postId = String(post.id);

  const header = document.createElement('header');
  const avatar = document.createElement('img');
  avatar.className = 'avatar';
  avatar.src = post.author?.avatarUrl ?? '';
  avatar.alt = '';
  const authorName = document.createElement('strong');
  authorName.textContent = post.author?.nickname ?? '未知用户';
  const time = createTime(post, detailed);
  header.append(avatar, authorName, time);
  if (post.visibility === 'private') {
    const badge = document.createElement('span');
    badge.className = 'visibility-badge';
    badge.textContent = '仅自己可见';
    header.append(badge);
  }

  const footer = document.createElement('footer');
  footer.className = 'post-actions';
  const likeButton = createLikeButton(post);
  const commentAction = createCommentAction(post, detailed, onCommentRequest);
  footer.append(likeButton, commentAction);

  for (const [icon, label, field] of staticActions) {
    const stat = document.createElement('span');
    stat.className = 'post-action post-action--static';
    stat.title = `${label}功能暂未开放`;
    const image = document.createElement('img');
    image.src = iconUrl(icon);
    image.alt = label;
    stat.append(image, String(Number(post[field]) || 0));
    footer.append(stat);
  }

  card.append(header, createBody(post, detailed), footer);
  return card;
}

export function renderPosts(posts, options = {}) {
  const feed = document.createElement('section');
  feed.setAttribute('aria-label', '动态列表');
  if (!posts.length) {
    const empty = document.createElement('p');
    empty.className = 'feed-empty';
    empty.textContent = options.emptyMessage ?? '这里还没有动态';
    feed.append(empty);
    return feed;
  }
  feed.append(...posts.map((post) => createPostCard(post, options)));
  return feed;
}
