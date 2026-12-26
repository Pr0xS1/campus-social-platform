// 各服务层共用的错误类型。接入真实接口后，可在这里统一转换服务端错误。
export class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}
