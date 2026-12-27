import { bind, localize } from '../../services/preferenceService.js';

export function mediaUrl(url, size) {
  return /^\/uploads\/[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(url) ? url + '?size=' + size : url;
}

export function openViewer(post, index, trigger) {
  const urls = post.imageUrls;
  const dialog = document.createElement('dialog');
  dialog.className = 'media-viewer';
  bind(dialog, 'photoViewer', {}, 'aria-label');
  dialog.innerHTML = `
    <div class="viewer-top">
      <button class="viewer-close" autofocus data-i18n-attr="aria-label:close">×</button>
      <span class="viewer-count" aria-live="polite"></span>
      <a class="viewer-download"></a>
    </div>
    <div class="viewer-stage">
      <span role="status"></span>
    </div>
    <button class="viewer-prev" data-i18n-attr="aria-label:prevImage">‹</button>
    <button class="viewer-next" data-i18n-attr="aria-label:nextImage">›</button>
    <div class="viewer-tools">
      <button class="viewer-minus" data-i18n-attr="aria-label:zoomOut">−</button>
      <button class="viewer-reset" data-i18n-attr="aria-label:zoomReset title:zoomReset"></button>
      <button class="viewer-plus" data-i18n-attr="aria-label:zoomIn">+</button>
      <button class="viewer-original" data-i18n="showOriginal"></button>
    </div>`;
  localize(dialog);
  const find = selector => dialog.querySelector(selector);
  const stage = find('.viewer-stage');
  const status = find('[role=status]');
  const download = find('.viewer-download');
  const original = find('.viewer-original');
  const reset = find('.viewer-reset');
  const minus = find('.viewer-minus');
  const plus = find('.viewer-plus');
  const prev = find('.viewer-prev');
  const next = find('.viewer-next');
  prev.hidden = next.hidden = urls.length === 1;

  let photo;
  let scale = 1, fit = 1, offsetX = 0, offsetY = 0;
  const clamp = (value, max) => Math.max(-max, Math.min(max, value));
  function paint() {
    if (!photo || photo.hidden) return;
    const width = photo.naturalWidth * scale;
    const height = photo.naturalHeight * scale;
    offsetX = clamp(offsetX, Math.max(0, (width - stage.clientWidth) / 2));
    offsetY = clamp(offsetY, Math.max(0, (height - stage.clientHeight) / 2));
    photo.style.transform = 'translate(' + offsetX + 'px, ' + offsetY + 'px) scale(' + scale + ')';
    stage.classList.toggle('can-pan', scale > fit);
    reset.textContent = Math.round(scale * 100) + '%';
    minus.disabled = scale <= fit;
    plus.disabled = scale >= 4;
  }

  function resize(natural = false) {
    if (!photo || photo.hidden) return;
    fit = Math.min(1, stage.clientWidth / photo.naturalWidth, stage.clientHeight / photo.naturalHeight);
    scale = natural ? 1 : fit;
    offsetX = offsetY = 0;
    paint();
  }

  function zoom(factor, x = 0, y = 0) {
    if (!photo || photo.hidden) return;
    const target = Math.max(fit, Math.min(4, scale * factor));
    offsetX = x + (offsetX - x) * target / scale;
    offsetY = y + (offsetY - y) * target / scale;
    scale = target;
    paint();
  }

  function display(current, full = false) {
    index = (current + urls.length) % urls.length;
    const url = urls[index];
    const local = new URL(url, location.href).origin === location.origin;
    find('.viewer-count').textContent = (index + 1) + ' / ' + urls.length;
    download.href = mediaUrl(url, 'preview') === url ? url : url + '?download=1';
    download.toggleAttribute('download', local);
    download.target = local ? '_self' : '_blank';
    download.rel = 'noopener noreferrer';
    bind(download, local ? 'downloadOriginal' : 'openSource');
    original.disabled = full;
    minus.disabled = plus.disabled = reset.disabled = true;
    reset.textContent = '—';
    status.hidden = false;
    bind(status, 'loadingImage');
    photo?.remove();
    const image = new Image();
    photo = image;
    image.hidden = true;
    image.draggable = false;
    if (post.imageDescriptions?.[index]) image.alt = post.imageDescriptions[index];
    else bind(image, 'imageAlt', { name: post.author.nickname, n: index + 1 }, 'alt');
    image.onload = () => {
      if (image !== photo || !dialog.open) return;
      status.hidden = true;
      image.hidden = reset.disabled = false;
      resize(full);
    };
    image.onerror = () => {
      if (image !== photo) return;
      bind(status, 'loadFailed');
      original.disabled = false;
    };
    stage.append(image);
    image.src = full ? url : mediaUrl(url, 'preview');
  }

  const close = () => dialog.close();
  const step = delta => { if (urls.length > 1) display(index + delta); };
  find('.viewer-close').onclick = close;
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  minus.onclick = () => zoom(1 / 1.4);
  plus.onclick = () => zoom(1.4);
  reset.onclick = () => resize();
  original.onclick = () => display(index, true);
  dialog.onclick = event => { if (event.target === dialog) close(); };
  dialog.onkeydown = event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  stage.addEventListener('wheel', event => {
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15,
      event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2);
  }, { passive: false });

  // A single pointer changes slides at fit size or pans a zoomed photo.
  const points = new Map();
  let start;
  let backdropTap = false;
  // Close on click so the synthesized touch click cannot reach the post behind us.
  stage.onclick = () => { if (backdropTap) close(); };
  function distance() {
    const [a, b] = points.values();
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }
  stage.onpointerdown = event => {
    if (event.button !== 0 || points.size >= 2) return;
    backdropTap = false;
    stage.setPointerCapture(event.pointerId);
    points.set(event.pointerId, event);
    start = points.size === 1 ? event : null;
  };
  stage.onpointermove = event => {
    const last = points.get(event.pointerId);
    if (!last) return;
    const span = points.size === 2 ? distance() : 0;
    points.set(event.pointerId, event);
    if (span) {
      const [a, b] = points.values();
      const rect = stage.getBoundingClientRect();
      zoom(distance() / span, (a.clientX + b.clientX - rect.width) / 2 - rect.left,
        (a.clientY + b.clientY - rect.height) / 2 - rect.top);
    } else if (scale > fit) {
      offsetX += event.clientX - last.clientX;
      offsetY += event.clientY - last.clientY;
      paint();
    }
  };
  stage.onpointercancel = event => {
    points.delete(event.pointerId);
    start = null;
  };
  stage.onpointerup = event => {
    if (!points.delete(event.pointerId) || !start) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    backdropTap = Math.hypot(dx, dy) < 6 && start.target === stage;
    if (scale === fit && Math.abs(dx) > Math.max(45, Math.abs(dy))) step(dx < 0 ? 1 : -1);
    start = null;
  };

  document.body.append(dialog);
  dialog.showModal();
  display(index);
  const onResize = () => resize();
  window.addEventListener('resize', onResize);
  window.addEventListener('hashchange', close);
  dialog.onclose = () => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('hashchange', close);
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  };
}
