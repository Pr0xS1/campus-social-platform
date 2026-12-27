import { bind, feedback } from '../../services/preferenceService.js';

let activeToast = null;
let hideTimer = 0;

export function showToast(message, { type = 'info', duration = 3200, action } = {}) {
  if (!document.body) return;
  window.clearTimeout(hideTimer);
  activeToast?.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const label = document.createElement('span');
  if (typeof message === 'function') bind(label, message);
  else feedback(label, message);
  toast.append(label);
  if (action) {
    const link = document.createElement('a');
    link.href = action.href;
    bind(link, action.label);
    link.onclick = () => toast.remove();
    toast.append(link);
  }
  document.body.append(toast);
  activeToast = toast;

  hideTimer = window.setTimeout(() => {
    toast.remove();
    if (activeToast === toast) activeToast = null;
  }, duration);
}
