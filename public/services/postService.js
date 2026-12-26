import { ApiError } from './apiError.js';
import { getCurrentUser } from './sessionService.js';
import {
  getPostById,
  insertComment,
  insertPost,
  listComments,
  listPosts,
  removePost,
  setPostLike,
} from './mockStore.js';

// 这组限制是模拟阶段的前端约定；接入后端时以服务端校验为准。
export const POST_LIMITS = Object.freeze({
  contentMaxLength: 2000,
  commentMaxLength: 500,
  maxImages: 9,
  maxImageBytes: 5 * 1024 * 1024,
  imageTypes: Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
});

// 记录模拟上传生成的临时地址，防止把任意 blob: 地址当成合法图片写入。
const mockUploadedUrls = new Set();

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
  if (mockUploadedUrls.has(value)) return true;
  if (/^\/uploads\/[a-z0-9._-]+$/i.test(value) && !value.includes('..')) return true;
  return isValidImageLink(value);
}

export function normalizePostDraft({ content = '', imageUrls = [], visibility = 'public' } = {}) {
  if (typeof content !== 'string') {
    throw new ApiError('VALIDATION_ERROR', '动态正文格式不正确');
  }
  const normalizedContent = content.trim();
  if (normalizedContent.length > POST_LIMITS.contentMaxLength) {
    throw new ApiError('VALIDATION_ERROR', `动态正文不能超过 ${POST_LIMITS.contentMaxLength} 字`);
  }
  if (!Array.isArray(imageUrls)) {
    throw new ApiError('VALIDATION_ERROR', '图片列表格式不正确');
  }
  if (imageUrls.length > POST_LIMITS.maxImages) {
    throw new ApiError('VALIDATION_ERROR', `最多添加 ${POST_LIMITS.maxImages} 张图片`);
  }
  if (normalizedContent === '' && imageUrls.length === 0) {
    throw new ApiError('VALIDATION_ERROR', '请填写正文或添加图片');
  }
  if (visibility !== 'public' && visibility !== 'private') {
    throw new ApiError('VALIDATION_ERROR', '可见范围不正确');
  }
  const normalizedUrls = imageUrls.map((url) => {
    if (!isAllowedStoredImageUrl(url)) {
      throw new ApiError('VALIDATION_ERROR', '图片地址无效：图片链接只接受 http 或 https 地址');
    }
    return url.trim();
  });
  return { content: normalizedContent, imageUrls: normalizedUrls, visibility };
}

export function assertValidImageFile(file) {
  if (!file || !POST_LIMITS.imageTypes.includes(file.type)) {
    throw new ApiError('VALIDATION_ERROR', '仅支持 JPEG、PNG、WebP 或 GIF 图片');
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new ApiError('VALIDATION_ERROR', '不能上传空文件');
  }
  if (file.size > POST_LIMITS.maxImageBytes) {
    throw new ApiError('VALIDATION_ERROR', `单张图片不能超过 ${POST_LIMITS.maxImageBytes / 1024 / 1024} MB`);
  }
  return file;
}

async function requireViewer(message = '请先登录') {
  const viewer = await getCurrentUser();
  if (!viewer) throw new ApiError('UNAUTHORIZED', message, 401);
  return viewer;
}

async function viewerId() {
  return (await getCurrentUser())?.id ?? null;
}

export async function listHomePosts() {
  return listPosts({ viewerId: await viewerId() });
}

export async function getPostsByAuthor(authorId) {
  return listPosts({ viewerId: await viewerId(), authorId });
}

export async function getPostDetail(postId) {
  const post = getPostById(postId, await viewerId());
  if (!post) return null;
  return { ...post, comments: listComments(post.id) };
}

export async function publishPost(draft) {
  const viewer = await requireViewer('请先登录后再发布动态');
  const normalized = normalizePostDraft(draft);
  return insertPost({ authorId: viewer.id, viewer, ...normalized });
}

export async function deletePost(postId) {
  const viewer = await requireViewer('请先登录后再删除动态');
  removePost(postId, viewer.id);
  return { id: String(postId) };
}

export async function likePost(postId) {
  const viewer = await requireViewer('请先登录后再点赞');
  return setPostLike(postId, viewer.id, true);
}

export async function unlikePost(postId) {
  const viewer = await requireViewer('请先登录后再点赞');
  return setPostLike(postId, viewer.id, false);
}

export async function addComment(postId, rawContent) {
  const viewer = await requireViewer('请先登录后再评论');
  if (typeof rawContent !== 'string') {
    throw new ApiError('VALIDATION_ERROR', '评论格式不正确');
  }
  const content = rawContent.trim();
  if (!content) throw new ApiError('VALIDATION_ERROR', '评论内容不能为空');
  if (content.length > POST_LIMITS.commentMaxLength) {
    throw new ApiError('VALIDATION_ERROR', `评论不能超过 ${POST_LIMITS.commentMaxLength} 字`);
  }
  return insertComment({ postId, authorId: viewer.id, viewer, content });
}

// 模拟上传只生成当前页面有效的临时预览地址，并不是真实文件上传。
// 接入后端后，这里改为 POST /api/uploads 的 multipart/form-data 请求。
export async function uploadImages(fileList) {
  const files = Array.from(fileList);
  for (const file of files) assertValidImageFile(file);
  const urls = files.map((file) => {
    const url = URL.createObjectURL(file);
    mockUploadedUrls.add(url);
    return url;
  });
  return urls;
}
