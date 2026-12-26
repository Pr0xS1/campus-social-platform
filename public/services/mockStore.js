import { following, posts } from '../../mock/feed.js';
import { ApiError } from './apiError.js';

// 仅用于没有后端时的页面开发：数据保存在当前页面的内存里，刷新后恢复样例。
const BASE_TIME = Date.now();
const minutesAgo = (minutes) => new Date(BASE_TIME - minutes * 60_000).toISOString();
const aju = following.find((user) => user.id === 'user-01');
const linxia = following.find((user) => user.id === 'user-02');

const seedComments = [
  {
    id: 'comment-001',
    postId: 'post-001',
    author: linxia,
    content: '算我一个，七点东门见！',
    createdAt: minutesAgo(2),
  },
  {
    id: 'comment-002',
    postId: 'post-001',
    author: aju,
    content: '好呀，记得穿亮色衣服，跑完一起拉伸。',
    createdAt: minutesAgo(1),
  },
  {
    id: 'comment-003',
    postId: 'post-002',
    author: aju,
    content: '这张抓拍太有感觉了！11 号同学快来看看。',
    createdAt: minutesAgo(15),
  },
  {
    id: 'comment-004',
    postId: 'post-002',
    author: linxia,
    content: '谢谢阿橘，我也很喜欢这张。',
    createdAt: minutesAgo(12),
  },
  {
    id: 'comment-005',
    postId: 'post-003',
    author: linxia,
    content: '流星雨动画的氛围感拉满了，观星活动加油！',
    createdAt: minutesAgo(30),
  },
];

function cloneUser(user) {
  return { id: user.id, nickname: user.nickname, avatarUrl: user.avatarUrl };
}

function makeInitialState() {
  const postOffsets = [3, 18, 42];
  const seededPosts = posts.map((post, index) => ({
    ...post,
    author: cloneUser(post.author),
    imageUrls: [...post.imageUrls],
    visibility: 'public',
    createdAt: minutesAgo(postOffsets[index] ?? 60 * (index + 1)),
    likedByUserIds: new Set(),
  }));
  const comments = seedComments.map((comment) => ({
    ...comment,
    author: cloneUser(comment.author),
  }));
  return { posts: seededPosts, comments, nextPostNumber: 4, nextCommentNumber: 6 };
}

let state = makeInitialState();

function findPostRecord(postId) {
  const post = state.posts.find((item) => item.id === String(postId));
  if (!post) throw new ApiError('NOT_FOUND', '动态不存在或已被删除', 404);
  return post;
}

function isVisible(post, viewerId) {
  return post.visibility === 'public' || (viewerId != null && post.author.id === viewerId);
}

function countComments(postId) {
  return state.comments.filter((comment) => comment.postId === postId).length;
}

function toPublicPost(post, viewerId) {
  const { likedByUserIds, ...result } = post;
  return {
    ...result,
    author: cloneUser(post.author),
    imageUrls: [...post.imageUrls],
    likedByMe: viewerId == null ? false : likedByUserIds.has(viewerId),
    commentCount: countComments(post.id),
  };
}

function newestFirst(a, b) {
  const timeDifference = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (timeDifference !== 0) return timeDifference;
  return String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
}

export function listPosts({ viewerId = null, authorId = null } = {}) {
  return state.posts
    .filter((post) => isVisible(post, viewerId))
    .filter((post) => authorId == null || post.author.id === authorId)
    .sort(newestFirst)
    .map((post) => toPublicPost(post, viewerId));
}

// 关注列表及当前关注的人暂由 A 的模拟数据提供，这里只复用同一份动态数据。
export function listFollowingPosts(selectedAuthorId = null, viewerId = null) {
  const followedIds = new Set(following.map((user) => user.id));
  return state.posts
    .filter((post) => post.visibility === 'public' && followedIds.has(post.author.id))
    .filter((post) => selectedAuthorId == null || post.author.id === selectedAuthorId)
    .sort(newestFirst)
    .map((post) => toPublicPost(post, viewerId));
}

export function getPostById(postId, viewerId = null) {
  const post = state.posts.find((item) => item.id === String(postId));
  if (!post || !isVisible(post, viewerId)) return null;
  return toPublicPost(post, viewerId);
}

export function listComments(postId) {
  const numericId = (comment) => Number.parseInt(comment.id.replace(/\D/g, ''), 10) || 0;
  return state.comments
    .filter((comment) => comment.postId === String(postId))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || numericId(a) - numericId(b))
    .map((comment) => ({ ...comment, author: cloneUser(comment.author) }));
}

export function insertPost({ authorId, content, imageUrls, visibility, viewer }) {
  const author = viewer ?? following.find((user) => user.id === authorId);
  if (!author) throw new ApiError('UNAUTHORIZED', '请先登录', 401);
  const id = `post-${String(state.nextPostNumber++).padStart(3, '0')}`;
  const record = {
    id,
    author: cloneUser(author),
    content,
    imageUrls: [...imageUrls],
    visibility,
    createdAt: new Date().toISOString(),
    likeCount: 0,
    commentCount: 0,
    bookmarkCount: 0,
    shareCount: 0,
    video: null,
    likedByUserIds: new Set(),
  };
  state.posts.push(record);
  return toPublicPost(record, authorId);
}

export function removePost(postId, viewerId) {
  const post = findPostRecord(postId);
  if (viewerId == null) throw new ApiError('UNAUTHORIZED', '请先登录', 401);
  if (post.author.id !== viewerId) throw new ApiError('FORBIDDEN', '只能删除自己发布的动态', 403);
  state.posts = state.posts.filter((item) => item.id !== post.id);
  state.comments = state.comments.filter((comment) => comment.postId !== post.id);
}

export function setPostLike(postId, viewerId, liked) {
  const post = findPostRecord(postId);
  if (viewerId == null) throw new ApiError('UNAUTHORIZED', '请先登录后再点赞', 401);
  if (!isVisible(post, viewerId)) throw new ApiError('NOT_FOUND', '动态不存在或已被删除', 404);
  const alreadyLiked = post.likedByUserIds.has(viewerId);
  if (liked && !alreadyLiked) {
    post.likedByUserIds.add(viewerId);
    post.likeCount += 1;
  } else if (!liked && alreadyLiked) {
    post.likedByUserIds.delete(viewerId);
    post.likeCount = Math.max(0, post.likeCount - 1);
  }
  return { likedByMe: post.likedByUserIds.has(viewerId), likeCount: post.likeCount };
}

export function insertComment({ postId, authorId, content, viewer }) {
  const post = findPostRecord(postId);
  if (authorId == null) throw new ApiError('UNAUTHORIZED', '请先登录后再评论', 401);
  if (!isVisible(post, authorId)) throw new ApiError('NOT_FOUND', '动态不存在或已被删除', 404);
  const author = viewer ?? following.find((user) => user.id === authorId);
  if (!author) throw new ApiError('UNAUTHORIZED', '请先登录后再评论', 401);
  const comment = {
    id: `comment-${String(state.nextCommentNumber++).padStart(3, '0')}`,
    postId: post.id,
    author: cloneUser(author),
    content,
    createdAt: new Date().toISOString(),
  };
  state.comments.push(comment);
  return { comment: { ...comment, author: cloneUser(comment.author) }, commentCount: countComments(post.id) };
}

export function updateAuthor(user) {
  for (const item of [...state.posts, ...state.comments]) {
    if (item.author.id === user.id) item.author = cloneUser(user);
  }
}

export function resetMockStore() {
  state = makeInitialState();
}
