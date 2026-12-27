import { ApiError } from './apiError.js';

// 前端提前校验的最长输入、图片类型和大小，服务端会再次执行同样的限制。
export const POST_LIMITS = Object.freeze({
  contentMaxLength: 2000,
  commentMaxLength: 500,
  maxImages: 9,
  maxImageBytes: 5 * 1024 * 1024,
  maxPageSize: 50,
  imageTypes: Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
});

export function isValidImageLink(value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isAllowedStoredImageUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  if (/^\/uploads\/[a-z0-9._-]+$/i.test(value) && !value.includes('..')) return true;
  return isValidImageLink(value);
}

export function normalizePostDraft({ content = '', imageUrls = [], visibility = 'public' } = {}) {
  if (typeof content !== 'string') throw new ApiError('VALIDATION_ERROR', '动态正文格式不正确');
  const normalizedContent = content.trim();
  if (normalizedContent.length > POST_LIMITS.contentMaxLength) {
    throw new ApiError('VALIDATION_ERROR', `动态正文不能超过 ${POST_LIMITS.contentMaxLength} 字`);
  }
  if (!Array.isArray(imageUrls)) throw new ApiError('VALIDATION_ERROR', '图片列表格式不正确');
  if (imageUrls.length > POST_LIMITS.maxImages) {
    throw new ApiError('VALIDATION_ERROR', `最多添加 ${POST_LIMITS.maxImages} 张图片`);
  }
  if (!normalizedContent && imageUrls.length === 0) throw new ApiError('VALIDATION_ERROR', '请填写正文或添加图片');
  if (visibility !== 'public' && visibility !== 'private') throw new ApiError('VALIDATION_ERROR', '可见范围不正确');
  if (imageUrls.some((url) => typeof url !== 'string')) throw new ApiError('VALIDATION_ERROR', '图片地址格式不正确');
  const normalizedUrls = imageUrls.map((url) => {
    const normalized = url.trim();
    if (!isAllowedStoredImageUrl(normalized)) {
      throw new ApiError('VALIDATION_ERROR', '图片地址无效：只接受本站上传地址或 http/https 图片链接');
    }
    return normalized;
  });
  return { content: normalizedContent, imageUrls: normalizedUrls, visibility };
}

export function assertValidImageFile(file) {
  if (!file || !POST_LIMITS.imageTypes.includes(file.type)) {
    throw new ApiError('VALIDATION_ERROR', '仅支持 JPEG、PNG、WebP 或 GIF 图片');
  }
  if (!Number.isFinite(file.size) || file.size <= 0) throw new ApiError('VALIDATION_ERROR', '不能上传空文件');
  if (file.size > POST_LIMITS.maxImageBytes) {
    throw new ApiError('VALIDATION_ERROR', `单张图片不能超过 ${POST_LIMITS.maxImageBytes / 1024 / 1024} MB`);
  }
  return file;
}

function apiUrl(path) {
  return '/api' + path;
}

function parsePayload(response, payload) {
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.code || `HTTP_${response.status}`,
      payload?.error?.message || '请求失败，请稍后重试',
      response.status,
    );
  }
  if (!payload || !Object.hasOwn(payload, 'data')) {
    throw new ApiError('INVALID_RESPONSE', '服务响应格式不正确', response.status);
  }
  return payload.data;
}

async function request(path, { method = 'GET', body } = {}) {
  const options = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(apiUrl(path), options);
  } catch {
    throw new ApiError('NETWORK_ERROR', '无法连接服务，请确认后端已启动', 0);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('INVALID_RESPONSE', '服务返回了无法解析的数据', response.status);
  }
  return parsePayload(response, payload);
}

async function requestAll(pathWithQuery) {
  const items = [];
  let cursor = null;
  let pages = 0;
  do {
    const path = pathWithQuery + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    const page = await request(path);
    if (!page || !Array.isArray(page.items)) {
      throw new ApiError('INVALID_RESPONSE', '动态列表响应格式不正确');
    }
    items.push(...page.items);
    cursor = page.nextCursor;
    pages += 1;
    if (pages > 1000) throw new ApiError('INVALID_RESPONSE', '动态分页数据异常');
  } while (cursor);
  return items;
}

export async function listHomePosts() {
  return requestAll(`/posts?scope=all&limit=${POST_LIMITS.maxPageSize}`);
}

export async function listFollowingPosts(authorId) {
  const query = new URLSearchParams({ limit: POST_LIMITS.maxPageSize });
  if (authorId) query.set('authorId', authorId);
  return requestAll('/feeds/following?' + query);
}

export async function getPostsByAuthor(authorId) {
  if (!authorId) return [];
  return requestAll(`/posts?authorId=${encodeURIComponent(authorId)}&limit=${POST_LIMITS.maxPageSize}`);
}

export async function getMyComments() {
  return requestAll(`/me/comments?limit=${POST_LIMITS.maxPageSize}`);
}

export async function getMyLikedPosts() {
  return requestAll(`/me/likes?limit=${POST_LIMITS.maxPageSize}`);
}

function activityPath(profileId) {
  return profileId ? '/users/' + encodeURIComponent(profileId) : '/me';
}

export function getActivityCounts(profileId) {
  return request(activityPath(profileId) + '/activity-counts');
}

export function getActivityPage({ userId, own, tab, type, cursor }) {
  const query = new URLSearchParams({ limit: 20 });
  if (cursor) query.set('cursor', cursor);
  if (tab === 'notes') {
    query.set('authorId', userId);
    return request('/posts?' + query);
  }
  if (tab === 'comments') query.set('type', type);
  return request(activityPath(own ? null : userId) + '/' + tab + '?' + query);
}

export function setBookmark(postId, saved) {
  return request('/posts/' + encodeURIComponent(postId) + '/bookmark', { method: saved ? 'PUT' : 'DELETE' });
}

export async function getPostDetail(postId) {
  try {
    return await request(`/posts/${encodeURIComponent(postId)}`);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

export async function publishPost(draft) {
  const normalized = normalizePostDraft(draft);
  return request('/posts', { method: 'POST', body: normalized });
}

export async function deletePost(postId) {
  return request(`/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
}

export async function likePost(postId) {
  return request(`/posts/${encodeURIComponent(postId)}/like`, { method: 'PUT' });
}

export async function unlikePost(postId) {
  return request(`/posts/${encodeURIComponent(postId)}/like`, { method: 'DELETE' });
}

export async function addComment(postId, rawContent, parentId = null, clientCommentId) {
  if (typeof rawContent !== 'string') throw new ApiError('VALIDATION_ERROR', '评论格式不正确');
  const content = rawContent.trim();
  if (!content) throw new ApiError('VALIDATION_ERROR', '评论内容不能为空');
  if (content.length > POST_LIMITS.commentMaxLength) {
    throw new ApiError('VALIDATION_ERROR', `评论不能超过 ${POST_LIMITS.commentMaxLength} 字`);
  }
  return request(`/posts/${encodeURIComponent(postId)}/comments`, { method: 'POST', body: { content, parentId, clientCommentId } });
}

export async function deleteComment(postId, commentId) {
  return request(`/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
}

async function uploadOne(file) {
  const form = new FormData();
  form.append('image', file, file.name || 'image');
  let response;
  try {
    response = await fetch('/api/uploads', { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new ApiError('NETWORK_ERROR', '无法连接服务，请确认后端已启动', 0);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('INVALID_RESPONSE', '上传服务返回了无法解析的数据', response.status);
  }
  return parsePayload(response, payload).url;
}

export async function uploadImages(fileList) {
  const files = Array.from(fileList);
  for (const file of files) assertValidImageFile(file);
  const urls = [];
  for (const file of files) urls.push(await uploadOne(file));
  return urls;
}
