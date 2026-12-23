let activeToast = null;
let hideTimer = 0;

export function showToast(message, { type = 'info', duration = 3200 } = {}) {
  if (!document.body) return;
  window.clearTimeout(hideTimer);
  activeToast?.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.textContent = message;
  document.body.append(toast);
  activeToast = toast;

  hideTimer = window.setTimeout(() => {
    toast.remove();
    if (activeToast === toast) activeToast = null;
  }, duration);
}
