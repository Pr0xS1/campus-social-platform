import { bind } from '../../services/preferenceService.js';
import { searchUsers } from '../../services/userSearchService.js';

// 浏览历史只保存本次搜索的序号，学号和昵称不写入 URL、历史记录或本地存储。
let sequence = 0;
let visit;
window.addEventListener('litchi-session', () => { visit = null; });

function searchBar(active, submit, reset) {
  const form = document.createElement('form');
  form.className = 'people-bar' + (active ? ' people-bar--active' : '');
  form.setAttribute('role', 'search');
  form.innerHTML = `
    <div class="people-field">
      <input maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false"
        enterkeyhint="search" data-i18n-attr="placeholder:searchPlaceholder aria-label:searchUsers">
      <button type="button" class="people-clear" hidden data-i18n-attr="aria-label:searchClear">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
      <button type="submit" data-i18n-attr="aria-label:searchUsers"><span class="people-icon"></span></button>
    </div>`;
  const input = form.querySelector('input');
  const clear = form.querySelector('.people-clear');
  input.oninput = () => {
    clear.hidden = !input.value;
    reset?.();
  };
  clear.onclick = () => {
    input.value = '';
    input.oninput();
    input.focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    submit(input.value.trim());
  };
  return { form, input, clear };
}

export function homeSearch(navigate) {
  function open(keyword) {
    history.replaceState({ homeScroll: window.scrollY }, '');
    visit = { key: ++sequence, keyword, pages: 1, y: 0 };
    navigate('#/search', { searchKey: visit.key });
  }
  const area = document.createDocumentFragment();
  const { form, input, clear } = searchBar(false, open);
  const mobile = document.createElement('button');
  mobile.className = 'people-open';
  mobile.dataset.i18nAttr = 'aria-label:searchUsers';
  mobile.innerHTML = '<span class="people-icon"></span>';
  mobile.onclick = () => open(null);
  input.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing) clear.click();
  };
  area.append(form, mobile);
  return area;
}

function resultRow(user) {
  const row = document.createElement('a');
  row.className = 'people-row';
  row.href = user.isMe ? '#/profile' : '#/user?id=' + encodeURIComponent(user.id);
  row.innerHTML = `
    <img alt="" width="46" height="46" loading="lazy">
    <span class="people-info"><strong></strong><small></small></span>
    <span class="people-labels"></span><span class="people-arrow" aria-hidden="true">›</span>`;
  row.querySelector('img').src = user.avatarUrl || '/logo/litchi.svg';
  row.querySelector('strong').textContent = user.nickname;
  row.querySelector('small').textContent = user.bio || user.interests.join(' · ');
  function label(key) {
    const text = document.createElement('span');
    bind(text, key);
    row.querySelector('.people-labels').append(text);
  }
  if (user.matchType === 'studentId') label('searchStudent');
  if (user.isMe) label('searchSelf');
  else if (user.followedByMe) label('searchFollowed');
  return row;
}

export function searchPage(params, signal, navigate) {
  const key = history.state?.searchKey;
  const state = visit && visit.key === key ? visit : { key, keyword: null, pages: 1, y: 0 };
  visit = state;
  const page = document.createElement('section');
  page.className = 'people-page';
  const { form, input, clear } = searchBar(true, submit, reset);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'people-cancel';
  bind(cancel, 'cancel');
  form.append(cancel);
  page.innerHTML = `
    <div class="people-login" hidden>
      <span data-i18n="searchLogin"></span> <a href="#/login" data-i18n="goLogin"></a>
    </div>
    <div class="people-status" role="status"></div>
    <div class="people-list"></div>
    <div class="people-footer" role="status"></div>`;
  page.prepend(form);
  const login = page.querySelector('.people-login');
  const status = page.querySelector('.people-status');
  const list = page.querySelector('.people-list');
  const footer = page.querySelector('.people-footer');
  let pending;
  let cursor = null;
  let loaded = 0;

  function cancelSearch() {
    if (key) history.back();
    else location.replace('#/home');
  }
  cancel.onclick = cancelSearch;
  page.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing) cancelSearch();
  };
  function clearResults() {
    pending?.abort();
    cursor = null;
    loaded = 0;
    login.hidden = true;
    list.replaceChildren();
    footer.replaceChildren();
    status.replaceChildren();
    status.classList.remove('has-results');
  }
  function message(title, hint) {
    const text = document.createElement('strong');
    bind(text, title);
    status.replaceChildren(text);
    if (hint) {
      const detail = document.createElement('p');
      bind(detail, hint);
      status.append(detail);
    }
  }
  function reset() {
    clearResults();
    state.keyword = null;
    state.pages = 1;
    state.y = 0;
    message('searchHelp');
    window.scrollTo(0, 0);
  }
  function submit(keyword) {
    reset();
    if (!keyword) {
      message('searchRequired');
      input.focus();
      return;
    }
    state.keyword = keyword;
    input.value = keyword;
    clear.hidden = false;
    input.blur();
    load();
  }
  function action(label) {
    const button = document.createElement('button');
    button.className = 'button button--secondary';
    bind(button, label);
    button.onclick = () => load();
    footer.replaceChildren(button);
  }
  async function load(pages = 1) {
    const request = new AbortController();
    pending?.abort();
    pending = request;
    const spinner = document.createElement('span');
    bind(spinner, 'loading');
    footer.replaceChildren(spinner);
    try {
      do {
        const data = await searchUsers(state.keyword, cursor, request.signal);
        if (request.signal.aborted) return;
        login.hidden = !data.loginForStudentId;
        list.append(...data.items.map(resultRow));
        cursor = data.nextCursor;
        loaded++;
        if (!list.childElementCount) {
          if (data.loginForStudentId) message('searchNoNickname');
          else message('searchNone', 'searchTry');
        } else {
          status.classList.add('has-results');
          const count = document.createElement('span');
          bind(count, data.total === 1 ? 'searchOne' : 'searchCount', { count: data.total });
          status.replaceChildren(count);
        }
      } while (cursor && loaded < pages);
      if (cursor) action('loadMore');
      else footer.replaceChildren();
      if (state.y) {
        window.scrollTo(0, state.y);
        state.y = 0;
      }
    } catch {
      if (request.signal.aborted) return;
      action('retry');
      const error = document.createElement('p');
      bind(error, 'searchFailed');
      footer.prepend(error);
    }
  }

  list.onclick = event => {
    const row = event.target.closest('a');
    if (!row || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.y = window.scrollY;
    state.pages = loaded;
    navigate(row.hash, { fromSearch: true });
  };
  signal.addEventListener('abort', () => pending?.abort(), { once: true });
  window.addEventListener('litchi-session', () => {
    input.value = '';
    clear.hidden = true;
    reset();
    visit = state;
  }, { signal });
  if (state.keyword) {
    input.value = state.keyword;
    clear.hidden = false;
    load(state.pages);
  } else {
    message(state.keyword === '' ? 'searchRequired' : 'searchHelp');
    input.autofocus = true;
  }
  return page;
}
