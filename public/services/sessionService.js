import { following } from '../../mock/feed.js';
import { updateAuthor } from './mockStore.js';

export async function accountRequest(path, body, method = 'POST') {
  const options = body === undefined ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const response = await fetch('/api' + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error.message);
  if (path === '/users/me' || path.endsWith('/reset-profile')) updateAuthor(result.data);
  return result.data;
}

// 原有动态单元测试在 Node 中使用模拟身份。
const demoViewer = following[0] ? { ...following[0] } : null;
let mockViewer = demoViewer ? { ...demoViewer } : null;

export async function getCurrentUser() {
  if (typeof window !== 'undefined') return accountRequest('/auth/me');
  return mockViewer ? { ...mockViewer } : null;
}

// 仅供自动化测试模拟游客或切换账号；正式认证接入后删除这些测试入口。
export function setMockViewerForTesting(user) {
  mockViewer = user ? { ...user } : null;
}

export function resetMockViewer() {
  mockViewer = demoViewer ? { ...demoViewer } : null;
}
