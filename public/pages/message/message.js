import { bind, t } from '../../services/preferenceService.js';
import { getCurrentUser } from '../../services/sessionService.js';
import { messageClient, refreshUnread } from '../../services/messageService.js';
import { formatRelativeTime, formatDateTime } from '../../utils/time.js';
import { openChat } from './chat.js';

const inbox = '#/message';
const requests = '#/message?box=requests';
let returnPosition;

export async function messagePage(params, signal) {
  const root = document.createElement('section');
  root.className = 'subpage dm-page';
  const hash = location.hash;
  const user = await getCurrentUser();
  if (signal.aborted) return root;
  if (!user) {
    location.replace('#/login?returnTo=' + encodeURIComponent(hash));
    return root;
  }
  window.addEventListener('litchi-session', () => {
    root.replaceChildren();
    returnPosition = null;
    location.replace('#/home');
  }, { signal });
  const api = messageClient(user.id, signal);
  const peer = params.get('peer');
  const from = params.get('from');
  const isRequestBox = params.get('box') === 'requests';
  root.innerHTML = `<header class="subpage-heading">
    <a class="back-link" data-i18n-attr="aria-label:back">‹</a><h1></h1>
  </header>`;
  const back = root.querySelector('.back-link');
  const title = root.querySelector('h1');
  bind(title, isRequestBox ? 'dmRequests' : 'message');
  if (peer) {
    back.href = from === 'requests' ? requests : from === 'profile' ? '#/user?id=' + encodeURIComponent(peer) : inbox;
    if (!/^[\w-]+$/.test(peer) || peer === user.id) {
      location.replace(inbox);
      return root;
    }
    openChat({ root, title, signal, api, user, peer });
  } else {
    back.href = isRequestBox ? inbox : '#/home';
    openList(root, api, signal, user.id, isRequestBox);
  }
  refreshUnread();
  return root;
}

function renderRow(item, viewerId, requestBox) {
  const { peer, lastMessage: message, state, unread } = item;
  const link = document.createElement('a');
  link.className = 'dm-row';
  link.href = '#/message?peer=' + encodeURIComponent(peer.id) + (requestBox ? '&from=requests' : '');
  link.innerHTML = `<img alt=""><div class="dm-summary"><strong></strong><p dir="auto"></p></div>
    <div class="dm-meta"><time></time><b class="dm-badge"></b></div>`;
  link.querySelector('img').src = peer.avatarUrl;
  link.querySelector('strong').textContent = peer.nickname;
  bind(link.querySelector('p'), () => {
    const text = message.kind === 'post' ? t('dmShared') : message.text;
    const prefix = state === 'waiting' ? t('dmWaitingShort') + ' · ' : '';
    return prefix + (message.senderId === viewerId ? t('dmMe', { text }) : text);
  });
  const time = link.querySelector('time');
  time.dateTime = message.createdAt;
  bind(time, () => formatRelativeTime(message.createdAt));
  bind(time, () => formatDateTime(message.createdAt), {}, 'title');
  const badge = link.querySelector('b');
  badge.hidden = !unread;
  badge.textContent = unread > 99 ? '99+' : String(unread);
  if (unread) link.classList.add('dm-unread');
  return link;
}

function openList(root, api, signal, viewerId, requestBox) {
  const box = requestBox ? 'requests' : 'inbox';
  const restore = returnPosition?.user === viewerId && returnPosition.box === box ? returnPosition : null;
  returnPosition = null;
  let pages = restore?.pages ?? 1;
  let loaded = false;
  let busy = false;
  let previous;
  if (!requestBox) {
    const link = document.createElement('a');
    link.href = requests;
    link.className = 'dm-row dm-request-link';
    link.innerHTML = `<div class="dm-icon"><svg aria-hidden="true" viewBox="0 0 24 24">
      <rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg></div>
      <div class="dm-summary"><strong data-i18n="dmRequests"></strong><p data-i18n="dmRequestsBody"></p></div>
      <b class="dm-badge" hidden></b><i aria-hidden="true">›</i>`;
    root.append(link);
    window.addEventListener('dm-counts', ({ detail }) => {
      if (detail.userId !== viewerId) return;
      const badge = link.querySelector('b');
      badge.hidden = !detail.requests;
      badge.textContent = String(detail.requests);
    }, { signal });
  }
  const list = document.createElement('div');
  list.className = 'dm-list';
  const more = document.createElement('button');
  more.className = 'dm-more';
  more.hidden = true;
  bind(more, 'loadMore');
  const status = document.createElement('div');
  status.className = 'dm-status';
  status.setAttribute('role', 'status');
  root.append(list, more, status);
  bind(list, requestBox ? 'dmRequests' : 'dmInbox', {}, 'aria-label');
  list.addEventListener('click', () => {
    returnPosition = { user: viewerId, box, pages, y: window.scrollY };
  });

  async function update(wanted = pages) {
    if (busy || signal.aborted) return;
    busy = true;
    more.disabled = true;
    if (!loaded) status.textContent = t('loading');
    try {
      let cursor;
      const items = new Map();
      let n = 0;
      do {
        const data = await api('conversations?box=' + box + (cursor ? '&cursor=' + cursor : ''));
        for (const entry of data.items) items.set(entry.peer.id, entry);
        cursor = data.nextCursor;
      } while (++n < wanted && cursor);
      if (signal.aborted) return;
      pages = n;
      const rows = [...items.values()];
      const revision = JSON.stringify(rows);
      if (revision === previous) {
        for (const time of list.querySelectorAll('time')) time.textContent = formatRelativeTime(time.dateTime);
      } else {
        list.replaceChildren(...rows.map(row => renderRow(row, viewerId, requestBox)));
        if (!rows.length) {
          const empty = document.createElement('div');
          empty.className = 'dm-empty';
          empty.innerHTML = `<img src="/logo/message.svg" alt=""><h2></h2><p></p>`;
          bind(empty.querySelector('h2'), requestBox ? 'dmEmptyRequests' : 'dmEmpty');
          bind(empty.querySelector('p'), requestBox ? 'dmEmptyRequestsBody' : 'dmEmptyBody');
          list.append(empty);
        }
        previous = revision;
      }
      more.hidden = !cursor;
      status.replaceChildren();
      if (!loaded && restore) requestAnimationFrame(() => { if (!signal.aborted) window.scrollTo(0, restore.y); });
      loaded = true;
    } catch {
      if (signal.aborted) return;
      const retry = document.createElement('button');
      bind(retry, 'retry');
      retry.onclick = () => update(wanted);
      status.replaceChildren(t('listError'), retry);
    } finally {
      more.disabled = false;
      busy = false;
    }
  }
  more.onclick = () => update(pages + 1);
  window.addEventListener('dm-sync', () => update(), { signal });
  update();
}
