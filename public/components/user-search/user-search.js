import { bind } from '../../services/preferenceService.js';
import { search } from '../../services/userSearchService.js';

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
  let composing = false;
  input.addEventListener('compositionstart', () => { composing = true; reset?.(input.value, true); });
  input.addEventListener('compositionend', () => { composing = false; input.oninput(); });
  input.oninput = event => {
    clear.hidden = !input.value;
    reset?.(input.value, composing || event?.isComposing);
  };
  clear.onclick = () => {
    input.value = '';
    input.oninput();
    input.focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!composing) submit(input.value.trim());
  };
  return { form, input, clear };
}

export function homeSearch(navigate) {
  function open(keyword, live = false) {
    history.replaceState({ homeScroll: window.scrollY }, '');
    visit = { key: ++sequence, keyword, live, pages: {}, y: 0 };
    navigate('#/search', { searchKey: visit.key });
  }
  const area = document.createDocumentFragment();
  const { form, input, clear } = searchBar(false, open, (value, composing) => {
    if (!composing && value.trim() && input.isConnected) open(value, true);
  });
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

function postRow(post, keyword) {
  const row = document.createElement('a');
  row.className = 'people-row';
  row.href = '#/post?id=' + encodeURIComponent(post.id);
  row.innerHTML = '<img alt="" width="46" height="46" loading="lazy">' +
    '<span class="people-info"><strong></strong><small></small></span>' +
    '<span class="people-arrow" aria-hidden="true">›</span>';
  row.querySelector('img').src = post.avatarUrl || '/logo/litchi.svg';
  row.querySelector('strong').textContent = post.nickname;
  const index = post.content.toLowerCase().indexOf(keyword.toLowerCase());
  const start = Math.max(0, index - 8);
  row.querySelector('small').textContent = (start ? '…' : '') + post.content.slice(start, start + 100);
  return row;
}

export function searchPage(params, signal, navigate) {
  const key = history.state?.searchKey;
  const state = visit && visit.key === key ? visit : { key, keyword: null, pages: {}, y: 0 };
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
    <div class="people-results"></div>`;
  page.prepend(form);
  const login = page.querySelector('.people-login');
  const status = page.querySelector('.people-status');
  const results = page.querySelector('.people-results');
  let pending, timer;

  cancel.onclick = () => key ? history.back() : location.replace('#/home');
  page.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing) cancel.click();
  };
  function stop() {
    clearTimeout(timer);
    pending?.abort();
  }
  function reset(value = '', composing = false) {
    stop();
    state.keyword = value;
    state.pages = {};
    state.y = 0;
    login.hidden = true;
    results.replaceChildren();
    status.replaceChildren();
    window.scrollTo(0, 0);
    if (!value.trim()) message('searchHelp');
    else if (!composing) timer = setTimeout(run, 250);
  }
  function message(key) {
    const text = document.createElement('strong');
    bind(text, key);
    status.replaceChildren(text);
  }
  function submit(keyword) {
    reset(keyword, true);
    if (keyword) run();
    else {
      message('searchRequired');
      input.focus();
    }
  }
  async function run() {
    const request = new AbortController();
    pending = request;
    const keyword = state.keyword.trim();
    await Promise.all(['users', 'posts'].map(kind => group(kind, keyword, request.signal)));
    if (!request.signal.aborted && state.y) {
      window.scrollTo(0, state.y);
      state.y = 0;
    }
  }
  function group(kind, keyword, signal) {
    const users = kind === 'users';
    const section = document.createElement('section');
    section.innerHTML = '<h2 class="people-status has-results"></h2>' +
      '<div class="people-list"></div><div class="people-footer" role="status"></div>';
    results.append(section);
    const heading = section.querySelector('h2');
    const list = section.querySelector('.people-list');
    const footer = section.querySelector('.people-footer');
    bind(heading, users ? 'searchPeople' : 'searchPosts');
    let cursor = null, loaded = 0;
    function action(label) {
      const button = document.createElement('button');
      button.className = 'button button--secondary';
      bind(button, label);
      button.onclick = () => load();
      footer.replaceChildren(button);
    }
    async function load(pages = 1) {
      const spinner = document.createElement('span');
      bind(spinner, 'loading');
      footer.replaceChildren(spinner);
      try {
        do {
          const data = await search(kind, keyword, cursor, signal);
          if (signal.aborted) return;
          if (users) {
            login.hidden = !data.loginForStudentId;
            if (data.total) bind(heading, data.total === 1 ? 'searchOne' : 'searchCount', { count: data.total });
          }
          list.append(...data.items.map(item => users ? resultRow(item) : postRow(item, keyword)));
          cursor = data.nextCursor;
          state.pages[kind] = ++loaded;
        } while (cursor && loaded < pages);
        footer.replaceChildren();
        if (!list.childElementCount) {
          const empty = document.createElement('span');
          bind(empty, users ? (login.hidden ? 'searchNone' : 'searchNoNickname') : 'searchNoPosts');
          footer.append(empty);
        } else if (cursor) action('loadMore');
      } catch {
        if (signal.aborted) return;
        action('retry');
        const error = document.createElement('p');
        bind(error, 'searchFailed');
        footer.prepend(error);
      }
    }
    return load(state.pages[kind]);
  }
  results.onclick = event => {
    const row = event.target.closest('a');
    if (!row || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.y = window.scrollY;
    navigate(row.hash, { fromSearch: true });
  };
  signal.addEventListener('abort', stop, { once: true });
  window.addEventListener('litchi-session', () => {
    input.value = '';
    clear.hidden = true;
    reset();
    visit = state;
  }, { signal });
  input.value = state.keyword || '';
  clear.hidden = !input.value;
  input.autofocus = state.live || !input.value;
  if (state.live) {
    state.live = false;
    reset(input.value);
  } else if (input.value.trim()) run();
  else message(state.keyword === '' ? 'searchRequired' : 'searchHelp');
  return page;
}
