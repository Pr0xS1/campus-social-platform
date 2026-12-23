import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { following } from '../mock/feed.js';
import { resetMockStore } from '../public/services/mockStore.js';
import { getFollowingFeed } from '../public/services/feedService.js';
import {
  POST_LIMITS,
  addComment,
  assertValidImageFile,
  deletePost,
  getPostDetail,
  getPostsByAuthor,
  isValidImageLink,
  likePost,
  listHomePosts,
  normalizePostDraft,
  publishPost,
  unlikePost,
} from '../public/services/postService.js';
import {
  getCurrentUser,
  resetMockViewer,
  setMockViewerForTesting,
} from '../public/services/sessionService.js';

const owner = { ...following[0] };
const other = { ...following[1] };

beforeEach(() => {
  resetMockStore();
  resetMockViewer();
});

test('模拟列表、详情和评论使用同一份数据', async () => {
  const posts = await listHomePosts();
  assert.deepEqual(posts.map((post) => post.id), ['post-001', 'post-002', 'post-003']);
  assert.ok(posts.every((post) => post.visibility === 'public'));
  assert.ok(posts.every((post) => post.likedByMe === false));
  assert.equal(posts[0].commentCount, 2);

  const detail = await getPostDetail('post-001');
  assert.equal(detail.id, 'post-001');
  assert.equal(detail.comments.length, 2);
  assert.equal(detail.comments[0].author.id, 'user-02');
  assert.equal(detail.comments[0].postId, 'post-001');
  assert.equal(await getPostDetail('post-999'), null);
});

test('原有首页与关注页的作者筛选保持可用', async () => {
  assert.equal((await listHomePosts()).length, 3);
  const all = await getFollowingFeed(null);
  assert.equal(all.users.length, 2);
  assert.equal(all.selectedId, null);
  assert.equal(all.posts.length, 3);

  const ajuFeed = await getFollowingFeed('user-01');
  assert.equal(ajuFeed.selectedId, 'user-01');
  assert.deepEqual(ajuFeed.posts.map((post) => post.id), ['post-001', 'post-003']);

  const linxiaFeed = await getFollowingFeed('user-02');
  assert.equal(linxiaFeed.selectedId, 'user-02');
  assert.deepEqual(linxiaFeed.posts.map((post) => post.id), ['post-002']);

  const unknown = await getFollowingFeed('user-404');
  assert.equal(unknown.selectedId, null);
  assert.equal(unknown.posts.length, 3);
  assert.equal((await getFollowingFeed('user-01')).posts[0].likedByMe, false);
});

test('发布内容会校验字数、图片和可见范围', async () => {
  const validationError = (code = 'VALIDATION_ERROR') => (error) => error.code === code;
  assert.equal(normalizePostDraft({ content: '  只有图片也可以  ', imageUrls: ['https://example.com/a.png'] }).content, '只有图片也可以');
  await assert.rejects(() => publishPost({ content: '   ', imageUrls: [] }), validationError());
  await assert.rejects(
    () => publishPost({ content: '字'.repeat(POST_LIMITS.contentMaxLength + 1), imageUrls: [] }),
    validationError(),
  );
  await assert.rejects(
    () => publishPost({ content: '图片太多', imageUrls: Array.from({ length: 10 }, (_, i) => `https://example.com/${i}.png`) }),
    validationError(),
  );
  await assert.rejects(
    () => publishPost({ content: '危险链接', imageUrls: ['javascript:alert(1)'] }),
    validationError(),
  );
  await assert.rejects(
    () => publishPost({ content: '未知可见范围', imageUrls: [], visibility: 'friends' }),
    validationError(),
  );
});

test('图片链接只接受 http/https，本地图片校验类型和大小', () => {
  assert.equal(isValidImageLink('https://example.com/a.png'), true);
  assert.equal(isValidImageLink('http://example.com/a.png'), true);
  assert.equal(isValidImageLink('javascript:alert(1)'), false);
  assert.equal(isValidImageLink('data:image/png;base64,AAAA'), false);
  assert.equal(isValidImageLink('ftp://example.com/a.png'), false);
  assert.equal(isValidImageLink('/uploads/a.png'), false);
  assert.equal(isValidImageLink('not a url'), false);

  assert.doesNotThrow(() => assertValidImageFile({ type: 'image/png', size: 1024 }));
  assert.throws(
    () => assertValidImageFile({ type: 'image/svg+xml', size: 1024 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => assertValidImageFile({ type: 'image/png', size: POST_LIMITS.maxImageBytes + 1 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
  assert.throws(
    () => assertValidImageFile({ type: 'image/png', size: 0 }),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});

test('发布成功后新动态排在首页最前，详情可读', async () => {
  const created = await publishPost({
    content: '  今天图书馆窗外的晚霞真好看  ',
    imageUrls: ['https://example.com/sunset.jpg', '/uploads/demo.png'],
    visibility: 'public',
  });
  assert.match(created.id, /^post-\d{3}$/);
  assert.equal(created.content, '今天图书馆窗外的晚霞真好看');
  assert.deepEqual(created.imageUrls, ['https://example.com/sunset.jpg', '/uploads/demo.png']);
  assert.equal(created.likeCount, 0);
  assert.equal(created.commentCount, 0);
  assert.equal(created.likedByMe, false);
  assert.equal(created.author.id, owner.id);
  assert.equal(Number.isNaN(Date.parse(created.createdAt)), false);

  const feed = await listHomePosts();
  assert.equal(feed[0].id, created.id);
  const detail = await getPostDetail(created.id);
  assert.deepEqual(detail.comments, []);
});

test('仅自己可见的动态只对作者本人出现', async () => {
  const secret = await publishPost({ content: '只给自己看的树洞', imageUrls: [], visibility: 'private' });
  assert.ok((await listHomePosts()).some((post) => post.id === secret.id));
  assert.equal((await getPostDetail(secret.id)).visibility, 'private');

  setMockViewerForTesting(other);
  assert.equal(await getPostDetail(secret.id), null);
  assert.equal((await listHomePosts()).some((post) => post.id === secret.id), false);
  assert.equal((await getPostsByAuthor(owner.id)).some((post) => post.id === secret.id), false);

  setMockViewerForTesting(null);
  assert.equal(await getPostDetail(secret.id), null);
  assert.equal((await listHomePosts()).some((post) => post.id === secret.id), false);
  setMockViewerForTesting(owner);
  assert.equal((await getPostsByAuthor(owner.id)).some((post) => post.id === secret.id), true);
});

test('点赞计数正确，重复操作保持幂等，并同步到列表', async () => {
  const original = await getPostDetail('post-001');
  const first = await likePost('post-001');
  assert.deepEqual(first, { likedByMe: true, likeCount: original.likeCount + 1 });
  const repeated = await likePost('post-001');
  assert.deepEqual(repeated, { likedByMe: true, likeCount: original.likeCount + 1 });

  const detail = await getPostDetail('post-001');
  assert.equal(detail.likedByMe, true);
  assert.equal(detail.likeCount, original.likeCount + 1);
  const followingFeed = await getFollowingFeed('user-01');
  assert.equal(followingFeed.posts.find((post) => post.id === 'post-001').likedByMe, true);
  assert.equal((await listHomePosts()).find((post) => post.id === 'post-001').likeCount, original.likeCount + 1);

  const removed = await unlikePost('post-001');
  assert.deepEqual(removed, { likedByMe: false, likeCount: original.likeCount });
  assert.deepEqual(await unlikePost('post-001'), { likedByMe: false, likeCount: original.likeCount });
});

test('评论会持久化到详情并同步评论数，空内容和超长内容被拒绝', async () => {
  const before = await getPostDetail('post-001');
  const result = await addComment('post-001', '  我也想去夜跑  ');
  assert.equal(result.comment.content, '我也想去夜跑');
  assert.equal(result.comment.author.id, owner.id);
  assert.equal(result.commentCount, before.commentCount + 1);

  const detail = await getPostDetail('post-001');
  assert.equal(detail.commentCount, before.commentCount + 1);
  assert.equal(detail.comments.at(-1).content, '我也想去夜跑');
  assert.equal((await listHomePosts()).find((post) => post.id === 'post-001').commentCount, before.commentCount + 1);

  await assert.rejects(() => addComment('post-001', '   '), (error) => error.code === 'VALIDATION_ERROR');
  await assert.rejects(
    () => addComment('post-001', '字'.repeat(POST_LIMITS.commentMaxLength + 1)),
    (error) => error.code === 'VALIDATION_ERROR',
  );
});

test('游客和他人不能冒充作者执行写操作', async () => {
  const created = await publishPost({ content: '准备用来测试删除的动态', imageUrls: [] });
  await addComment(created.id, '作者自己先留一条评论');

  setMockViewerForTesting(other);
  await assert.rejects(() => deletePost(created.id), (error) => error.code === 'FORBIDDEN');
  assert.ok(await getPostDetail(created.id));

  setMockViewerForTesting(null);
  assert.equal((await getCurrentUser()), null);
  await assert.rejects(() => likePost('post-001'), (error) => error.code === 'UNAUTHORIZED');
  await assert.rejects(() => unlikePost('post-001'), (error) => error.code === 'UNAUTHORIZED');
  await assert.rejects(() => addComment('post-001', '游客评论'), (error) => error.code === 'UNAUTHORIZED');
  await assert.rejects(() => publishPost({ content: '游客动态', imageUrls: [] }), (error) => error.code === 'UNAUTHORIZED');
  await assert.rejects(() => deletePost(created.id), (error) => error.code === 'UNAUTHORIZED');
  const guestDetail = await getPostDetail('post-001');
  assert.equal(guestDetail.likedByMe, false);
  assert.equal(guestDetail.author.id, owner.id);
  assert.equal('likedByUserIds' in guestDetail, false);

  setMockViewerForTesting(owner);
  await deletePost(created.id);
  assert.equal(await getPostDetail(created.id), null);
  await assert.rejects(() => deletePost(created.id), (error) => error.code === 'NOT_FOUND');
  await assert.rejects(() => likePost('post-999'), (error) => error.code === 'NOT_FOUND');
});
