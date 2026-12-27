import { bind, localize, t } from '../../services/preferenceService.js';
import { getCurrentUser } from '../../services/sessionService.js';
import { messageClient, messageKey, refreshUnread } from '../../services/messageService.js';
import { showToast } from '../toast/toast.js';
import { sharePreview } from './preview.js';

function targetRow(person) {
  const row = document.createElement('label');
  row.className = 'share-person';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'recipient';
  input.value = person.id;
  const avatar = document.createElement('img');
  avatar.src = person.avatarUrl;
  avatar.alt = '';
  const name = document.createElement('span');
  name.textContent = person.nickname;
  row.append(avatar, name, input);
  return row;
}

export function openShareDialog(post, trigger) {
  if (post.visibility !== 'public' || document.querySelector('.share-dialog[open]')) return;
  const controller = new AbortController();
  const { signal } = controller;
  const dialog = document.createElement('dialog');
  dialog.className = 'share-dialog';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `<header>
      <h2 id="share-title" data-i18n="sharePost"></h2>
      <button type="button" class="share-close" data-i18n-attr="aria-label:close" autofocus>×</button>
    </header>
    <h3 id="recipient-label" data-i18n="shareChoose"></h3>
    <div class="share-scroll">
      <div role="radiogroup" aria-labelledby="recipient-label" class="share-people"></div>
      <div class="share-status" role="status"></div>
    </div>
    <div class="share-error" role="alert"></div>
    <footer>
      <button class="button button--secondary" data-i18n="cancel"></button>
      <button class="button button--primary" disabled></button>
    </footer>`;
  const find = selector => dialog.querySelector(selector);
  find('header').after(sharePreview({
    author: post.author.nickname, excerpt: post.content, thumbnail: post.imageUrls?.[0],
  }));
  const people = find('.share-people');
  const status = find('.share-status');
  const error = find('.share-error');
  const submit = find('.button--primary');
  const cancel = find('.button--secondary');
  const targets = new Map();
  const keys = new Map();
  let api;
  let cursor;
  let loading = false;
  let sending = false;
  let selected;

  function update() {
    bind(submit, sending ? 'shareSending' : 'dmSend');
    submit.disabled = sending || !selected || loading;
    cancel.disabled = find('.share-close').disabled = sending;
    people.inert = sending;
  }

  function dismiss() {
    controller.abort();
    dialog.close();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function promptLogin() {
    dismiss();
    showToast(() => t('shareSignIn'), {
      action: { href: '#/login?returnTo=' + encodeURIComponent(location.hash), label: 'goLogin' },
    });
  }

  function loadButton(label) {
    const button = document.createElement('button');
    bind(button, label);
    button.onclick = load;
    status.append(button);
  }

  async function load() {
    if (loading || sending || signal.aborted) return;
    loading = true;
    update();
    const notice = document.createElement('span');
    bind(notice, 'loading');
    status.replaceChildren(notice);
    try {
      if (!api) {
        const me = await getCurrentUser();
        if (signal.aborted) return;
        if (!me) return promptLogin();
        api = messageClient(me.id, signal);
      }
      const data = await api('share-targets' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      if (signal.aborted) return;
      for (const person of data.items) {
        if (targets.has(person.id)) continue;
        targets.set(person.id, person);
        people.append(targetRow(person));
      }
      cursor = data.nextCursor;
      if (!targets.size) bind(notice, 'shareEmpty');
      else notice.remove();
      if (cursor) loadButton('loadMore');
    } catch {
      if (signal.aborted) return;
      bind(notice, 'listError');
      loadButton('retry');
    } finally {
      loading = false;
      update();
    }
  }

  people.onchange = event => {
    selected = targets.get(event.target.value);
    error.replaceChildren();
    update();
  };
  submit.onclick = async () => {
    if (!selected || sending || loading) return;
    const { id, nickname } = selected;
    // 即使第一次请求已落库、响应却丢失，也只会写入一条消息。
    if (!keys.has(id)) keys.set(id, messageKey());
    sending = true;
    error.replaceChildren();
    update();
    try {
      await api('chats/' + encodeURIComponent(id) + '/messages', 'POST', {
        kind: 'post', postId: post.id, clientMessageId: keys.get(id),
      });
      if (signal.aborted) return;
      dismiss();
      refreshUnread();
      showToast(() => t('shareSent', { name: nickname }), {
        action: { href: '#/message?peer=' + encodeURIComponent(id), label: 'shareView' },
      });
    } catch (ex) {
      if (signal.aborted) return;
      sending = false;
      if (ex.code === 'POST_UNAVAILABLE') {
        dismiss();
        showToast(() => t('shareUnavailable'), { type: 'error' });
        return;
      }
      if (ex.status === 403 || ex.status === 404) {
        targets.clear();
        people.replaceChildren();
        selected = cursor = null;
        load();
      }
      const hint = document.createElement('span');
      bind(hint, selected ? 'shareRetry' : 'shareChanged');
      error.append(hint);
      update();
    }
  };
  cancel.onclick = find('.share-close').onclick = dismiss;
  dialog.oncancel = event => {
    event.preventDefault();
    if (!sending) dismiss();
  };
  dialog.onclick = event => {
    if (event.target !== dialog || sending) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dismiss();
  };
  window.addEventListener('hashchange', dismiss, { signal });
  window.addEventListener('litchi-session', dismiss, { signal });
  document.body.append(dialog);
  localize(dialog);
  dialog.showModal();
  load();
}
