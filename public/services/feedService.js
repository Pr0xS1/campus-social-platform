import { listHomePosts, listFollowingPosts } from './postService.js';
import { accountRequest } from './sessionService.js';

export async function getHomeFeed() {
  return listHomePosts();
}

export async function getFollowingFeed(authorId) {
  try {
    const { items: users } = await accountRequest('/users/me/following');
    const selectedId = users.find(user => user.id === authorId)?.id ?? null;
    const posts = users.length ? await listFollowingPosts(selectedId) : [];
    return { users, signedIn: true, selectedId, posts };
  } catch (error) {
    if (error.status !== 401) throw error;
    return { users: [], signedIn: false, selectedId: null, posts: [] };
  }
}
