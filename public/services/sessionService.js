import { following } from '../../mock/feed.js';

// 模拟阶段的临时身份。B 的账号和会话接口完成后，只需要替换本文件。
const demoViewer = following[0] ? { ...following[0] } : null;
let mockViewer = demoViewer ? { ...demoViewer } : null;

export async function getCurrentUser() {
  return mockViewer ? { ...mockViewer } : null;
}

// 仅供自动化测试模拟游客或切换账号；正式认证接入后删除这些测试入口。
export function setMockViewerForTesting(user) {
  mockViewer = user ? { ...user } : null;
}

export function resetMockViewer() {
  mockViewer = demoViewer ? { ...demoViewer } : null;
}
