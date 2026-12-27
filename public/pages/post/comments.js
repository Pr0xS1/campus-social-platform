import { messageKey } from '../../services/messageService.js';
import { bind, feedback, t } from '../../services/preferenceService.js';
import { POST_LIMITS, addComment, deleteComment, getPostDetail } from '../../services/postService.js';
import { showToast } from '../../components/toast/toast.js';
import { authorLink } from '../../utils/authorLink.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';
import { groupThreads, resolveCommentAnchor, visibleReplies } from './commentThreads.js';

function element(tag, className, key) {
  const node = document.createElement(tag);
  node.className = className;
  if (key) bind(node, key);
  return node;
}

function nameLink(author) {
  const name = document.createElement('strong');
  name.textContent = author.nickname;
  return authorLink(author, name);
}

function commentRow(comment, parent, viewer, reply, askDelete) {
  const row = element('div', 'comment');
  row.dataset.commentId = comment.id;
  if (comment.deletedAt) {
    row.classList.add('comment-removed');
    row.append(element('span', 'comment-tombstone', 'deletedComment'));
    return row;
  }

  const avatar = element('img', 'comment-avatar');
  avatar.src = comment.author.avatarUrl;
  avatar.alt = '';
  const main = element('div', 'comment-main');
  const meta = element('div', 'comment-meta');
  meta.append(nameLink(comment.author));
  if (parent && (parent.deletedAt || comment.parentId !== comment.rootId)) {
    const arrow = element('span', 'reply-arrow');
    arrow.textContent = '▸';
    arrow.setAttribute('aria-hidden', 'true');
    meta.append(arrow, parent.deletedAt
      ? element('span', 'comment-tombstone', 'deletedComment')
      : nameLink(parent.author));
  }
  const content = element('button', 'comment-content');
  content.type = 'button';
  content.textContent = comment.content;
  content.onclick = () => reply(comment);

  const footer = element('div', 'comment-footer');
  const time = element('time', 'comment-time');
  time.dateTime = toDateTimeAttribute(comment.createdAt);
  bind(time, () => formatRelativeTime(comment.createdAt));
  bind(time, () => formatDateTime(comment.createdAt), {}, 'title');
  const action = element('button', 'comment-reply', 'reply');
  action.type = 'button';
  action.onclick = () => reply(comment);
  footer.append(time, action);
  main.append(meta, content, footer);
  row.append(authorLink(comment.author, avatar), main);
  if (viewer?.id === comment.author.id) {
    const more = element('button', 'comment-more');
    more.type = 'button';
    more.textContent = '···';
    more.setAttribute('aria-haspopup', 'dialog');
    bind(more, 'deleteComment', {}, 'aria-label');
    bind(more, 'deleteComment', {}, 'title');
    more.onclick = () => askDelete(comment);
    row.append(more);
  }
  return row;
}

function createEditor(viewer) {
  const form = element('form', 'comment-form');
  form.noValidate = true;
  form.innerHTML = `
    <img class="comment-avatar comment-form-avatar" alt="">
    <div class="comment-editor">
      <div class="reply-banner" hidden>
        <span role="status" id="reply-target"></span>
        <button type="button" class="cancel-reply" data-i18n-attr="aria-label:cancelReply">×</button>
      </div>
      <label class="visually-hidden" for="comment-content" data-i18n="commentText"></label>
      <textarea id="comment-content" class="comment-textarea" maxlength="${POST_LIMITS.commentMaxLength}"></textarea>
      <p class="form-error comment-error" role="alert"></p>
      <div class="comment-form-footer">
        <span class="comment-counter">0 / ${POST_LIMITS.commentMaxLength}</span>
        <button class="button button--primary comment-submit" type="submit"></button>
      </div>
    </div>`;
  form.querySelector('.comment-form-avatar').src = viewer.avatarUrl;
  return form;
}

function createDeleteDialog() {
  const dialog = element('dialog', 'comment-delete-dialog');
  dialog.setAttribute('aria-labelledby', 'delete-comment-title');
  dialog.setAttribute('aria-describedby', 'delete-comment-help');
  dialog.innerHTML = `
    <h3 id="delete-comment-title" data-i18n="confirmDeleteComment"></h3>
    <p id="delete-comment-help" data-i18n="deleteCommentHelp"></p>
    <form method="dialog">
      <button class="button button--secondary" value="cancel" data-i18n="cancel" autofocus></button>
      <button class="button button--primary" value="delete" data-i18n="deleteComment"></button>
    </form>`;
  return dialog;
}

function locateComment(section, anchor) {
  if (!section.isConnected) return;
  const item = [...section.querySelectorAll('[data-comment-id]')]
    .find(row => row.dataset.commentId === (anchor.id ?? anchor.rootId));
  if (anchor.deleted) showToast(anchor.id ? '该评论已删除' : '评论不存在或已删除', { duration: 2000 });
  if (!item) {
    section.querySelector('.comments-heading').scrollIntoView({ block: 'center' });
    return;
  }
  item.tabIndex = -1;
  item.focus({ preventScroll: true });
  item.scrollIntoView({ block: item.offsetHeight > innerHeight * .65 ? 'start' : 'center' });
  if (anchor.id && !anchor.deleted) {
    item.classList.add('comment-highlight');
    setTimeout(() => item.classList.remove('comment-highlight'), 2000);
  }
}

export function createComments(post, viewer, root, initialAnchor) {
  const section = element('section', 'comments note-comments');
  section.setAttribute('aria-labelledby', 'comments-title');
  section.innerHTML = `
    <div class="comments-heading">
      <h2 id="comments-title" data-i18n="comments"></h2>
      <span class="comment-total"><span data-comment-count></span><span data-i18n="commentUnit"></span></span>
    </div>
    <ol class="comment-list"></ol>
    <p class="comments-empty" data-i18n="emptyComments"></p>`;
  const list = section.querySelector('.comment-list');
  const empty = section.querySelector('.comments-empty');
  const expanded = new Set();
  const editor = viewer && createEditor(viewer);
  const input = editor?.querySelector('textarea');
  const submit = editor?.querySelector('.comment-submit');
  const error = editor?.querySelector('.comment-error');
  const dialog = viewer && createDeleteDialog();
  let target = null;
  let draft;
  let pending = false;

  function setTarget(comment) {
    target = comment;
    const banner = editor.querySelector('.reply-banner');
    banner.hidden = !target;
    if (target) {
      bind(banner.querySelector('span'), 'replyingTo', { name: target.author.nickname });
      input.setAttribute('aria-describedby', 'reply-target');
    } else {
      input.removeAttribute('aria-describedby');
    }
    bind(input, target ? 'replyHint' : 'commentHint', {}, 'placeholder');
    bind(submit, target ? 'sendReply' : 'submitComment');
    feedback(error);
    input.removeAttribute('aria-invalid');
  }

  function compose(comment = null) {
    if (!viewer) return showToast('登录后即可评论');
    if (pending) return;
    setTarget(comment);
    input.focus({ preventScroll: true });
    editor.scrollIntoView({ block: 'center' });
  }

  function render(requested) {
    const { threads, byId } = groupThreads(post.comments, post.deletedComments);
    if (requested) {
      const anchor = resolveCommentAnchor(byId, requested.commentId, requested.rootId);
      if (anchor.rootId) expanded.add(anchor.rootId);
      // 路由装载并重置滚动位置后，只在首次进入详情时定位。
      requestAnimationFrame(() => locateComment(section, anchor));
    }
    const row = comment => commentRow(comment, byId.get(comment.parentId), viewer, compose, askDelete);
    list.replaceChildren();
    for (const thread of threads) {
      const id = thread.root.id;
      const floor = element('li', 'comment-thread');
      floor.append(row(thread.root));
      list.append(floor);
      if (!thread.replies.length) continue;
      const replies = element('ol', 'comment-replies');
      replies.id = 'replies-' + id;
      floor.append(replies);
      const toggle = element('button', 'thread-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', replies.id);
      function paintReplies() {
        const open = expanded.has(id);
        const { items, extra } = visibleReplies(thread, byId, open);
        replies.replaceChildren(...items.map(comment => {
          const item = document.createElement('li');
          item.append(row(comment));
          return item;
        }));
        if (extra) {
          toggle.setAttribute('aria-expanded', String(open));
          bind(toggle, open ? 'collapseReplies' : extra === 1 ? 'expandOneReply' : 'expandReplies', { count: extra });
          floor.append(toggle);
        }
      }
      toggle.onclick = () => {
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        paintReplies();
        toggle.focus({ preventScroll: true });
        if (!expanded.has(id)) toggle.scrollIntoView({ block: 'nearest' });
      };
      paintReplies();
    }
    empty.hidden = post.comments.length !== 0;
    for (const count of root.querySelectorAll('[data-comment-count]')) count.textContent = post.commentCount;
    section.querySelector('[data-comment-count]').textContent = post.commentCount;
    if (target && !post.comments.some(item => item.id === target.id)) setTarget(null);
  }

  // 只刷新评论区，保留图库、点赞状态、展开的楼层及未提交的输入。
  async function sync() {
    try {
      const detail = await getPostDetail(post.id);
      if (!detail) {
        showToast('动态不存在或不可见', { type: 'error' });
        return;
      }
      post.comments = detail.comments;
      post.deletedComments = detail.deletedComments;
      post.commentCount = detail.commentCount;
    } catch {
      // 写入已成功时继续展示本地结果，避免用户误以为需要重新发送。
      showToast('评论列表更新失败，请刷新页面', { type: 'error' });
    }
    render();
  }

  function lock(value) {
    pending = value;
    input.readOnly = value;
    submit.disabled = value;
    editor.querySelector('.cancel-reply').disabled = value;
    editor.setAttribute('aria-busy', String(value));
  }

  function askDelete(comment) {
    if (pending) return;
    dialog.returnValue = '';
    dialog.onclose = async () => {
      if (dialog.returnValue !== 'delete' || !section.isConnected) return;
      lock(true);
      try {
        const result = await deleteComment(post.id, comment.id);
        post.comments = post.comments.filter(item => item.id !== comment.id);
        const { id, parentId, rootId, createdAt } = comment;
        post.deletedComments.push({ id, parentId, rootId, createdAt, deletedAt: result.deletedAt });
        post.commentCount = result.commentCount;
        showToast('评论已删除');
        await sync();
      } catch (err) {
        showToast(err.message, { type: 'error' });
        if (err.status === 404) await sync();
      } finally {
        lock(false);
      }
    };
    dialog.showModal();
  }

  function updateInput() {
    feedback(error);
    input.removeAttribute('aria-invalid');
    editor.querySelector('.comment-counter').textContent = `${input.value.length} / ${POST_LIMITS.commentMaxLength}`;
  }

  async function send(event) {
    event.preventDefault();
    if (pending) return;
    if (!input.value.trim()) {
      feedback(error, '评论内容不能为空');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    lock(true);
    feedback(error);
    bind(submit, 'sending');
    try {
      const content = input.value.trim();
      const parentId = target?.id ?? null;
      // 若服务器成功但响应丢失，同一条草稿再次提交时复用请求标识。
      if (draft?.content !== content || draft.parentId !== parentId) {
        draft = { content, parentId, id: messageKey() };
      }
      const { comment, commentCount } = await addComment(post.id, content, parentId, draft.id);
      draft = null;
      if (!post.comments.some(item => item.id === comment.id)) post.comments.push(comment);
      post.commentCount = commentCount;
      if (comment.rootId) expanded.add(comment.rootId);
      input.value = '';
      input.blur();
      updateInput();
      setTarget(null);
      showToast(comment.parentId ? '回复已发布' : '评论已发布');
      await sync();
      const added = [...list.querySelectorAll('[data-comment-id]')].find(row => row.dataset.commentId === comment.id);
      added?.scrollIntoView({ block: 'nearest' });
    } catch (err) {
      if (err.code === 'COMMENT_DELETED' || err.status === 404) {
        setTarget(null);
        await sync();
      }
      feedback(error, err.message || '评论发布失败，请稍后重试');
      input.setAttribute('aria-invalid', 'true');
    } finally {
      lock(false);
      bind(submit, target ? 'sendReply' : 'submitComment');
    }
  }

  if (editor) {
    section.append(editor, dialog);
    setTarget(null);
    input.oninput = updateInput;
    editor.onsubmit = send;
    editor.querySelector('.cancel-reply').onclick = () => compose();
    input.onkeydown = event => {
      if (event.key === 'Escape' && target && !event.isComposing) compose();
    };
  } else {
    const prompt = element('p', 'login-required comment-login');
    const login = element('a', '', 'goLogin');
    login.href = '#/login';
    prompt.append(element('span', '', 'loginComment'), login);
    section.append(prompt);
  }
  post.deletedComments ??= [];
  render(initialAnchor);
  return { section, compose };
}
