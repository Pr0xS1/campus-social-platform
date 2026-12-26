export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

export function sendError(res, error) {
  const known = error instanceof HttpError;
  const status = known ? error.status : 500;
  if (status >= 500) console.error(error);
  if (res.headersSent) {
    res.end();
    return;
  }
  sendJson(res, status, {
    error: {
      code: known ? error.code : 'INTERNAL_ERROR',
      message: known ? error.message : '服务暂不可用',
    },
  });
}

export function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (origin && origin !== 'http://' + req.headers.host) {
    throw new HttpError(403, 'FORBIDDEN', '请求来源无效');
  }
}

export async function readRawBody(req, maxBytes) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求内容过大');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      req.resume();
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求内容过大');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

export async function readJson(req, { maxBytes = 64 * 1024 } = {}) {
  assertSameOrigin(req);
  const mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求体必须是 application/json');
  }
  const raw = await readRawBody(req, maxBytes);
  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', '请求 JSON 格式错误');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象');
  }
  return data;
}
