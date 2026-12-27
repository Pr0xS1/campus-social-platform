import { bind } from '../../services/preferenceService.js';
import { mediaUrl } from '../media/viewer.js';

export function sharePreview({ author, excerpt, thumbnail }) {
  const preview = document.createElement('div');
  preview.className = 'share-preview';
  if (thumbnail) {
    const image = document.createElement('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => image.remove();
    image.src = mediaUrl(thumbnail, 'thumb');
    preview.append(image);
  }
  const body = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = author;
  const summary = document.createElement('span');
  summary.dir = 'auto';
  if (excerpt) summary.textContent = excerpt;
  else bind(summary, 'photoPost');
  body.append(name, summary);
  preview.append(body);
  return preview;
}

export function sharedPostCard(post) {
  if (!post) {
    const removed = document.createElement('div');
    removed.className = 'dm-share-missing';
    bind(removed, 'shareUnavailable');
    return removed;
  }
  const link = document.createElement('a');
  link.className = 'dm-share';
  const query = new URLSearchParams({ id: post.id, returnTo: location.hash });
  link.href = '#/post?' + query;
  const footer = document.createElement('div');
  footer.className = 'dm-share-footer';
  bind(footer, 'shareOpen');
  link.append(sharePreview(post), footer);
  return link;
}
