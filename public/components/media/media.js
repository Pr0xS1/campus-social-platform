import { bind } from '../../services/preferenceService.js';
import { mediaUrl, openViewer } from './viewer.js';

function createTile(post, url, index, grid, detail, video = false) {
  const tile = document.createElement(video ? (detail ? 'div' : 'a') : 'button');
  tile.className = 'media-tile';
  const image = document.createElement('img');
  image.className = 'post-media';
  image.decoding = 'async';
  image.loading = detail ? 'eager' : 'lazy';
  tile.append(image);

  if (video) {
    if (!detail) tile.href = '#/post?id=' + encodeURIComponent(post.id);
    bind(image, 'video', { description: post.video.description }, 'alt');
    const play = document.createElement('span');
    play.className = 'note-play';
    play.setAttribute('aria-hidden', 'true');
    const duration = document.createElement('span');
    duration.className = 'note-duration';
    duration.textContent = post.video.duration;
    tile.append(play, duration);
  } else {
    tile.type = 'button';
    if (post.imageDescriptions?.[index]) image.alt = post.imageDescriptions[index];
    else bind(image, 'imageAlt', { name: post.author.nickname, n: index + 1 }, 'alt');
    tile.addEventListener('click', () => openViewer(post, index, tile));
    if (!grid) image.addEventListener('load', () => {
      if (image.naturalHeight <= image.naturalWidth * 2.6) return;
      tile.classList.add('media-long');
      const badge = document.createElement('span');
      badge.className = 'note-duration';
      bind(badge, 'longImage');
      tile.append(badge);
    }, { once: true });
  }

  image.addEventListener('error', () => {
    tile.classList.add('media-broken');
    tile.replaceChildren();
    bind(tile, 'broken');
  }, { once: true });
  image.src = mediaUrl(url, grid ? 'thumb' : 'preview');
  return tile;
}

export function createPostMedia(post, detail = false) {
  const urls = post.imageUrls ?? [];
  if (!urls.length && !post.video) return null;
  const group = document.createElement('div');
  group.className = 'post-attachments';
  if (detail) group.classList.add('media-detail');
  const grid = urls.length > 1;
  if (grid) {
    group.classList.add('media-grid');
    group.style.setProperty('--columns', [2, 4].includes(urls.length) ? 2 : 3);
    group.setAttribute('role', 'group');
    bind(group, 'imageTotal', { count: urls.length }, 'aria-label');
  }
  urls.forEach((url, index) => group.append(createTile(post, url, index, grid, detail)));
  if (!urls.length && post.video) group.append(createTile(post, post.video.poster, 0, false, detail, true));
  return group;
}
