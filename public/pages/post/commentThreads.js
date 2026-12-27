// 按 rootId 分楼，所有子回复只缩进一次。被删除的评论仅在需要连接可见回复时占位。
const previewSize = 3;

// 只从当前动态中查找。目标已消失时，可退回原楼层，但不把别的评论当成目标。
export function resolveCommentAnchor(byId, commentId, rootId) {
  const item = byId.get(commentId);
  if (item) {
    return { id: item.id, rootId: item.rootId ?? item.id, deleted: Boolean(item.deletedAt) };
  }
  const fallback = byId.get(rootId);
  return { id: null, rootId: fallback && !fallback.parentId ? fallback.id : null, deleted: true };
}

export function groupThreads(comments, deletedComments = []) {
  const byId = new Map([...comments, ...deletedComments].map(item => [item.id, item]));
  const groups = new Map();
  for (const comment of comments) {
    const rootId = comment.rootId ?? comment.id;
    if (!groups.has(rootId)) groups.set(rootId, { root: byId.get(rootId), replies: [] });
    if (comment.parentId) groups.get(rootId).replies.push(comment);
  }
  // 接口中的有效评论已按时间排序，删除占位单独返回，需恢复一级评论的原始顺序。
  const threads = [...groups.values()].sort((a, b) => compare(a.root, b.root));
  return { threads, byId };
}

function compare(a, b) {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export function visibleReplies(thread, byId, expanded) {
  const { root, replies } = thread;
  const shown = expanded ? replies : replies.slice(0, previewSize);
  const ancestors = new Map();
  for (const reply of shown) {
    let parent = byId.get(reply.parentId);
    while (parent?.deletedAt && parent.id !== root.id && !ancestors.has(parent.id)) {
      ancestors.set(parent.id, parent);
      parent = byId.get(parent.parentId);
    }
  }
  return {
    items: ancestors.size ? [...shown, ...ancestors.values()].sort(compare) : shown,
    extra: Math.max(0, replies.length - previewSize),
  };
}
