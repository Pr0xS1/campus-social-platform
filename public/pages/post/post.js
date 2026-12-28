import { bind, t } from '../../services/preferenceService.js';
import { createPostActions } from '../../components/post-card/post-card.js';
import { authorLink } from '../../utils/authorLink.js';
import { showToast } from '../../components/toast/toast.js';
import { getCurrentUser } from '../../services/sessionService.js';
import { deletePost, getPostDetail } from '../../services/postService.js';
import { createComments } from './comments.js';
import { createPostMedia } from '../../components/media/media.js';
import { formatDateTime, toDateTimeAttribute } from '../../utils/time.js';

function chatReturn(params) {
  const route = params.get('returnTo');
  return /^#\/message\?peer=[\w-]+(?:&from=(?:profile|requests))?$/.test(route) ? route : null;
}

function noticeReturn(params) {
  const route = params.get('returnTo');
  return /^#\/notification(?:\?type=(?:all|likes|comments))?$/.test(route) ? route : null;
}

function createHeading(params) {
  const from = params.get('from');
  const returnTo = params.get('returnTo');
  const heading = document.createElement('header');
  heading.className = 'subpage-heading';
  heading.innerHTML = `
    <a class="back-link" href="#/home" data-i18n-attr="aria-label:backHome">‹</a>
    <h1 data-i18n="post"></h1>`;
  if (history.state?.fromSearch) {
    const back = heading.querySelector('.back-link');
    back.href = '#/search';
    back.dataset.i18nAttr = 'aria-label:backToSearch';
    back.onclick = event => {
      event.preventDefault();
      history.back();
    };
  } else if (noticeReturn(params) || chatReturn(params)) {
    const back = heading.querySelector('.back-link');
    back.href = returnTo;
    back.dataset.i18nAttr = noticeReturn(params) ? 'aria-label:noticeBack' : 'aria-label:shareBack';
  } else if (returnTo && /^#\/(?:profile(?:\/(?:likes|comments|bookmarks))?|user)(?:\?|$)/.test(returnTo)) {
    const back = heading.querySelector('.back-link');
    back.href = returnTo;
    back.dataset.i18nAttr = 'aria-label:backToProfile';
  } else if (from === 'comments' || from === 'replies') {
    const back = heading.querySelector('.back-link');
    back.href = '#/profile/comments?type=' + (from === 'replies' ? 'reply' : 'post');
    back.dataset.i18nAttr = 'aria-label:backToComments';
  }
  return heading;
}

function createErrorState(params) {
  const empty = document.createElement('section');
  empty.className = 'empty-state';
  const title = document.createElement('h1');
  bind(title, 'missing');
  const text = document.createElement('p');
  bind(text, 'missingWhy');
  const back = document.createElement('a');
  back.className = 'button button--secondary';
  back.href = noticeReturn(params) || chatReturn(params) || '#/home';
  bind(back, noticeReturn(params) ? 'noticeBack' : chatReturn(params) ? 'shareBack' : 'backHome');
  empty.append(title, text, back);
  return empty;
}

// A single photo has no reserved aspect ratio until its preview arrives.
// Keep the initial comment or editor in view unless the reader has taken over.
function keepCommentPosition(media, section) {
  if (!media || media.classList.contains('media-grid')) return;
  const image = media.querySelector('img');
  if (!image || image.complete) return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const options = { signal: controller.signal, passive: true };
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'hashchange']) {
    window.addEventListener(type, stop, options);
  }
  function onReady() {
    stop();
    const target = document.activeElement;
    if (!section.contains(target)) return;
    const block = target.closest('.comment-form') ?? target;
    block.scrollIntoView({ block: block.offsetHeight > innerHeight * .65 ? 'start' : 'center' });
  }
  image.addEventListener('load', onReady, options);
  image.addEventListener('error', onReady, options);
}

function buildDetail(post, viewer, params) {
  const root = document.createElement('div');
  root.className = 'post-detail-body';
  root.dataset.postId = String(post.id);

  const panel = document.createElement('article');
  panel.className = 'note-detail-panel';

  const authorRow = document.createElement('header');
  authorRow.className = 'note-detail-author';
  const avatar = document.createElement('img');
  avatar.className = 'note-detail-avatar';
  avatar.src = post.author.avatarUrl;
  avatar.alt = '';
  const byline = document.createElement('div');
  byline.className = 'note-detail-byline';
  const authorName = document.createElement('strong');
  authorName.textContent = post.author.nickname;
  const metaRow = document.createElement('div');
  metaRow.className = 'note-detail-meta';
  const time = document.createElement('time');
  time.className = 'note-detail-time';
  const attribute = toDateTimeAttribute(post.createdAt);
  if (attribute) time.dateTime = attribute;
  bind(time, () => formatDateTime(post.createdAt) || post.timeLabel || '');
  metaRow.append(time);
  if (post.visibility === 'private') {
    const badge = document.createElement('span');
    badge.className = 'note-detail-private';
    bind(badge, 'private');
    metaRow.append(badge);
  }
  byline.append(authorName, metaRow);
  authorRow.append(authorLink(post.author, avatar, byline));

  if (viewer && viewer.id === post.author.id) {
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-post-button';
    bind(deleteButton, 'delete');
    bind(deleteButton, 'deleteLabel', {}, 'aria-label');
    deleteButton.addEventListener('click', async () => {
      if (deleteButton.dataset.pending === 'true') return;
      if (!window.confirm(t('confirmDelete'))) return;
      deleteButton.dataset.pending = 'true';
      deleteButton.disabled = true;
      bind(deleteButton, 'deleting');
      try {
        await deletePost(post.id);
        showToast('动态已删除');
        location.hash = noticeReturn(params) || chatReturn(params) || '#/home';
      } catch (error) {
        showToast(error?.message || '删除失败，请稍后重试', { type: 'error' });
        bind(deleteButton, 'delete');
        deleteButton.disabled = false;
      } finally {
        delete deleteButton.dataset.pending;
      }
    });
    const menu = document.createElement('details');
    menu.className = 'post-menu';
    const toggle = document.createElement('summary');
    toggle.textContent = '···';
    bind(toggle, 'postOptions', {}, 'aria-label');
    menu.append(toggle, deleteButton);
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        menu.open = false;
        toggle.focus();
      }
    });
    menu.addEventListener('focusout', event => {
      if (!menu.contains(event.relatedTarget)) menu.open = false;
    });
    root.addEventListener('click', event => {
      if (!menu.contains(event.target)) menu.open = false;
    });
    authorRow.append(menu);
  }
  panel.append(authorRow);

  if (post.content) {
    const text = document.createElement('p');
    text.className = 'note-detail-text';
    text.textContent = post.content;
    panel.append(text);
  }
  const media = createPostMedia(post, true);
  if (media) panel.append(media);

  const commentId = params.get('commentId');
  const anchor = commentId ? { commentId, rootId: params.get('rootId') } : null;
  const comments = createComments(post, viewer, root, anchor);
  panel.append(createPostActions(post, { onComment: () => comments.compose() }), comments.section);
  root.append(panel);
  const compose = params.get('compose') === '1';
  if (anchor || compose) keepCommentPosition(media, comments.section);
  if (!anchor && compose) {
    requestAnimationFrame(() => {
      if (root.isConnected) comments.compose();
    });
  }
  return root;
}

export async function postPage(params) {
  const page = document.createElement('div');
  page.className = 'subpage post-detail-page';
  page.append(createHeading(params));

  const postId = params.get('id');
  if (!postId) {
    page.append(createErrorState(params));
    return page;
  }

  const [viewer, post] = await Promise.all([getCurrentUser(), getPostDetail(postId)]);
  if (!post) {
    page.append(createErrorState(params));
    return page;
  }
  page.append(buildDetail(post, viewer, params));
  return page;
}
