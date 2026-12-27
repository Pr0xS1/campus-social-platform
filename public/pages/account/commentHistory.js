import { mediaUrl } from '../../components/media/viewer.js';
import { bind, t } from '../../services/preferenceService.js';
import { getNoteTheme, getNoteTitle } from '../../utils/note.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';

export function splitCommentHistory(comments) {
  const groups = { post: [], reply: [] };
  for (const comment of comments) {
    groups[comment.parentId ? 'reply' : 'post'].push(comment);
  }
  return groups;
}

export function recordHref(comment, commentId) {
  const query = new URLSearchParams({ id: comment.post.id });
  if (commentId) {
    query.set('commentId', commentId);
    if (comment.rootId) query.set('rootId', comment.rootId);
  }
  query.set('from', comment.parentId ? 'replies' : 'comments');
  return '#/post?' + query;
}

function parentPreview(comment) {
  const parent = comment.replyTo;
  const link = document.createElement('a');
  link.className = 'profile-comment-parent';
  link.href = recordHref(comment, comment.parentId);
  bind(link, 'viewParentComment', {}, 'title');
  if (!parent?.author || parent.deletedAt) {
    bind(link, 'deletedComment');
    return link;
  }
  const author = document.createElement('span');
  author.className = 'parent-author';
  bind(author, 'replyingTo', { name: parent.author.nickname });
  const excerpt = document.createElement('span');
  excerpt.className = 'parent-excerpt';
  excerpt.textContent = parent.content;
  link.append(author, excerpt);
  return link;
}

export function createProfileCommentCard(comment, user) {
  const post = comment.post;
  const card = document.createElement('article');
  card.className = 'profile-comment-card';

  const header = document.createElement('header');
  header.className = 'profile-comment-head';
  const avatar = document.createElement('img');
  avatar.className = 'profile-comment-avatar';
  avatar.src = user.avatarUrl;
  avatar.alt = '';
  const name = document.createElement('strong');
  name.className = 'profile-comment-name';
  name.textContent = user.nickname;
  const time = document.createElement('time');
  time.className = 'profile-comment-time';
  const attribute = toDateTimeAttribute(comment.createdAt);
  if (attribute) time.dateTime = attribute;
  bind(time, () => formatRelativeTime(comment.createdAt));
  bind(time, () => formatDateTime(comment.createdAt), {}, 'title');
  header.append(avatar, name, time);

  const content = document.createElement('p');
  content.className = 'profile-comment-text';
  content.textContent = comment.content;

  const preview = document.createElement('a');
  preview.className = 'profile-comment-post';
  preview.href = recordHref(comment);
  bind(preview, 'viewOriginalPost', {}, 'title');
  let thumbnail;
  if (post.imageUrls?.length) {
    thumbnail = document.createElement('img');
    thumbnail.className = 'profile-comment-thumb';
    thumbnail.src = mediaUrl(post.imageUrls[0], 'thumb');
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
  } else {
    thumbnail = document.createElement('span');
    thumbnail.className = 'profile-comment-thumb profile-comment-thumb--text note-cover--' + getNoteTheme(post.id);
    thumbnail.textContent = '“';
    thumbnail.setAttribute('aria-hidden', 'true');
  }
  const info = document.createElement('span');
  info.className = 'profile-comment-post-info';
  const label = document.createElement('span');
  label.className = 'profile-comment-post-label';
  bind(label, () => t('postBy', { name: post.author?.nickname ?? t('student') }));
  const title = document.createElement('strong');
  title.className = 'profile-comment-post-title';
  const noteTitle = getNoteTitle(post.content);
  if (noteTitle) title.textContent = noteTitle;
  else bind(title, 'photoPost');
  info.append(label, title);
  preview.append(thumbnail, info);

  card.dataset.commentId = comment.id;
  const record = document.createElement('a');
  record.className = 'profile-comment-link';
  record.href = recordHref(comment, comment.id);
  const action = document.createElement('span');
  action.className = 'profile-comment-action';
  bind(action, comment.parentId ? 'viewConversation' : 'viewMyComment');
  header.append(action);
  record.append(header, content);
  card.append(record);
  if (comment.parentId) card.append(parentPreview(comment));
  card.append(preview);
  return card;
}

export function commentFilters(counts, type, onSelect) {
  const filters = document.createElement('div');
  filters.className = 'comment-filters';
  filters.setAttribute('role', 'group');
  bind(filters, 'commentCategories', {}, 'aria-label');
  for (const key of ['post', 'reply']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.type = key;
    button.setAttribute('aria-pressed', String(key === type));
    const label = document.createElement('span');
    bind(label, key === 'post' ? 'postComments' : 'commentReplies');
    const count = document.createElement('span');
    count.className = 'filter-count';
    count.textContent = String(key === 'reply' ? counts.replies : counts.comments - counts.replies);
    button.append(label, count);
    button.onclick = () => { if (key !== type) onSelect(key); };
    filters.append(button);
  }
  return filters;
}
