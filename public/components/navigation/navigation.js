// 普通状态使用 logo/ 中的线框图标，选中状态使用对应实心轮廓。
const activePaths = {
  home: 'M2 10Q2 9 3 8L10 2.4Q12 1 14 2.4L21 8Q22 9 22 10V19.5Q22 22 19.5 22H14V15A2 2 0 0 0 10 15V22H4.5Q2 22 2 19.5Z',
  following: 'M9 2.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10M1 21v-1a8 6.5 0 0 1 16 0v1ZM14 3.5a6.6 6.6 0 0 1 0 8 4.3 4.3 0 1 0 0-8M16 13.6Q19 16 19 21H23Q23 14.5 16 13.6',
  publish: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22M11 6h2v5h5v2h-5v5h-2v-5H6v-2h5Z',
  message: 'M22.5 1.5 1 10l8.2 3.5L19 5l-8.5 9.8L14 23Z',
  notification: 'M11 2h2v1Q19 4 19 10Q19 14 21 16Q22.5 19 19 19H5Q1.5 19 3 16Q5 14 5 10Q5 4 11 3ZM9 20a3 3 0 0 0 6 0Z',
  profile: 'M12 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10M3 22v-1a9 7.5 0 0 1 18 0v1Z',
};

export function createNavigation(nav, routes) {
  for (const [name, { label, hidden }] of Object.entries(routes)) {
    if (hidden) continue;
    const link = document.createElement('a');
    link.href = '#/' + name;
    link.dataset.route = name;
    link.dataset.i18nAttr = 'aria-label:' + label;
    link.innerHTML = `
      <img src="./logo/${name}.svg" alt="">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" fill-rule="evenodd" d="${activePaths[name]}"/>
      </svg>
      <span data-i18n="${label}"></span>`;
    nav.append(link);
  }

  return function selectNav(name) {
    for (const link of nav.children) {
      if (link.dataset.route === name) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };
}
