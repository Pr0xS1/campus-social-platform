import { bind, t, feedback } from '../../services/preferenceService.js';
import { openSettings } from '../../components/settings/settings.js';
import { accountRequest, getCurrentUser } from '../../services/sessionService.js';
import { getActivityCounts, getActivityPage } from '../../services/postService.js';
import { createPostCard } from '../../components/post-card/post-card.js';
import { showToast } from '../../components/toast/toast.js';
import { commentFilters, createProfileCommentCard } from './commentHistory.js';
import { formatFollowerCount } from '../../utils/formatCount.js';
import { openFollowDialog } from '../../components/follow-dialog/follow-dialog.js';

const titles = { login: 'signIn', register: 'createAccount', forgot: 'forgot', settings: 'edit', admin: 'admin' };
const logo = '/logo/litchi.svg';

function field(name, label, options = '') {
  return `<label><span data-i18n="${label}"></span><input class="text-input" name="` + name + `" ` + options + `></label>`;
}

function shell(title, back) {
  const page = document.createElement('section');
  page.className = 'subpage account';
  page.innerHTML = `<header class="subpage-heading">
    <a class="back-link" data-i18n-attr="aria-label:back" href="#/` + back + `">‹</a><h1></h1></header>`;
  bind(page.querySelector('h1'), title);
  return page;
}

async function cropAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片');
  }
  const image = await createImageBitmap(file);
  const size = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  canvas.getContext('2d').drawImage(image, (image.width-size)/2, (image.height-size)/2, size, size, 0, 0, 192, 192);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

function accountForm(mode, user) {
  const login = mode === 'login';
  const editing = mode === 'settings';
  const forgot = mode === 'forgot';
  const withProfile = editing || mode === 'register';
  const page = shell(titles[mode], editing ? 'profile' : login ? 'home' : 'login');
  const form = document.createElement('form');
  form.className = 'account-form';
  const numberOptions = login ? 'autocomplete="username" required' :
    'autocomplete="username" inputmode="numeric" pattern="[0-9]{6,16}" data-i18n-attr="title:digits placeholder:digits" required';
  if (login) form.innerHTML = `<img class="account-logo" src="/logo/litchi.svg" alt=""><h2 data-i18n="welcome"></h2>`;
  if (forgot) form.innerHTML = '<p class="form-hint" data-i18n="getCode"></p>';
  if (!editing) {
    form.innerHTML += field('studentId', login ? 'username' : 'studentId', numberOptions);
    if (forgot) form.innerHTML += field('code', 'code', 'required autocomplete="one-time-code"');
    form.innerHTML += `<label><span data-i18n="${forgot ? 'newPassword' : 'password'}"></span><span class="password-box">
      <input class="text-input" type="password" name="password" required minlength="8" maxlength="128"
        data-i18n-attr="placeholder:minPassword" autocomplete="` + (login ? 'current-password' : 'new-password') + `">
      <button type="button" class="toggle" data-i18n="show"></button></span></label>`;
  }
  if (login) form.innerHTML += `<div class="account-row"><label class="remember">
    <input name="rememberMe" type="checkbox"><span data-i18n="remember"></span></label><a href="#/forgot" data-i18n="forgotLink"></a></div>`;
  if (withProfile) {
    form.innerHTML += `<div class="avatar-picker"><img data-i18n-attr="alt:previewAvatar">
      <label class="button button--secondary"><span data-i18n="chooseAvatar"></span><input class="visually-hidden" name="photo" type="file"
        accept="image/jpeg,image/png,image/webp"></label></div>` +
      field('nickname', 'nickname', 'required maxlength="24" data-i18n-attr="placeholder:nameHint"') +
      `<label><span data-i18n="bio"></span><textarea class="text-input" name="bio" maxlength="160" data-i18n-attr="placeholder:bioHint"></textarea></label>` +
      field('interests', 'interests', 'data-i18n-attr="placeholder:interestsHint"');
  }
  const submitLabel = { login: 'login', register: 'signUp', forgot: 'resetPassword', settings: 'save' };
  form.innerHTML += `<p class="form-error" role="alert"></p><button class="button button--primary" type="submit" data-i18n="${submitLabel[mode]}"></button>`;
  if (login) form.innerHTML += '<p class="account-switch"><span data-i18n="needAccount"></span> <a href="#/register" data-i18n="join"></a></p>';
  if (mode === 'register') form.innerHTML += '<a class="account-switch" href="#/login" data-i18n="already"></a>';
  const fields = form.elements;
  const error = form.querySelector('[role=alert]');
  const submit = form.querySelector('[type=submit]');
  const toggle = form.querySelector('.toggle');
  if (toggle) toggle.onclick = () => {
    const visible = fields.password.type === 'text';
    fields.password.type = visible ? 'password' : 'text';
    toggle.dataset.i18n = visible ? 'show' : 'hide';
    toggle.textContent = t(toggle.dataset.i18n);
  };
  let avatarUrl = user?.avatarUrl || logo;
  if (withProfile) {
    const image = form.querySelector('.avatar-picker img');
    image.src = avatarUrl;
    fields.nickname.value = user?.nickname || '';
    fields.bio.value = user?.bio || '';
    fields.interests.value = user?.interests.join('，') || '';
    fields.photo.onchange = async () => {
      const file = fields.photo.files[0];
      if (!file) return;
      feedback(error);
      submit.disabled = fields.photo.disabled = true;
      try {
        avatarUrl = await cropAvatar(file);
        image.src = avatarUrl;
      } catch (ex) {
        feedback(error, ex.name === 'InvalidStateError' ? '图片无法读取，请重新选择' : ex.message);
      } finally {
        submit.disabled = fields.photo.disabled = false;
      }
    };
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    feedback(error);
    try {
      const data = {};
      if (!editing) data.studentId = fields.studentId.value.trim();
      if (withProfile) {
        data.nickname = fields.nickname.value.trim();
        data.bio = fields.bio.value.trim();
        data.interests = fields.interests.value.split(/[,，、]/).map(tag => tag.trim()).filter(Boolean);
        data.avatarUrl = avatarUrl;
      }
      if (editing) {
        await accountRequest('/users/me', data, 'PATCH');
      } else if (forgot) {
        await accountRequest('/auth/password-reset', { ...data, code: fields.code.value.trim(), newPassword: fields.password.value });
      } else {
        data.password = fields.password.value;
        if (login) data.rememberMe = fields.rememberMe.checked;
        await accountRequest('/auth/' + mode, data);
      }
      if (!page.isConnected) return;
      showToast({ login: '登录成功', register: '注册成功', settings: '资料已保存', forgot: '密码已重设，请登录' }[mode]);
      const returnId = login && new URLSearchParams(location.hash.split('?')[1]).get('user');
      const returnTo = login && new URLSearchParams(location.hash.split('?')[1]).get('returnTo');
      if (returnTo && /^#\/(home|following|post|user|message|notification)(\?|$)/.test(returnTo)) {
        location.hash = returnTo;
        return;
      }
      location.hash = forgot ? '#/login' : returnId ? '#/user?id=' + encodeURIComponent(returnId) : '#/profile';
    } catch (ex) {
      feedback(error, ex.message);
    } finally {
      submit.disabled = false;
    }
  };
  page.append(form);
  return page;
}

function profileHref(profileId, tab) {
  if (profileId) {
    const query = new URLSearchParams({ id: profileId });
    if (tab !== 'notes') query.set('tab', tab);
    return '#/user?' + query;
  }
  return tab === 'notes' ? '#/profile' : '#/profile/' + tab;
}

function createProfileTabs(activeTab, counts, profileId) {
  const tabs = [
    ['notes', 'posts', counts.notes],
    ['comments', 'comments', counts.comments],
    ['likes', 'likes', counts.likes],
  ];
  if (!profileId) tabs.push(['bookmarks', 'bookmarks', counts.bookmarks]);
  const nav = document.createElement('nav');
  nav.className = 'profile-tabs';
  bind(nav, profileId ? 'theirTabs' : 'profileTabs', {}, 'aria-label');
  for (const [key, label, count] of tabs) {
    const link = document.createElement('a');
    link.className = 'profile-tab';
    link.href = profileHref(profileId, key);
    if (key === activeTab) link.setAttribute('aria-current', 'page');
    const title = document.createElement('span');
    title.className = 'profile-tab-label';
    bind(title, label);
    const badge = document.createElement('span');
    badge.className = 'profile-tab-count';
    badge.dataset.tabCount = key;
    badge.textContent = count == null ? '–' : String(count);
    link.append(title, badge);
    nav.append(link);
  }
  return nav;
}

function createProfileEmpty({ icon, title, description, href, action, primary = false }) {
  const empty = document.createElement('div');
  empty.className = 'profile-empty';
  const image = document.createElement('img');
  image.src = icon;
  image.alt = '';
  const heading = document.createElement('h3');
  bind(heading, title);
  const text = document.createElement('p');
  bind(text, description);
  const link = document.createElement('a');
  link.href = href;
  link.className = primary ? 'button button--primary' : 'button button--secondary';
  bind(link, action);
  empty.append(image, heading, text, link);
  return empty;
}

function profileEmptyFor(tab, own) {
  if (!own) {
    const empty = document.createElement('p');
    empty.className = 'feed-empty';
    bind(empty, { notes: 'noPublicPosts', comments: 'noPublicComments',
      replies: 'noPublicReplies', likes: 'noPublicLikes' }[tab]);
    return empty;
  }
  if (tab === 'bookmarks') {
    return createProfileEmpty({
      icon: '/logo/bookmark.svg', title: 'noBookmarks', description: 'noBookmarksBody',
      href: '#/home', action: 'browse',
    });
  }
  if (tab === 'comments' || tab === 'replies') {
    return createProfileEmpty({
      icon: '/logo/comment.svg',
      title: tab === 'replies' ? 'noReplies' : 'noComments',
      description: tab === 'replies' ? 'noRepliesBody' : 'noCommentsBody',
      href: '#/home',
      action: 'browse',
    });
  }
  if (tab === 'likes') {
    return createProfileEmpty({
      icon: '/logo/like.svg',
      title: 'noLikes',
      description: 'noLikesBody',
      href: '#/home',
      action: 'browse',
    });
  }
  return createProfileEmpty({
    icon: '/logo/publish.svg',
    title: 'noNotes',
    description: 'noNotesBody',
    href: '#/publish',
    action: 'firstPost',
    primary: true,
  });
}

function bindFollowStats(info, user, own, viewer) {
  const path = '/users/' + encodeURIComponent(user.id);
  const button = info.querySelector('.follow-toggle');
  const followers = info.querySelector('.follower-count');
  let counts = user;
  let dialog;
  for (const trigger of info.querySelectorAll('[data-connections]')) {
    trigger.onclick = () => {
      dialog = openFollowDialog(user, trigger.dataset.connections, counts, viewer?.id);
    };
  }
  let followed = false;
  let pending = false;
  let version = 0;

  function paint(stats) {
    counts = stats;
    dialog?.updateCounts(stats);
    info.querySelector('.following-count').textContent = stats.followingCount ?? 0;
    followers.textContent = formatFollowerCount(stats.followerCount);
    followers.title = String(stats.followerCount ?? 0);
    if (!button) return;
    followed = Boolean(stats.followedByMe);
    bind(button, followed ? 'unfollow' : 'follow');
    button.classList.toggle('button--primary', !followed);
    button.classList.toggle('button--secondary', followed);
  }

  async function refresh() {
    if (!info.isConnected) {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      return;
    }
    if (pending || document.hidden) return;
    const current = ++version;
    try {
      const stats = await accountRequest(path + '/follow-stats');
      if (info.isConnected && current === version) paint(stats);
    } catch {
      // 短暂断网时保留最后确认的数据，下一次同步重试。
    }
  }

  paint(user);
  const timer = setInterval(refresh, 5000);
  window.addEventListener('focus', refresh);
  if (own) return;
  button.onclick = async () => {
    if (pending) return;
    if (!viewer) {
      location.hash = '#/login?user=' + encodeURIComponent(user.id);
      return;
    }
    pending = true;
    ++version;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const stats = await accountRequest(path + '/follow', {}, followed ? 'DELETE' : 'PUT');
      if (info.isConnected) paint(stats);
    } catch (error) {
      if (!info.isConnected) return;
      showToast(error.message, { type: 'error' });
      if (error.status === 401) location.hash = '#/login?user=' + encodeURIComponent(user.id);
    } finally {
      pending = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  };
}

async function profilePage(user, viewer, activeTab = 'notes') {
  const own = user.id === viewer?.id;
  const page = shell(own ? 'profile' : () => t('userProfile', { name: user.nickname }), 'home');
  const returnTo = new URLSearchParams(location.hash.split('?')[1]).get('returnTo');
  if (/^#\/notification(?:\?type=(?:all|likes|comments))?$/.test(returnTo)) {
    page.querySelector('.back-link').href = returnTo;
  }
  if (history.state?.fromSearch) {
    const back = page.querySelector('.back-link');
    back.href = '#/search';
    back.dataset.i18nAttr = 'aria-label:backToSearch';
    back.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.back();
    };
  }
  page.classList.add('account-profile');
  const info = document.createElement('div');
  info.className = 'account-info';
  info.innerHTML = `<div class="account-row"><img data-i18n-attr="alt:avatar"></div>
    <h2></h2><p class="bio"></p><div class="tags"></div>
    <div class="follow-stats" aria-live="polite">
      <button type="button" data-connections="following" aria-haspopup="dialog"><strong class="following-count"></strong> <span data-i18n="following"></span></button>
      <button type="button" data-connections="followers" aria-haspopup="dialog"><strong class="follower-count"></strong> <span data-i18n="followers"></span></button>
    </div>`;
  info.querySelector('img').src = user.avatarUrl;
  info.querySelector('h2').textContent = user.nickname;
  info.querySelector('.bio').textContent = user.bio;
  for (const tag of user.interests) {
    const chip = document.createElement('span');
    chip.textContent = tag;
    info.querySelector('.tags').append(chip);
  }
  if (own) {
    info.querySelector('.account-row').insertAdjacentHTML('beforeend', `
      <a class="button button--secondary" href="#/settings" data-i18n="edit"></a>
      <button class="logout" data-i18n="logout"></button>
      <button type="button" class="settings-trigger" aria-haspopup="dialog" data-i18n-attr="aria-label:settings">
        <img class="settings-icon" src="/logo/settings.svg" alt="">
      </button>`);
    const logout = async () => {
      try {
        await accountRequest('/auth/logout', {});
        location.hash = '#/home';
      } catch (ex) { showToast(ex.message); }
    };
    info.querySelector('.logout').onclick = logout;
    info.querySelector('.settings-trigger').onclick = () => openSettings(logout);
    if (user.role === 'admin') info.insertAdjacentHTML('beforeend', '<a class="manage" href="#/admin" data-i18n="manage"></a>');
  } else {
    info.insertAdjacentHTML('beforeend', `
      <div class="profile-actions">
        <a class="button button--secondary direct-message" data-i18n="directMessage"></a>
        <button type="button" class="button follow-toggle"></button>
      </div>`);
    info.querySelector('.direct-message').href = '#/message?peer=' + encodeURIComponent(user.id) + '&from=profile';
  }
  bindFollowStats(info, user, own, viewer);
  page.append(info);
  mountActivity(page, user, own, activeTab, viewer?.id);
  return page;
}

// 只保留返回位置，返回时重新获取访问者最新的点赞、收藏和可见范围。
let lastVisit = null;

function mountActivity(page, user, own, tab, viewerId) {
  const profileId = own ? null : user.id;
  let tabs = createProfileTabs(tab, {}, profileId);
  const panel = document.createElement('section');
  const status = document.createElement('div');
  status.className = 'profile-status';
  status.setAttribute('role', 'status');
  page.append(tabs, panel, status);
  const query = new URLSearchParams(location.hash.split('?')[1]);
  let type = query.get('type');
  let counts;
  const restore = lastVisit?.hash === location.hash && lastVisit.viewerId === viewerId ? lastVisit : null;
  lastVisit = null;

  function action(label, callback, failed = false) {
    const button = document.createElement('button');
    button.type = 'button';
    bind(button, label);
    button.onclick = callback;
    status.replaceChildren();
    if (failed) {
      const message = document.createElement('span');
      bind(message, 'listError');
      status.append(message);
    }
    status.append(button);
  }

  function loading() {
    const text = document.createElement('span');
    bind(text, 'loading');
    status.replaceChildren(text);
  }

  async function start() {
    loading();
    try {
      counts = await getActivityCounts(profileId);
    } catch {
      action('retry', start, true);
      return;
    }
    const updated = createProfileTabs(tab, counts, profileId);
    tabs.replaceWith(updated);
    tabs = updated;
    if (!['post', 'reply'].includes(type)) {
      type = counts.replies && counts.comments === counts.replies ? 'reply' : 'post';
    }
    showList(restore);
  }

  function showList(position) {
    panel.replaceChildren();
    if (own && tab !== 'notes') {
      const hint = document.createElement('p');
      hint.className = 'profile-hint';
      bind(hint, 'visibilityHint');
      panel.append(hint);
    }
    const comments = tab === 'comments';
    if (comments) {
      panel.className = 'profile-comments';
      bind(panel, own ? 'myComments' : 'theirComments', {}, 'aria-label');
      panel.append(commentFilters(counts, type, next => {
        type = next;
        const href = profileHref(profileId, tab) + (own ? '?' : '&') + 'type=' + type;
        history.replaceState(history.state, '', href);
        showList(null);
        panel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      }));
    }
    const list = document.createElement('div');
    list.className = comments ? 'comment-history' : 'post-feed';
    panel.append(list);
    let cursor = null;
    let pages = 0;
    let busy = false;
    const empty = () => profileEmptyFor(comments && type === 'reply' ? 'replies' : tab, own);

    function changed(key, post, selected) {
      if (!own || !panel.contains(list)) return;
      counts[key] = Math.max(0, counts[key] + (selected ? 1 : -1));
      tabs.querySelector('[data-tab-count="' + key + '"]').textContent = String(counts[key]);
      if (tab !== key || selected) return;
      for (const card of list.children) {
        if (card.dataset.postId === post.id) { card.remove(); break; }
      }
      if (!list.children.length && !busy) {
        if (cursor) more();
        else list.append(empty());
      }
    }

    const options = {
      onLikeChange: ({ post, liked }) => changed('likes', post, liked),
      onBookmarkChange: ({ post, bookmarkedByMe }) => changed('bookmarks', post, bookmarkedByMe),
    };
    list.addEventListener('click', event => {
      if (event.target.closest('a[href^="#/post?"]') ||
          (event.target.closest('.note-card') && !event.target.closest('a,button'))) {
        lastVisit = { hash: location.hash, viewerId, pages, y: window.scrollY };
      }
    }, true);

    async function more() {
      if (busy) return;
      busy = true;
      loading();
      try {
        do {
          const data = await getActivityPage({ userId: user.id, own, tab, type, cursor });
          if (!panel.contains(list)) return;
          for (const item of data.items) {
            const card = comments ? createProfileCommentCard(item, user) : createPostCard(item, options);
            for (const link of card.querySelectorAll('a[href^="#/post?"]')) {
              link.href += '&returnTo=' + encodeURIComponent(location.hash);
            }
            list.append(card);
          }
          pages++;
          cursor = data.nextCursor;
        } while (cursor && pages < (position?.pages ?? 1));
        if (!list.children.length) list.append(empty());
        if (cursor) action('loadMore', more);
        else status.replaceChildren();
        if (position) {
          const y = position.y;
          position = null;
          requestAnimationFrame(() => { if (list.isConnected) window.scrollTo(0, y); });
        }
      } catch {
        if (panel.contains(list)) action('retry', more, true);
      } finally {
        busy = false;
      }
    }
    more();
  }
  start();
}

async function adminPage() {
  const page = shell('admin', 'profile');
  const { items } = await accountRequest('/admin/users');
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'text-input student-search';
  bind(search, 'findStudent', {}, 'placeholder');
  bind(search, 'findStudent', {}, 'aria-label');
  const empty = document.createElement('p');
  empty.className = 'feed-empty';
  bind(empty, items.length ? 'noMatches' : 'noStudents');
  const list = document.createElement('div');
  page.append(search, empty, list);
  function filterStudents() {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    for (const row of list.children) {
      row.hidden = !row.dataset.search.includes(query);
      if (!row.hidden) matches++;
    }
    empty.hidden = matches > 0;
  }
  search.oninput = filterStudents;
  for (let student of items) {
    const row = document.createElement('section');
    row.className = 'student';
    row.innerHTML = `<strong></strong><p></p><div class="account-row"><button data-action="status"></button>
      <button data-action="reset-profile" data-i18n="resetProfile"></button><button data-action="reset-code" data-i18n="issueCode"></button></div>
      <output></output>`;
    function update() {
      row.dataset.search = (student.studentId + ' ' + student.nickname).toLowerCase();
      row.querySelector('strong').textContent = student.nickname;
      bind(row.querySelector('p'), () => student.studentId + ' · ' + t(student.banned ? 'banned' : 'active'));
      bind(row.querySelector('[data-action=status]'), student.banned ? 'unban' : 'ban');
      row.querySelector('[data-action=reset-code]').disabled = student.banned;
    }
    update();
    row.onclick = async event => {
      const action = event.target.dataset.action;
      if (!action || !confirm(t('adminConfirm', { name: student.nickname, action: event.target.textContent }))) return;
      const output = row.querySelector('output');
      const status = action === 'status';
      event.target.disabled = true;
      try {
        const result = await accountRequest('/admin/users/' + student.id + '/' + action,
          status ? { banned: !student.banned } : {}, status ? 'PATCH' : 'POST');
        if (result.code) bind(output, 'codeValid', { code: result.code });
        else {
          student = result;
          bind(output, 'updated');
        }
      } catch (ex) { feedback(output, ex.message); }
      finally {
        event.target.disabled = false;
        update();
      }
    };
    list.append(row);
  }
  filterStudents();
  return page;
}

export async function accountPage(mode, id, requestedTab) {
  const requestedRoute = location.hash;
  const user = await getCurrentUser();
  if (requestedRoute !== location.hash) return document.createDocumentFragment();
  if (mode === 'user') {
    const tab = ['comments', 'likes'].includes(requestedTab) ? requestedTab : 'notes';
    if (user && id === user.id) {
      const type = new URLSearchParams(location.hash.split('?')[1]).get('type');
      location.replace(profileHref(null, tab) + (tab === 'comments' && type === 'reply' ? '?type=reply' : ''));
      return document.createDocumentFragment();
    }
    if (id && /^[\w-]+$/.test(id)) {
      try {
        const author = await accountRequest('/users/' + id);
        return profilePage(author, user, tab);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    const page = shell('user', 'home');
    page.insertAdjacentHTML('beforeend', '<p class="feed-empty" data-i18n="unavailable"></p>');
    return page;
  }
  if (!user && !['register', 'forgot', 'login'].includes(mode)) {
    location.replace('#/login');
    return document.createDocumentFragment();
  }
  if (!user) return accountForm(mode);
  if (mode === 'admin' && user.role === 'admin') return adminPage();
  if (mode === 'settings') return accountForm(mode, user);
  const tab = { 'profile-comments': 'comments', 'profile-likes': 'likes', 'profile-bookmarks': 'bookmarks' }[mode] ?? 'notes';
  return profilePage(user, user, tab);
}
