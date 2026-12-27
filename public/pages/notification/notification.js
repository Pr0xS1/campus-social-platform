import { bind, t } from '../../services/preferenceService.js';
import { getCurrentUser } from '../../services/sessionService.js';
import { messageClient, refreshUnread } from '../../services/messageService.js';
import { formatRelativeTime, formatDateTime } from '../../utils/time.js';
import { mediaUrl } from '../../components/media/viewer.js';
import { showToast } from '../../components/toast/toast.js';

const actions = { like: 'noticeLike', comment: 'noticeComment', reply: 'noticeReply' };
const emptyLabels = { all: 'noticeEmpty', likes: 'noticeEmptyLikes', comments: 'noticeEmptyComments' };
let returnPosition;

function noticeRow(item, route, open) {
  const { actor, post, parent, readAt, createdAt, type } = item;
  const row = document.createElement('article');
  row.className = 'notice-row';
  row.dataset.id = item.id;
  row.dataset.type = type;
  row.innerHTML = `<a class="notice-avatar"><img alt=""><span aria-hidden="true"></span></a>
    <button class="notice-body">
      <span class="notice-heading"><strong dir="auto"></strong><span class="notice-action"></span>
        <time></time></span>
      <span class="notice-preview"><span dir="auto"></span></span>
    </button>`;
  const avatar = row.querySelector('a');
  avatar.href = '#/user?' + new URLSearchParams({ id: actor.id, returnTo: route });
  bind(avatar, 'viewUser', { name: actor.nickname }, 'aria-label');
  avatar.querySelector('img').src = actor.avatarUrl;
  const body = row.querySelector('button');
  body.onclick = () => open(item);
  body.querySelector('strong').textContent = actor.nickname;
  bind(body.querySelector('.notice-action'), actions[type]);
  const time = body.querySelector('time');
  time.dateTime = createdAt;
  bind(time, () => formatRelativeTime(createdAt));
  bind(time, () => formatDateTime(createdAt), {}, 'title');
  if (!readAt) {
    row.classList.add('notice-unread');
    const dot = document.createElement('span');
    dot.className = 'notice-dot';
    bind(dot, 'noticeNew', {}, 'aria-label');
    dot.setAttribute('role', 'img');
    time.after(dot);
  }
  const preview = body.querySelector('.notice-preview');
  if (item.content) {
    const text = document.createElement('span');
    text.className = 'notice-text';
    text.dir = 'auto';
    text.textContent = item.content;
    preview.before(text);
  }
  if (parent) {
    const quote = document.createElement('span');
    quote.className = 'notice-parent';
    quote.dir = 'auto';
    if (parent.deleted) bind(quote, 'deletedComment');
    else quote.textContent = parent.content;
    preview.before(quote);
  }
  if (post.excerpt) preview.firstElementChild.textContent = post.excerpt;
  else bind(preview.firstElementChild, 'photoPost');
  if (post.thumbnail) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    img.src = mediaUrl(post.thumbnail, 'thumb');
    preview.prepend(img);
  }
  return row;
}

export async function notificationPage(params, signal) {
  const root = document.createElement('section');
  root.className = 'subpage notice-page';
  const type = Object.hasOwn(emptyLabels, params.get('type')) ? params.get('type') : 'all';
  const route = '#/notification?type=' + type;
  const user = await getCurrentUser();
  if (signal.aborted) return root;
  if (!user) {
    location.replace('#/login?returnTo=' + encodeURIComponent(route));
    return root;
  }
  window.addEventListener('litchi-session', () => {
    root.replaceChildren();
    returnPosition = null;
    location.replace('#/home');
  }, { signal });
  const api = messageClient(user.id, signal);
  root.innerHTML = `<header class="subpage-heading">
      <a class="back-link" href="#/home" data-i18n-attr="aria-label:backHome">‹</a>
      <h1 data-i18n="notification"></h1>
      <button class="notice-clear" disabled data-i18n="noticeAllRead"></button>
    </header>
    <div class="notice-tabs">
      <a href="#/notification?type=all" data-i18n="all"></a>
      <a href="#/notification?type=likes" data-i18n="noticeLikes"></a>
      <a href="#/notification?type=comments" data-i18n="noticeComments"></a>
    </div>
    <div class="notice-list"></div>
    <div class="notice-empty" hidden><img src="/logo/notification.svg" alt="">
      <h2></h2><p data-i18n="noticeEmptyHelp"></p></div>
    <button class="notice-more" hidden data-i18n="loadMore"></button>
    <div class="notice-status" role="status"></div>`;
  root.querySelector('a[href="' + route + '"]').setAttribute('aria-current', 'page');
  const clear = root.querySelector('.notice-clear');
  const list = root.querySelector('.notice-list');
  const empty = root.querySelector('.notice-empty');
  bind(empty.querySelector('h2'), emptyLabels[type]);
  const more = root.querySelector('.notice-more');
  const status = root.querySelector('.notice-status');
  const restore = returnPosition?.user === user.id && returnPosition.route === route ? returnPosition : null;
  returnPosition = null;
  let pages = restore?.pages ?? 1;
  let throughId = 0;
  let previous;
  let loading = false;
  let writing = false;
  let generation = 0;

  // 只记住可见行和偏移量，返回时从服务端重新校验内容、已读状态和可见性。
  function position() {
    const top = root.querySelector('header').getBoundingClientRect().bottom;
    const row = [...list.children].find(node => node.getBoundingClientRect().bottom > top);
    return { user: user.id, route, pages, y: window.scrollY,
      id: row?.dataset.id, offset: row?.getBoundingClientRect().top };
  }
  list.addEventListener('click', event => {
    if (event.target.closest('a')) returnPosition = position();
  });

  async function update(wanted = pages) {
    if (loading || writing || signal.aborted) return;
    loading = true;
    more.disabled = true;
    const revision = ++generation;
    if (!previous) {
      const label = document.createElement('span');
      bind(label, 'loading');
      status.replaceChildren(label);
    }
    try {
      const items = [];
      let cursor, snapshot;
      let count = 0;
      do {
        const data = await api('notifications?type=' + type + (cursor ? '&cursor=' + cursor : ''));
        if (signal.aborted || revision !== generation) return;
        snapshot ??= data;
        items.push(...data.items);
        cursor = data.nextCursor;
      } while (++count < wanted && cursor);
      pages = count;
      throughId = snapshot.throughId;
      clear.disabled = !snapshot.unread;
      const content = JSON.stringify(items);
      if (previous !== content) {
        const saved = previous ? position() : restore;
        list.replaceChildren(...items.map(item => noticeRow(item, route, mark)));
        empty.hidden = items.length > 0;
        if (saved?.y) {
          const row = list.querySelector('[data-id="' + saved.id + '"]');
          window.scrollTo(0, row ? window.scrollY + row.getBoundingClientRect().top - saved.offset : saved.y);
        }
        previous = content;
      } else {
        for (const time of list.querySelectorAll('time')) time.textContent = formatRelativeTime(time.dateTime);
      }
      more.hidden = !cursor;
      status.replaceChildren();
    } catch {
      if (signal.aborted || revision !== generation) return;
      const label = document.createElement('span');
      bind(label, 'listError');
      const retry = document.createElement('button');
      bind(retry, 'retry');
      retry.onclick = () => update(wanted);
      status.replaceChildren(label, retry);
    } finally {
      if (revision === generation) {
        more.disabled = false;
        loading = false;
      }
    }
  }

  async function mark(item) {
    if (writing || signal.aborted) return;
    writing = true;
    // 丢弃写操作之前发出的轮询响应，避免覆盖已读状态。
    generation++;
    loading = false;
    clear.disabled = true;
    try {
      if (item) await api('notifications/' + item.id + '/read', 'PUT', {});
      else await api('notifications/read-all', 'PUT', { throughId });
      if (signal.aborted) return;
      if (item) {
        returnPosition = position();
        const query = new URLSearchParams({ id: item.post.id, returnTo: route });
        if (item.commentId) query.set('commentId', item.commentId);
        if (item.rootId) query.set('rootId', item.rootId);
        location.hash = '#/post?' + query;
        return;
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 404 && item) list.querySelector('[data-id="' + item.id + '"]')?.remove();
      showToast(() => t(error.status === 404 ? 'noticeExpired' : 'noticeFailed'), { type: 'error' });
    } finally {
      writing = false;
      refreshUnread();
    }
    update();
  }
  clear.onclick = () => mark();
  more.onclick = () => update(pages + 1);
  window.addEventListener('dm-sync', () => update(), { signal });
  update();
  refreshUnread();
  return root;
}
