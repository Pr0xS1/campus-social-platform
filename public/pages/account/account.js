import { accountRequest, getCurrentUser } from '../../services/sessionService.js';
import { getMyComments, getMyLikedPosts, getPostsByAuthor } from '../../services/postService.js';
import { renderPosts } from '../../components/post-card/post-card.js';
import { showToast } from '../../components/toast/toast.js';
import { getNoteTheme, getNoteTitle } from '../../utils/note.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';

const titles = { login: '登录 Litchi', register: '创建账号', forgot: '找回密码', settings: '编辑资料', admin: '账号管理' };
const logo = '/logo/litchi.svg';

function field(name, label, options = '') {
  return `<label>` + label + `<input class="text-input" name="` + name + `" ` + options + `></label>`;
}

function shell(title, back) {
  const page = document.createElement('section');
  page.className = 'subpage account';
  page.innerHTML = `<header class="subpage-heading">
    <a class="back-link" aria-label="返回" href="#/` + back + `">‹</a><h1></h1></header>`;
  page.querySelector('h1').textContent = title;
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
    'autocomplete="username" inputmode="numeric" pattern="[0-9]{6,16}" title="6 至 16 位数字" placeholder="6 至 16 位数字" required';
  if (login) form.innerHTML = `<img class="account-logo" src="/logo/litchi.svg" alt=""><h2>欢迎回来</h2>`;
  if (forgot) form.innerHTML = '<p class="form-hint">请向管理员领取一次性验证码，10 分钟内有效。</p>';
  if (!editing) {
    form.innerHTML += field('studentId', login ? '学号或管理员账号' : '学号', numberOptions);
    if (forgot) form.innerHTML += field('code', '验证码', 'required autocomplete="one-time-code"');
    form.innerHTML += `<label>` + (forgot ? '新密码' : '密码') + `<span class="password-box">
      <input class="text-input" type="password" name="password" required minlength="8" maxlength="128"
        placeholder="至少 8 位" autocomplete="` + (login ? 'current-password' : 'new-password') + `">
      <button type="button" class="toggle">显示</button></span></label>`;
  }
  if (login) form.innerHTML += `<div class="account-row"><label class="remember">
    <input name="rememberMe" type="checkbox">记住我</label><a href="#/forgot">忘记密码？</a></div>`;
  if (withProfile) {
    form.innerHTML += `<div class="avatar-picker"><img alt="头像预览">
      <label class="button button--secondary">选择头像<input class="visually-hidden" name="photo" type="file"
        accept="image/jpeg,image/png,image/webp"></label></div>` +
      field('nickname', '昵称', 'required maxlength="24" placeholder="大家怎么称呼你？"') +
      `<label>个人简介<textarea class="text-input" name="bio" maxlength="160" placeholder="介绍一下自己"></textarea></label>` +
      field('interests', '兴趣标签', 'placeholder="用逗号分隔，如摄影、跑步"');
  }
  const submitLabel = { login: '登录', register: '注册并登录', forgot: '重设密码', settings: '保存修改' };
  form.innerHTML += `<p class="form-error" role="alert"></p><button class="button button--primary" type="submit">` +
    submitLabel[mode] + '</button>';
  if (login) form.innerHTML += '<p class="account-switch">还没有账号？ <a href="#/register">立即注册</a></p>';
  if (mode === 'register') form.innerHTML += '<a class="account-switch" href="#/login">已有账号，去登录</a>';
  const fields = form.elements;
  const error = form.querySelector('[role=alert]');
  const submit = form.querySelector('[type=submit]');
  const toggle = form.querySelector('.toggle');
  if (toggle) toggle.onclick = () => {
    const visible = fields.password.type === 'text';
    fields.password.type = visible ? 'password' : 'text';
    toggle.textContent = visible ? '显示' : '隐藏';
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
      error.textContent = '';
      submit.disabled = fields.photo.disabled = true;
      try {
        avatarUrl = await cropAvatar(file);
        image.src = avatarUrl;
      } catch (ex) {
        error.textContent = ex.name === 'InvalidStateError' ? '图片无法读取，请重新选择' : ex.message;
      } finally {
        submit.disabled = fields.photo.disabled = false;
      }
    };
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    error.textContent = '';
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
      location.hash = forgot ? '#/login' : '#/profile';
    } catch (ex) {
      error.textContent = ex.message;
    } finally {
      submit.disabled = false;
    }
  };
  page.append(form);
  return page;
}

function createProfileTabs(activeTab, counts) {
  const tabs = [
    ['notes', '动态', counts.notes, '#/profile'],
    ['comments', '评论', counts.comments, '#/profile/comments'],
    ['likes', '点赞', counts.likes, '#/profile/likes'],
  ];
  const nav = document.createElement('nav');
  nav.className = 'profile-tabs';
  nav.setAttribute('aria-label', '我的动态分类');
  for (const [key, label, count, href] of tabs) {
    const link = document.createElement('a');
    link.className = 'profile-tab';
    link.href = href;
    if (key === activeTab) link.setAttribute('aria-current', 'page');
    const title = document.createElement('span');
    title.className = 'profile-tab-label';
    title.textContent = label;
    const badge = document.createElement('span');
    badge.className = 'profile-tab-count';
    badge.dataset.tabCount = key;
    badge.textContent = String(count);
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
  heading.textContent = title;
  const text = document.createElement('p');
  text.textContent = description;
  const link = document.createElement('a');
  link.href = href;
  link.className = primary ? 'button button--primary' : 'button button--secondary';
  link.textContent = action;
  empty.append(image, heading, text, link);
  return empty;
}

function createProfileCommentCard(comment, user) {
  const post = comment.post;
  const card = document.createElement('article');
  card.className = 'profile-comment-card';

  const header = document.createElement('header');
  header.className = 'profile-comment-head';
  const avatar = document.createElement('img');
  avatar.className = 'profile-comment-avatar';
  avatar.src = user.avatarUrl;
  avatar.alt = '';
  const name = document.createElement('strong');
  name.className = 'profile-comment-name';
  name.textContent = user.nickname;
  const time = document.createElement('time');
  time.className = 'profile-comment-time';
  const attribute = toDateTimeAttribute(comment.createdAt);
  if (attribute) time.dateTime = attribute;
  time.textContent = formatRelativeTime(comment.createdAt);
  time.title = formatDateTime(comment.createdAt);
  header.append(avatar, name, time);

  const content = document.createElement('p');
  content.className = 'profile-comment-text';
  content.textContent = comment.content;

  const preview = document.createElement('a');
  preview.className = 'profile-comment-post';
  preview.href = '#/post?id=' + encodeURIComponent(post.id);
  let thumbnail;
  if (post.imageUrls?.length) {
    thumbnail = document.createElement('img');
    thumbnail.className = 'profile-comment-thumb';
    thumbnail.src = post.imageUrls[0];
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
  } else {
    thumbnail = document.createElement('span');
    thumbnail.className = 'profile-comment-thumb profile-comment-thumb--text note-cover--' + getNoteTheme(post.id);
    thumbnail.textContent = '“';
    thumbnail.setAttribute('aria-hidden', 'true');
  }
  const info = document.createElement('span');
  info.className = 'profile-comment-post-info';
  const label = document.createElement('span');
  label.className = 'profile-comment-post-label';
  label.textContent = `来自 ${post.author?.nickname ?? '同学'} 的动态`;
  const title = document.createElement('strong');
  title.className = 'profile-comment-post-title';
  title.textContent = getNoteTitle(post.content) || '图片动态';
  info.append(label, title);
  preview.append(thumbnail, info);

  card.append(header, content, preview);
  return card;
}

function renderProfileComments(comments, user) {
  if (!comments.length) {
    return createProfileEmpty({
      icon: '/logo/comment.svg',
      title: '还没有发表过评论',
      description: '打开一条感兴趣的动态，在详情页留下你的第一条评论吧。',
      href: '#/home',
      action: '去首页逛逛',
    });
  }
  const list = document.createElement('section');
  list.className = 'profile-comments';
  list.setAttribute('aria-label', '我的评论');
  list.append(...comments.map((comment) => createProfileCommentCard(comment, user)));
  return list;
}

function profileEmptyFor(tab) {
  if (tab === 'comments') {
    return createProfileEmpty({
      icon: '/logo/comment.svg',
      title: '还没有发表过评论',
      description: '打开一条感兴趣的动态，在详情页留下你的第一条评论吧。',
      href: '#/home',
      action: '去首页逛逛',
    });
  }
  if (tab === 'likes') {
    return createProfileEmpty({
      icon: '/logo/like.svg',
      title: '还没有点赞过动态',
      description: '遇到喜欢的校园瞬间，就为它点亮一颗小爱心吧。',
      href: '#/home',
      action: '去首页逛逛',
    });
  }
  return createProfileEmpty({
    icon: '/logo/publish.svg',
    title: '还没有发布动态',
    description: '把此刻的校园生活记录下来，发布你的第一条图文笔记吧。',
    href: '#/publish',
    action: '发布第一条动态',
    primary: true,
  });
}

async function profilePage(user, activeTab = 'notes') {
  const page = shell('个人主页', 'home');
  page.classList.add('account-profile');
  const info = document.createElement('div');
  info.className = 'account-info';
  info.innerHTML = `<div class="account-row"><img alt="头像"><a class="button button--secondary" href="#/settings">编辑资料</a>
    <button class="logout">退出登录</button></div><h2></h2><p class="bio"></p><div class="tags"></div>`;
  info.querySelector('img').src = user.avatarUrl;
  info.querySelector('h2').textContent = user.nickname;
  info.querySelector('.bio').textContent = user.bio;
  for (const tag of user.interests) {
    const chip = document.createElement('span');
    chip.textContent = tag;
    info.querySelector('.tags').append(chip);
  }
  info.querySelector('.logout').onclick = async () => {
    try {
      await accountRequest('/auth/logout', {});
      location.hash = '#/home';
    } catch (ex) { showToast(ex.message); }
  };
  if (user.role === 'admin') info.insertAdjacentHTML('beforeend', '<a class="manage" href="#/admin">管理学生账号 ›</a>');
  const [posts, comments, likedPosts] = await Promise.all([
    getPostsByAuthor(user.id),
    getMyComments(),
    getMyLikedPosts(),
  ]);
  const tabs = createProfileTabs(activeTab, {
    notes: posts.length,
    comments: comments.length,
    likes: likedPosts.length,
  });
  page.append(info, tabs);

  if (activeTab === 'comments') {
    page.append(renderProfileComments(comments, user));
    return page;
  }
  if (activeTab === 'likes' && !likedPosts.length) {
    page.append(profileEmptyFor('likes'));
    return page;
  }
  if (activeTab === 'notes' && !posts.length) {
    page.append(profileEmptyFor('notes'));
    return page;
  }

  let likesTotal = likedPosts.length;
  let feed = null;
  function handleLikeChange({ post, liked }) {
    likesTotal = Math.max(0, likesTotal + (liked ? 1 : -1));
    const count = tabs.querySelector('[data-tab-count="likes"]');
    if (count) count.textContent = String(likesTotal);
    if (activeTab !== 'likes' || liked || !feed) return;
    const card = [...feed.querySelectorAll('.note-card')].find((item) => item.dataset.postId === String(post.id));
    card?.remove();
    if (!feed.querySelector('.note-card')) {
      const empty = profileEmptyFor('likes');
      feed.replaceWith(empty);
      feed = null;
    }
  }

  feed = renderPosts(activeTab === 'notes' ? posts : likedPosts, { onLikeChange: handleLikeChange });
  page.append(feed);
  return page;
}

async function adminPage() {
  const page = shell('账号管理', 'profile');
  const { items } = await accountRequest('/admin/users');
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'text-input student-search';
  search.placeholder = '搜索学号或昵称';
  search.setAttribute('aria-label', search.placeholder);
  const empty = document.createElement('p');
  empty.className = 'feed-empty';
  empty.textContent = items.length ? '没有匹配的学生账号' : '暂无学生账号';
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
      <button data-action="reset-profile">重置资料</button><button data-action="reset-code">生成验证码</button></div>
      <output></output>`;
    function update() {
      row.dataset.search = (student.studentId + ' ' + student.nickname).toLowerCase();
      row.querySelector('strong').textContent = student.nickname;
      row.querySelector('p').textContent = student.studentId + (student.banned ? ' · 已封禁' : ' · 正常');
      row.querySelector('[data-action=status]').textContent = student.banned ? '解封' : '封禁';
      row.querySelector('[data-action=reset-code]').disabled = student.banned;
    }
    update();
    row.onclick = async event => {
      const action = event.target.dataset.action;
      if (!action || !confirm('确定为 ' + student.nickname + ' 执行“' + event.target.textContent + '”吗？')) return;
      const output = row.querySelector('output');
      const status = action === 'status';
      event.target.disabled = true;
      try {
        const result = await accountRequest('/admin/users/' + student.id + '/' + action,
          status ? { banned: !student.banned } : {}, status ? 'PATCH' : 'POST');
        if (result.code) output.textContent = '一次性验证码（10 分钟有效） ' + result.code;
        else {
          student = result;
          output.textContent = '已更新';
        }
      } catch (ex) { output.textContent = ex.message; }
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

export async function accountPage(mode) {
  const requestedRoute = location.hash;
  const user = await getCurrentUser();
  if (requestedRoute !== location.hash) return document.createDocumentFragment();
  if (!user && !['register', 'forgot', 'login'].includes(mode)) {
    location.replace('#/login');
    return document.createDocumentFragment();
  }
  if (!user) return accountForm(mode);
  if (mode === 'admin' && user.role === 'admin') return adminPage();
  if (mode === 'settings') return accountForm(mode, user);
  const tab = { 'profile-comments': 'comments', 'profile-likes': 'likes' }[mode] ?? 'notes';
  return profilePage(user, tab);
}
