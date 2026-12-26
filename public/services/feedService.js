import { following } from '../../mock/feed.js';
import { listFollowingPosts } from './mockStore.js';
import { listHomePosts } from './postService.js';
import { getCurrentUser } from './sessionService.js';

// 页面只依赖这里的列表入口。C 的模拟数据层接好后，首页与关注页共用同一份动态状态。
export async function getHomeFeed() {
  return listHomePosts();
}

export async function getFollowingFeed(authorId) {
  const selected = following.find(user => user.id === authorId);
  const viewer = await getCurrentUser();
  return {
    users: following,
    selectedId: selected?.id ?? null,
    posts: listFollowingPosts(selected?.id, viewer?.id ?? null),
  };
}
