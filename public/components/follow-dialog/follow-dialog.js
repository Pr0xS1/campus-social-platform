import { bind, localize } from '../../services/preferenceService.js';
import { accountRequest } from '../../services/sessionService.js';
import { formatFollowerCount } from '../../utils/formatCount.js';

function personRow(person, viewerId) {
  const row = document.createElement('a');
  row.className = 'connection-row';
  row.href = person.id === viewerId ? '#/profile' : '#/user?id=' + encodeURIComponent(person.id);
  const avatar = document.createElement('img');
  avatar.alt = '';
  avatar.src = person.avatarUrl || '/logo/litchi.svg';
  const name = document.createElement('span');
  name.textContent = person.nickname;
  row.append(avatar, name);
  return row;
}

export function openFollowDialog(user, initial, counts, viewerId) {
  const dialog = document.createElement('dialog');
  dialog.className = 'follow-dialog';
  dialog.setAttribute('aria-labelledby', 'connections-title');
  dialog.innerHTML = `
    <header>
      <h2 id="connections-title"></h2>
      <button type="button" class="connections-close" data-i18n-attr="aria-label:close" autofocus>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </button>
    </header>
    <div class="connections-tabs" role="tablist" data-i18n-attr="aria-label:relations">
      <button type="button" role="tab" id="tab-following" aria-controls="connections-list"><span class="tab-name" data-i18n="following"></span> <span class="tab-value"></span></button>
      <button type="button" role="tab" id="tab-followers" aria-controls="connections-list"><span class="tab-name" data-i18n="followers"></span> <span class="tab-value"></span></button>
    </div>
    <div id="connections-list" role="tabpanel" tabindex="0">
      <div class="connections-rows"></div>
      <div class="connections-status" role="status"></div>
    </div>`;

  const title = dialog.querySelector('h2');
  const tabs = [...dialog.querySelectorAll('[role=tab]')];
  const list = dialog.querySelector('[role=tabpanel]');
  const rows = dialog.querySelector('.connections-rows');
  const status = dialog.querySelector('.connections-status');
  const kinds = ['following', 'followers'];
  let active;
  let version = 0;
  let busy = false;
  let cursor;

  async function loadMore() {
    if (busy || cursor === null) return;
    const current = version;
    busy = true;
    list.setAttribute('aria-busy', 'true');
    const message = document.createElement('span');
    status.replaceChildren(message);
    bind(message, 'loading');
    try {
      const query = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
      const page = await accountRequest('/users/' + encodeURIComponent(user.id) + '/' + active + query);
      // 切换标签后，忽略上个列表尚未结束的请求。
      if (!dialog.open || current !== version) return;
      cursor = page.nextCursor;
      rows.append(...page.items.map(person => personRow(person, viewerId)));
      if (rows.childElementCount) message.remove();
      else bind(message, active === 'following' ? 'noFollowing' : 'noFollowers');
    } catch (error) {
      if (!dialog.open || current !== version) return;
      bind(message, error.status === 404 ? 'unavailable' : 'listError');
      const retry = document.createElement('button');
      retry.type = 'button';
      bind(retry, 'retry');
      retry.onclick = loadMore;
      status.append(retry);
    } finally {
      if (current === version) {
        busy = false;
        list.removeAttribute('aria-busy');
      }
    }
  }

  function select(kind) {
    active = kind;
    version++;
    busy = false;
    cursor = undefined;
    rows.replaceChildren();
    list.scrollTop = 0;
    bind(title, kind === 'following' ? 'namedFollowing' : 'namedFollowers', { name: user.nickname });
    list.setAttribute('aria-labelledby', 'tab-' + kind);
    tabs.forEach((tab, i) => {
      const selected = kinds[i] === kind;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    loadMore();
  }

  function updateCounts(next) {
    if (!dialog.open) return;
    tabs[0].querySelector('.tab-value').textContent = next.followingCount ?? 0;
    tabs[1].querySelector('.tab-value').textContent = formatFollowerCount(next.followerCount);
    const key = active === 'following' ? 'followingCount' : 'followerCount';
    const changed = counts[key] !== next[key];
    counts = next;
    if (changed) select(active);
  }

  tabs.forEach((tab, i) => {
    tab.onclick = () => { if (active !== kinds[i]) select(kinds[i]); };
    tab.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
      tabs[target].focus();
      tabs[target].click();
    };
  });
  list.onscroll = () => {
    if (!status.childElementCount && list.scrollHeight - list.scrollTop - list.clientHeight < 100) loadMore();
  };
  const close = () => dialog.close();
  dialog.querySelector('.connections-close').onclick = close;
  rows.onclick = event => { if (event.target.closest('a')) close(); };
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) close();
  };
  window.addEventListener('hashchange', close);
  dialog.onclose = () => {
    window.removeEventListener('hashchange', close);
    dialog.remove();
  };
  document.body.append(dialog);
  localize(dialog);
  dialog.showModal();
  select(initial);
  updateCounts(counts);
  return { updateCounts };
}
