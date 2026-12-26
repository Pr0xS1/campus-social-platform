# 技术与接口约定

## 多人多端的运行方式

前端使用原生 HTML5、CSS3 和 JavaScript，当前由 Node.js 内置 HTTP 服务 提供页面和同源 JSON 接口，SQLite 在服务端保存共享数据。电脑与手机打开同一个服务地址即可使用同一份动态、账号、关注和评论。开发时各人可以使用独立测试库，联调时统一访问一台联调设备。刷新页面或重新打开列表即可读取另一台设备的新数据。

当前预览使用原生 JavaScript 单页面应用。浏览器加载一次 `public/index.html`，再由 `public/main.js` 读取 Hash 路由并更新主内容区。启动步骤见 [README](README.md)。账号、会话、动态、上传、点赞与评论已接入 SQLite；关注关系和关注流仍使用 A 的静态演示数据。

| 页面 | 路径约定 | 负责 |
| --- | --- | --- |
| 首页 | `/#/home`，根地址默认进入首页 | A |
| 关注 | `/#/following`，可追加 `?author=user-01` 按作者筛选 | A |
| 发布 | `/#/publish` | C |
| 私信、通知 | `/#/message`、`/#/notification`，当前占位 | A |
| 个人主页 | `/#/profile` | B |

B 的登录、注册、找回、编辑、管理入口分别为 `#/login`、`#/register`、`#/forgot`、`#/settings`、`#/admin`。C 的动态详情为 `#/post?id=...`。

## 接口约定

所有路径加 `/api` 前缀。成功返回 `{ "data": ... }`，列表的 `data` 包含 `items` 和 `nextCursor`。失败返回 `{ "error": { "code": "...", "message": "..." } }`，使用 `400` 校验错误、`401` 未登录、`403` 无权限、`404` 不可见或不存在、`409` 学号重复等状态码。时间字段统一用 ISO 8601，前端按浏览器时区展示。

| 操作 | 请求 | 关键输入或输出 | 负责 |
| --- | --- | --- | --- |
| 注册、登录、登出、当前账号 | `POST /auth/register`、`POST /auth/login`、`POST /auth/logout`、`GET /auth/me` | `studentId`、`password`、`rememberMe`，注册另接收资料字段。`me` 返回 `id`、`role`、`nickname`、`avatarUrl` | B |
| 找回密码、修改资料 | `POST /auth/password-reset`、`PATCH /users/me` | 找回使用仅供演示的管理员发放一次性验证码，提交 studentId、code 及 newPassword。资料字段为 `nickname`、`avatarUrl`、`bio`、`interests` | B |
| 公开资料 | `GET /users/:id` | 返回公开资料和账号 ID | B |
| 管理账号 | `GET /admin/users`、`PATCH /admin/users/:id/status`、`POST /admin/users/:id/reset-profile` | 管理员通过 `POST /admin/users/:id/reset-code` 签发验证码。查看账号、封禁和恢复，重置头像、昵称、简介和兴趣为默认值 | B |
| 查看动态流和作者动态 | `GET /posts?scope=all`、`GET /posts?authorId=&cursor=&limit=` | 倒序返回可见动态，`limit` 默认 20、最大 50。作者本人查询自己的历史可包含仅自己可见的动态 | C |
| 上传与发布 | `POST /uploads`、`POST /posts` | 上传用 `multipart/form-data`，字段名 `image`，限单张 JPEG/PNG/WebP/GIF 且不超过 5 MB，返回同源相对 `url`。发布用 `content`（≤2000 字）、`imageUrls`（≤9 个）、`visibility`；本地地址须为当前用户上传，外链只接受 `http/https`；发布页同时支持本地选图和粘贴图片链接 | C |
| 动态详情、删除 | `GET /posts/:id`、`DELETE /posts/:id` | 详情含时间、点赞数与评论列表，删除限作者 | C |
| 点赞、取消点赞、评论 | `PUT /posts/:id/like`、`DELETE /posts/:id/like`、`POST /posts/:id/comments` | 点赞操作返回 `likedByMe` 和 `likeCount`。评论请求含 `content` | C |
| 我的评论、我的点赞 | `GET /me/comments`、`GET /me/likes` | 需要登录，分页返回当前用户自己的评论（含原动态预览）和点赞过的动态，供个人主页“评论 / 点赞”分栏使用 | C |
| 关注状态与统计、关注、取关 | `GET /users/:id/follow-stats`、`PUT /users/:id/follow`、`DELETE /users/:id/follow` | `followingCount`、`followerCount`、`followedByMe`，禁止自己关注自己 | A |
| 关注动态流 | `GET /feeds/following?cursor=` | 登录后按时间倒序返回已关注账号的公开动态，复用 C 的动态摘要 | A |

动态摘要包括 `id`、`author`（`id`、`nickname`、`avatarUrl`）、`content`、`imageUrls`、`visibility`、`likeCount`、`commentCount`、`likedByMe` 和 `createdAt`。`visibility` 取 `public` 或 `private`，仅作者可查看 `private`。时间流以发布时间和 ID 倒序作为稳定排序。成员 A 负责列表承载和导航，成员 C 负责卡片的交互及接口。

动态与上传接口的完整请求字段、响应示例、错误码、权限矩阵和数据库表见 [动态后端技术文档](docs/posts-backend.md)。成功响应仍为 `{ "data": ... }`，动态列表的 `data` 为 `{ "items": [...], "nextCursor": string | null }`，游标对客户端不透明。

## 数据与权限

- 数据表至少包含用户、会话、动态、图片、评论、点赞和关注。学号唯一，点赞和关注分别按用户与目标组合去重。
- 使用服务端会话与 HttpOnly Cookie。记住我延长会话有效期，服务端校验访问权限和封禁状态，封禁后使现有会话失效。密码保存哈希。公开响应省略学号和凭据。
- 游客可读取公开首页及动态详情。登录且未封禁的学生可互动。动态删除由服务端确认作者，管理接口由服务端确认管理员角色。
- 本地图片限制类型、内容签名和大小，图片外链只接受 `http` 和 `https`。本地上传文件按引用授权：被公开动态引用后任何人可读；仅被私密动态引用或尚未发布时仅上传者本人可读，其他访问按不存在处理。外链图片由第三方托管，无法由本项目控制其访问权限。动态文本与评论以纯文本展示。联调数据使用虚构学号和演示素材。
