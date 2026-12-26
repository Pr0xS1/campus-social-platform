import { createNavigation } from './components/navigation/navigation.js';
import { homePage } from './pages/home/home.js';
import { followingPage } from './pages/following/following.js';
import { publishPage } from './pages/publish/publish.js';
import { postPage } from './pages/post/post.js';
import { placeholder } from './pages/placeholder.js';
import { accountPage } from './pages/account/account.js';

// 新页面接入时，替换对应的 render 即可。
const routes = {
  home:         { label: '首页', render: homePage },
  following:    { label: '关注', render: followingPage },
  publish:      { label: '发布', render: publishPage },
  post:         { label: '动态详情', render: postPage, hidden: true },
  message:      { label: '私信', render: () => placeholder() },
  notification: { label: '通知', render: () => placeholder() },
  profile:      { label: '个人主页', render: () => accountPage('profile') },
  'profile/comments': { label: '我的评论', hidden: true, render: () => accountPage('profile-comments') },
  'profile/likes':    { label: '我的点赞', hidden: true, render: () => accountPage('profile-likes') },
  login:        { label: '登录', hidden: true, render: () => accountPage('login') },
  register:     { label: '注册', hidden: true, render: () => accountPage('register') },
  forgot:       { label: '找回密码', hidden: true, render: () => accountPage('forgot') },
  settings:     { label: '编辑资料', hidden: true, render: () => accountPage('settings') },
  admin:        { label: '账号管理', hidden: true, render: () => accountPage('admin') },
};

const page = document.querySelector('#page');
const selectNav = createNavigation(document.querySelector('nav'), routes);
let revision = 0;

async function renderRoute() {
  const [name, query] = location.hash.slice(2).split('?');
  if (!location.hash.startsWith('#/') || !Object.hasOwn(routes, name)) {
    history.replaceState(null, '', '#/home');
    return renderRoute();
  }

  const current = ++revision;
  const route = routes[name];
  const profileRoute = ['login', 'register', 'forgot', 'settings', 'admin', 'profile/comments', 'profile/likes'];
  selectNav(profileRoute.includes(name) ? 'profile' : name);
  document.title = route.label + ' · Litchi';
  page.setAttribute('aria-label', route.label);
  page.setAttribute('aria-busy', 'true');

  try {
    const content = await route.render(new URLSearchParams(query));
    // 切换页面后，忽略之前页面迟到的数据。
    if (current !== revision) return;
    page.replaceChildren(content);
  } catch (error) {
    if (current !== revision) return;
    console.error(error);
    page.replaceChildren(placeholder('页面加载失败，请刷新重试'));
  }
  page.removeAttribute('aria-busy');
  window.scrollTo(0, 0);
}

history.scrollRestoration = 'manual';
window.addEventListener('hashchange', renderRoute);
renderRoute();
