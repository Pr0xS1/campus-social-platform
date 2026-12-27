import { bind } from './preferenceService.js';
import { getCurrentUser } from './sessionService.js';

export function messageClient(userId, signal) {
  return async (path, method = 'GET', body) => {
    const response = await fetch('/api/me/' + path, {
      method, signal, cache: 'no-store',
      headers: { 'X-Litchi-User': userId, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    if (!response.ok) {
      if (response.status === 401 && signal && !signal.aborted) window.dispatchEvent(new Event('litchi-session'));
      throw Object.assign(new Error(payload.error?.message), { status: response.status, code: payload.error?.code });
    }
    return payload.data;
  };
}

export function refreshUnread() {
  window.dispatchEvent(new Event('dm-refresh'));
}

function unreadBadge(link, label, unreadLabel) {
  const badge = document.createElement('b');
  badge.className = 'dm-badge';
  link.append(badge);
  link.removeAttribute('data-i18n-attr');
  return n => {
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
    bind(link, n ? unreadLabel : label, { count: n }, 'aria-label');
  };
}

// 全站共用一个定时器。页面只监听当前路由生命周期内的同步事件。
export function initUnread(messageLink, notificationLink) {
  const messages = unreadBadge(messageLink, 'message', 'dmUnread');
  const notifications = unreadBadge(notificationLink, 'notification', 'noticeUnread');
  let viewer;
  let generation = 0;
  function paint(counts) {
    messages(counts ? counts.messages + counts.requests : 0);
    notifications(counts?.notifications ?? 0);
  }
  async function update(checkSession = false) {
    if (document.hidden) return;
    const current = ++generation;
    try {
      if (checkSession || viewer === undefined) {
        const user = await getCurrentUser();
        if (current !== generation) return;
        const id = user?.id ?? null;
        if (id !== viewer) paint();
        viewer = id;
      }
      if (!viewer) return;
      const counts = await messageClient(viewer)('unread-counts');
      if (current !== generation) return;
      paint(counts);
      window.dispatchEvent(new CustomEvent('dm-counts', { detail: counts }));
    } catch (error) {
      if (error.status === 401 && current === generation) {
        window.dispatchEvent(new Event('litchi-session'));
      }
      // 断线时保留最后的数值，下一轮重试。
    }
  }
  function tick(check) {
    if (document.hidden) return;
    update(check);
    window.dispatchEvent(new Event('dm-sync'));
  }
  window.addEventListener('litchi-session', () => {
    generation++;
    viewer = undefined;
    paint();
    update(true);
  });
  window.addEventListener('storage', event => {
    if (event.key === 'litchi.sessionChanged') window.dispatchEvent(new Event('litchi-session'));
  });
  window.addEventListener('dm-refresh', () => update());
  window.addEventListener('focus', () => tick(true));
  document.addEventListener('visibilitychange', () => tick(true));
  setInterval(() => tick(false), 5000);
  paint();
  update(true);
}

export function messageKey() {
  // 局域网 HTTP 也可用，失败重试时调用方持有原来的 ID。
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}
