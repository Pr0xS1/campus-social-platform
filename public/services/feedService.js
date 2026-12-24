// 页面只依赖下面的两个函数。接入后端时，在这里把接口结果整理为相同的数据格式。
export async function getHomeFeed() {
  const { posts } = await import('/mock/feed.js');
  return posts;
}

export async function getFollowingFeed(authorId) {
  const { following, getFollowingPosts } = await import('/mock/feed.js');
  const selected = following.find(user => user.id === authorId);
  return {
    users: following,
    selectedId: selected?.id ?? null,
    posts: getFollowingPosts(selected?.id),
  };
}
