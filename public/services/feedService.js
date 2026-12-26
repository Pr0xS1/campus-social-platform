import { following } from '../../mock/feed.js';
import { getPostsByAuthor, listHomePosts } from './postService.js';

// 首页使用真实动态接口。A 的关注流仍使用静态的两位演示作者，待关注关系接口完成后改为 /feeds/following。
export async function getHomeFeed() {
  return listHomePosts();
}

export async function getFollowingFeed(authorId) {
  const selected = following.find(user => user.id === authorId);
  const authors = selected ? [selected] : following;
  const lists = await Promise.all(authors.map((user) => getPostsByAuthor(user.id)));
  const posts = lists.flat().sort((a, b) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
  return {
    users: following,
    selectedId: selected?.id ?? null,
    posts,
  };
}
