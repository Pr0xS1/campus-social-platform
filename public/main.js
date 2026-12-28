import { t, localize, bind } from './services/preferenceService.js';
import { initSettings } from './components/settings/settings.js';
import { createNavigation } from './components/navigation/navigation.js';
import { homePage } from './pages/home/home.js';
import { searchPage } from './components/user-search/user-search.js';
import { followingPage } from './pages/following/following.js';
import { publishPage } from './pages/publish/publish.js';
import { postPage } from './pages/post/post.js';
import { messagePage } from './pages/message/message.js';
import { notificationPage } from './pages/notification/notification.js';
import { initUnread } from './services/messageService.js';
import { accountPage } from './pages/account/account.js';

// 新页面接入时，替换对应的 render 即可。
const routes = {
  home:         { label: 'home', render: homePage },
  search:       { label: 'searchUsers', render: searchPage, hidden: true },
  following:    { label: 'following', render: followingPage },
  publish:      { label: 'publish', render: publishPage },
  post:         { label: 'post', render: postPage, hidden: true },
  message:      { label: 'message', render: messagePage },
  notification: { label: 'notification', render: notificationPage },
  profile:      { label: 'profile', render: () => accountPage('profile') },
  'profile/comments': { label: 'myComments', hidden: true, render: () => accountPage('profile-comments') },
  'profile/likes':    { label: 'myLikes', hidden: true, render: () => accountPage('profile-likes') },
  'profile/bookmarks': { label: 'myBookmarks', hidden: true, render: () => accountPage('profile-bookmarks') },
  user:         { label: 'user', hidden: true, render: params => accountPage('user', params.get('id'), params.get('tab')) },
  login:        { label: 'login', hidden: true, render: () => accountPage('login') },
  register:     { label: 'register', hidden: true, render: () => accountPage('register') },
  forgot:       { label: 'forgot', hidden: true, render: () => accountPage('forgot') },
  settings:     { label: 'edit', hidden: true, render: () => accountPage('settings') },
  admin:        { label: 'admin', hidden: true, render: () => accountPage('admin') },
};

const page = document.querySelector('#page');
const selectNav = createNavigation(document.querySelector('nav'), routes);
initSettings();
initUnread(document.querySelector('nav [data-route="message"]'), document.querySelector('nav [data-route="notification"]'));
localize();
let revision = 0;
let routeController;
let currentRoute;
function updateTitle() {
  if (!currentRoute) return;
  const title = t(currentRoute.label);
  document.title = title + ' · Litchi';
  page.setAttribute('aria-label', title);
}
window.addEventListener('litchi-preference', updateTitle);

async function renderRoute() {
  const [name, query] = location.hash.slice(2).split('?');
  if (!location.hash.startsWith('#/') || !Object.hasOwn(routes, name)) {
    history.replaceState(null, '', '#/home');
    return renderRoute();
  }

  const current = ++revision;
  routeController?.abort();
  routeController = new AbortController();
  const route = routes[name];
  const profileRoute = ['login', 'register', 'forgot', 'settings', 'admin', 'profile/comments', 'profile/likes', 'profile/bookmarks'];
  selectNav(profileRoute.includes(name) ? 'profile' : name === 'search' ? 'home' : name);
  currentRoute = route;
  updateTitle();
  page.setAttribute('aria-busy', 'true');

  try {
    const content = await route.render(new URLSearchParams(query), routeController.signal, navigate);
    // 切换页面后，忽略之前页面迟到的数据。
    if (current !== revision) return;
    page.replaceChildren(content);
    localize(page);
    if (name === 'search') page.querySelector('input[autofocus]')?.focus({ preventScroll: true });
  } catch (error) {
    if (current !== revision) return;
    console.error(error);
    const tip = document.createElement('p');
    tip.className = 'placeholder';
    bind(tip, 'failed');
    page.replaceChildren(tip);
  }
  page.removeAttribute('aria-busy');
  window.scrollTo(0, name === 'home' ? history.state?.homeScroll ?? 0 : 0);
}

// 在同一次点击中挂载搜索框，以便手机浏览器允许聚焦并唤起键盘。
function navigate(hash, state) {
  history.pushState(state, '', hash);
  renderRoute();
}

history.scrollRestoration = 'manual';
window.addEventListener('hashchange', renderRoute);
renderRoute();
