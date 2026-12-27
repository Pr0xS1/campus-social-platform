import { bind, language, localize, setPreference, theme } from '../../services/preferenceService.js';

const choices = {
  language: [['zh-CN', '简体中文'], ['en-US', 'English']],
  theme: [['light', 'light', 'sun'], ['dark', 'dark', 'moon']],
};

function icon(name) {
  return `<img class="settings-icon" src="/logo/${name}.svg" alt="">`;
}

function createDialog(className, title) {
  const dialog = document.createElement('dialog');
  dialog.className = 'settings-dialog ' + className;
  dialog.setAttribute('aria-labelledby', className + '-title');
  dialog.innerHTML = `<header>
    <h2 id="${className}-title" data-i18n="${title}"></h2>
    <button type="button" class="settings-close" data-i18n-attr="aria-label:close" autofocus>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </button>
  </header>`;
  const close = () => dialog.close();
  dialog.querySelector('.settings-close').onclick = close;
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right ||
        event.clientY < r.top || event.clientY > r.bottom) close();
  };
  window.addEventListener('hashchange', close);
  dialog.onclose = () => {
    window.removeEventListener('hashchange', close);
    dialog.remove();
  };
  document.body.append(dialog);
  return dialog;
}

function openChoice(type) {
  const current = type === 'language' ? language() : theme();
  const dialog = createDialog('settings-choice', type === 'language' ? 'chooseLanguage' : 'chooseTheme');
  for (const [value, label, symbol] of choices[type]) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'settings-option';
    item.dataset.value = value;
    item.setAttribute('aria-pressed', String(value === current));
    if (symbol) item.innerHTML = icon(symbol) + `<span data-i18n="${label}"></span>`;
    else {
      item.lang = value;
      item.textContent = label;
    }
    if (value === current) item.insertAdjacentHTML('beforeend', icon('check'));
    item.onclick = () => {
      setPreference(type, value);
      dialog.close();
    };
    dialog.append(item);
  }
  localize(dialog);
  dialog.showModal();
}

function addPreferences(container, showValues) {
  for (const type of ['language', 'theme']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.preference = type;
    button.setAttribute('aria-haspopup', 'dialog');
    button.innerHTML = (type === 'theme' ? icon('sun') + icon('moon') : icon('language'))
      + `<span data-i18n="${type}"></span>`;
    if (showValues) {
      button.insertAdjacentHTML('beforeend', '<span class="setting-value"></span><span aria-hidden="true">›</span>');
      const value = button.querySelector('.setting-value');
      if (type === 'language') bind(value, () => language() === 'en-US' ? 'English' : '简体中文');
      else value.dataset.i18n = theme();
    }
    button.onclick = () => openChoice(type);
    container.append(button);
  }
}

export function initSettings() {
  const desktop = document.createElement('div');
  desktop.className = 'desktop-settings';
  addPreferences(desktop, false);
  document.querySelector('.sidebar').append(desktop);
  window.addEventListener('litchi-preference', () => {
    const drawer = document.querySelector('.settings-drawer[open]');
    if (drawer) {
      drawer.querySelector('[data-preference="theme"] .setting-value').dataset.i18n = theme();
      localize(drawer);
    }
  });
}

export function openSettings(logout) {
  const drawer = createDialog('settings-drawer', 'settings');
  addPreferences(drawer, true);
  const exit = document.createElement('button');
  exit.className = 'settings-logout';
  exit.innerHTML = icon('logout') + '<span data-i18n="logout"></span>';
  exit.onclick = () => {
    drawer.close();
    logout();
  };
  drawer.append(exit);
  localize(drawer);
  drawer.showModal();
}
