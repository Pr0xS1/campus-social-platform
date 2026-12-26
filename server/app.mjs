import { sendJson } from './http.mjs';

// 只负责转发 API 和上传文件；页面静态资源仍由开发服务器处理。
export function createApp({ accounts, posts }) {
  return async (req, res) => {
    const path = req.url.split('?')[0];
    if (path.startsWith('/uploads/')) return posts.serveUpload(req, res);
    if (path.startsWith('/api/')) {
      if (path === '/api/uploads' || path === '/api/posts' || path.startsWith('/api/posts/')
          || path === '/api/me/likes' || path === '/api/me/comments') {
        return posts.handleApi(req, res);
      }
      return accounts(req, res);
    }
    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
  };
}
