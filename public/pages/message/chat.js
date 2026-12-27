import { sharedPostCard } from '../../components/share/preview.js';
import { bind, language } from '../../services/preferenceService.js';
import { messageKey, refreshUnread } from '../../services/messageService.js';
import { formatDateTime } from '../../utils/time.js';

// 仅记住跳出前的定位信息。返回时重新校验原帖，不缓存旧卡片或私信正文。
let lastCard;

function bubble(item, mine) {
  const row = document.createElement('div');
  row.className = 'dm-line' + (mine ? ' dm-mine' : '');
  row.dataset.messageId = item.id;
  let content;
  if (item.kind === 'post') {
    content = sharedPostCard(item.post);
  } else {
    content = document.createElement('p');
    content.dir = 'auto';
    content.textContent = item.text;
  }
  const time = document.createElement('time');
  time.dateTime = item.createdAt;
  const date = new Date(item.createdAt);
  bind(time, () => date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(language(), { hour: '2-digit', minute: '2-digit' })
    : formatDateTime(date));
  bind(time, () => formatDateTime(date), {}, 'title');
  row.append(content, time);
  return row;
}

export function openChat({ root, title, signal, api, user, peer }) {
  const path = 'chats/' + encodeURIComponent(peer);
  root.classList.add('dm-chat');
  const profile = document.createElement('a');
  profile.className = 'dm-peer';
  profile.href = '#/user?id=' + encodeURIComponent(peer);
  profile.innerHTML = '<img alt=""><span></span>';
  const body = document.createElement('div');
  body.className = 'dm-body';
  body.innerHTML = `
    <div class="dm-scroll" tabindex="0" data-i18n-attr="aria-label:dmHistory">
      <button type="button" class="dm-more" data-i18n="dmOlder" hidden></button>
      <div class="dm-empty"><h2 data-i18n="loading"></h2></div>
      <div class="dm-lines" role="log" aria-live="polite"></div>
    </div>
    <button type="button" class="dm-jump" hidden data-i18n="dmNewMessages"></button>
    <div class="dm-status" role="status"></div>
    <div class="dm-notice" hidden>
      <p></p><div class="dm-actions">
        <button type="button" class="button button--secondary" data-action="ignore" data-i18n="dmIgnore"></button>
        <button type="button" class="button button--primary" data-action="accept" data-i18n="dmAccept"></button>
      </div>
    </div>
    <form class="dm-form" hidden>
      <div class="dm-compose">
        <textarea rows="1" data-i18n-attr="placeholder:dmCompose aria-label:dmCompose"></textarea>
        <small></small>
      </div>
      <button class="button button--primary" type="submit" data-i18n="dmSend"></button>
    </form>`;
  root.append(body);
  const el = selector => body.querySelector(selector);
  const scroll = el('.dm-scroll');
  const lines = el('.dm-lines');
  const older = el('.dm-more');
  const jump = el('.dm-jump');
  const status = el('.dm-status');
  const notice = el('.dm-notice');
  const form = el('form');
  const input = el('textarea');
  const submit = el('[type=submit]');
  const empty = el('.dm-empty');
  let restore = lastCard?.userId === user.id && lastCard.peer === peer && lastCard.hash === location.hash
    ? lastCard : null;
  lastCard = null;
  lines.addEventListener('click', event => {
    const link = event.target.closest('.dm-share');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const row = link.closest('.dm-line');
    lastCard = { userId: user.id, peer, hash: location.hash, messageId: Number(row.dataset.messageId),
      offset: row.getBoundingClientRect().top - scroll.getBoundingClientRect().top };
  });

  function invalidate(ids) {
    if (!ids?.length) return;
    const atEnd = bottom();
    const scrollTop = scroll.scrollTop;
    let shift = 0;
    for (const id of ids) {
      const link = lines.querySelector('[data-message-id="' + id + '"] .dm-share');
      if (!link) continue;
      const above = link.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().top;
      const height = scroll.scrollHeight;
      link.replaceWith(sharedPostCard(null));
      if (above) shift += scroll.scrollHeight - height;
    }
    scroll.scrollTop = atEnd ? scroll.scrollHeight : scrollTop + shift;
  }

  let state;
  let cursor;
  let latest = 0;
  let read = 0;
  let reading = false;
  let busy = false;
  let retryDraft;
  let loading = false;
  let version = 0;
  let initialized = false;
  let markPending = false;
  const bottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 42;

  function problem(key, retry) {
    if (signal.aborted) return;
    const text = document.createElement('span');
    bind(text, key);
    status.replaceChildren(text);
    status.dataset.problem = key;
    if (retry) {
      const button = document.createElement('button');
      bind(button, 'retry');
      button.onclick = retry;
      status.append(button);
    }
  }

  function clearStatus() {
    delete status.dataset.problem;
    status.replaceChildren();
  }

  function updateForm() {
    const length = [...input.value.trim()].length;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 116) + 'px';
    input.readOnly = busy;
    submit.disabled = busy || !length || length > 500;
    el('small').textContent = length >= 400 ? length + '/500' : '';
    input.setAttribute('aria-invalid', String(length > 500));
    for (const control of el('.dm-actions').children) control.disabled = busy;
    if (length > 500) problem('dmTooLong');
    else if (status.dataset.problem === 'dmTooLong') clearStatus();
  }

  function paint(chat) {
    state = chat.state;
    if (!profile.parentElement) title.replaceChildren(profile);
    profile.querySelector('img').src = chat.peer.avatarUrl;
    profile.querySelector('span').textContent = chat.peer.nickname;
    bind(title, 'dmWith', { name: chat.peer.nickname }, 'aria-label');
    const key = { waiting: 'dmWaiting', blocked: 'dmBlocked', request: 'dmRequestHint',
      ignored: 'dmIgnored', new: 'dmNewHint' }[state];
    notice.hidden = !key;
    if (key) bind(notice.querySelector('p'), key);
    if (state === 'direct' && ['dmWaiting', 'dmHandlingFailed'].includes(status.dataset.problem)) clearStatus();
    el('.dm-actions').hidden = !chat.canHandleRequest;
    el('[data-action=ignore]').hidden = state === 'ignored';
    form.hidden = !chat.canSendText;
    if (!latest) {
      const heading = empty.querySelector('h2');
      heading.removeAttribute('data-i18n');
      bind(heading, 'dmNew');
    }
    updateForm();
  }

  async function markVisible() {
    if (restore || signal.aborted || reading || document.hidden || !root.isConnected || !latest) return;
    // 只推进到视口中实际展示的对方消息，接收请求本身仍需显式处理。
    const viewport = scroll.getBoundingClientRect();
    let through = read;
    for (let row = lines.lastElementChild; row && Number(row.dataset.messageId) > read; row = row.previousElementSibling) {
      if (row.classList.contains('dm-mine')) continue;
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= viewport.bottom + 1 && rect.bottom > viewport.top) {
        through = Number(row.dataset.messageId);
        break;
      }
    }
    if (through <= read) return;
    reading = true;
    try {
      await api(path + '/read', 'PUT', { throughMessageId: through });
      read = through;
      if (!signal.aborted) refreshUnread();
    } catch { /* 下一次可见时重试 */ }
    finally { reading = false; }
  }

  function scheduleRead() {
    if (markPending) return;
    markPending = true;
    requestAnimationFrame(() => {
      markPending = false;
      markVisible();
    });
  }

  function toEnd() {
    scroll.scrollTop = scroll.scrollHeight;
    jump.hidden = true;
    scheduleRead();
  }
  jump.onclick = toEnd;

  async function earlier() {
    if (!cursor || older.disabled || signal.aborted) return;
    older.disabled = true;
    try {
      const data = await api(path + '/messages?before=' + cursor);
      if (signal.aborted) return;
      const height = scroll.scrollHeight;
      const top = scroll.scrollTop;
      lines.prepend(...data.items.map(item => bubble(item, item.senderId === user.id)));
      cursor = data.nextCursor;
      older.hidden = !cursor;
      scroll.scrollTop = top + scroll.scrollHeight - height;
      if (status.dataset.problem === 'listError') clearStatus();
    } catch { problem('listError', earlier); }
    finally { older.disabled = false; }
  }
  older.onclick = earlier;
  scroll.onscroll = () => {
    if (bottom()) jump.hidden = true;
    if (!restore && scroll.scrollTop < 20 && cursor && !bottom()) earlier();
    scheduleRead();
  };

  async function restorePosition() {
    if (!restore) return;
    while (!signal.aborted && cursor && cursor > restore.messageId) {
      const before = cursor;
      await earlier();
      if (cursor === before) break;
    }
    if (signal.aborted) return;
    const row = lines.querySelector('[data-message-id="' + restore.messageId + '"]');
    if (row) {
      scroll.scrollTop += row.getBoundingClientRect().top - scroll.getBoundingClientRect().top - restore.offset;
      if (!bottom()) jump.hidden = false;
    } else toEnd();
    restore = null;
  }

  async function sync(forceEnd = false) {
    if (loading || busy || signal.aborted || document.hidden) return;
    const current = ++version;
    loading = true;
    try {
      let data;
      do {
        const query = new URLSearchParams();
        if (latest) {
          query.set('after', latest);
          const firstCard = lines.querySelector('.dm-share');
          if (firstCard) query.set('refreshFrom', firstCard.closest('.dm-line').dataset.messageId);
        }
        data = await api(path + '/messages?' + query);
        if (current !== version || signal.aborted) return;
        invalidate(data.invalidated);
        const follow = !initialized || forceEnd || bottom();
        if (!initialized) {
          cursor = data.nextCursor;
          older.hidden = !cursor;
        }
        if (status.dataset.problem === 'dmOffline') clearStatus();
        if (data.chat.state === 'waiting' && status.dataset.problem === 'dmFailed' &&
            data.items.some(item => item.senderId === user.id && item.text === retryDraft?.text)) {
          // 首发已落库但响应中断，轮询确认后恢复等待状态。
          retryDraft = null;
          input.value = '';
          clearStatus();
        }
        paint(data.chat);
        if (data.items.length) {
          empty.hidden = true;
          lines.append(...data.items.map(item => bubble(item, item.senderId === user.id)));
          latest = data.items.at(-1).id;
          if (!restore) {
            if (follow) toEnd();
            else jump.hidden = false;
          }
        }
        if (!initialized) {
          initialized = true;
          await restorePosition();
          break;
        }
      } while (data.nextCursor);
      scheduleRead();
    } catch (error) {
      if (current !== version || signal.aborted) return;
      if ([400, 404].includes(error.status)) {
        empty.hidden = true;
        problem('dmUnavailable');
      } else if (!status.dataset.problem) problem('dmOffline', () => sync());
    } finally {
      if (current === version) loading = false;
    }
  }

  async function write(action) {
    if (busy || signal.aborted || !state) return;
    const sending = action === 'send';
    const text = input.value.trim();
    if (sending && (form.hidden || !text || [...text].length > 500)) return;
    if (sending && retryDraft?.text !== text) retryDraft = { kind: 'text', text, clientMessageId: messageKey() };
    // 正在返回的旧轮询不能覆盖本次提交后的权限。
    busy = true;
    version++;
    loading = false;
    clearStatus();
    updateForm();
    try {
      const result = sending
        ? await api(path + '/messages', 'POST', retryDraft)
        : await api(path + '/request', 'PUT', { action });
      if (signal.aborted) return;
      refreshUnread();
      if (action === 'ignore') {
        location.replace('#/message?box=requests');
        return;
      }
      if (sending) {
        retryDraft = null;
        input.value = '';
      }
      paint(sending ? result.chat : result);
      if (state === 'direct' && root.querySelector('.back-link').hash === '#/message?box=requests') {
        root.querySelector('.back-link').href = '#/message';
      }
      if (!form.hidden) input.focus({ preventScroll: true });
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 409 || error.status === 403) {
        problem(error.status === 409 ? 'dmWaiting' : 'dmHandlingFailed');
      } else {
        problem(sending ? 'dmFailed' : 'dmHandlingFailed', () => write(action));
      }
    } finally {
      busy = false;
      updateForm();
      sync(sending && !retryDraft);
    }
  }

  el('.dm-actions').onclick = event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action) write(action);
  };
  input.oninput = () => {
    if (status.dataset.problem === 'dmFailed') clearStatus();
    updateForm();
  };
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      write('send');
    }
  };
  form.onsubmit = event => {
    event.preventDefault();
    write('send');
  };
  window.addEventListener('dm-sync', () => sync(), { signal });
  sync();
}
