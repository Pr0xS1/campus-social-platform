# 技术与接口约定

## 多人多端的运行方式

前端使用原生 HTML5、CSS3 和 JavaScript，首版拟由 Node.js + Express 提供页面和同源 JSON 接口，SQLite 在服务端保存共享数据。电脑与手机打开同一个服务地址即可使用同一份动态、账号、关注和评论。开发时各人可以使用独立测试库，联调时统一访问一台联调设备。刷新页面或重新打开列表即可读取另一台设备的新数据。

建议将页面和静态资源放在 `public/`，后端路由放在 `server/`。A 管 `public/` 下的首页、他人主页与公共样式，B 管账户页面组，C 管动态页面组。服务入口、数据库迁移和公共页面约定的修改先共同对齐。具体目录和启动命令在服务骨架可运行后写回 README。

| 页面 | 路径约定 | 负责 |
| --- | --- | --- |
| 首页 | `/`，登录后可切换全站与关注流 | A |
| 他人主页 | `/user.html?id={userId}` | A |
| 注册、登录、找回 | `/register.html`、`/login.html`、`/forgot-password.html` | B |
| 个人主页、资料编辑和后台 | `/me.html`、`/settings.html`、`/admin.html` | B |
| 动态发布与详情 | `/publish.html`、`/post.html?id={postId}` | C |

## 接口草案

所有路径加 `/api` 前缀。成功返回 `{ "data": ... }`，列表的 `data` 包含 `items` 和 `nextCursor`。失败返回 `{ "error": { "code": "...", "message": "..." } }`，使用 `400` 校验错误、`401` 未登录、`403` 无权限、`404` 不可见或不存在、`409` 学号重复等状态码。时间字段统一用 ISO 8601，前端按浏览器时区展示。

| 操作 | 请求 | 关键输入或输出 | 负责 |
| --- | --- | --- | --- |
| 注册、登录、登出、当前账号 | `POST /auth/register`、`POST /auth/login`、`POST /auth/logout`、`GET /auth/me` | `studentId`、`password`、`rememberMe`，注册另接收资料字段。`me` 返回 `id`、`role`、`nickname`、`avatarUrl` | B |
| 找回密码、修改资料 | `POST /auth/password-reset`、`PATCH /users/me` | 找回使用仅供演示的管理员发放一次性验证码，提交学号、验证码及新密码。资料字段为 `nickname`、`avatarUrl`、`bio`、`interests` | B |
| 公开资料 | `GET /users/:id` | 返回公开资料和账号 ID | B |
| 管理账号 | `GET /admin/users`、`PATCH /admin/users/:id/status`、`POST /admin/users/:id/reset-profile` | 管理员查看账号、封禁和恢复，重置头像、昵称、简介和兴趣为默认值 | B |
| 查看动态流和作者动态 | `GET /posts?scope=all`、`GET /posts?authorId=&cursor=` | 倒序返回可见动态。作者本人查询自己的历史可包含仅自己可见的动态 | C |
| 上传与发布 | `POST /uploads`、`POST /posts` | 上传用 `multipart/form-data` 并返回 `url`。发布用 `content`、`imageUrls`、`visibility` | C |
| 动态详情、删除 | `GET /posts/:id`、`DELETE /posts/:id` | 详情含时间、点赞数与评论列表，删除限作者 | C |
| 点赞、取消点赞、评论 | `PUT /posts/:id/like`、`DELETE /posts/:id/like`、`POST /posts/:id/comments` | 点赞操作返回 `likedByMe` 和 `likeCount`。评论请求含 `content` | C |
| 关注状态与统计、关注、取关 | `GET /users/:id/follow-stats`、`PUT /users/:id/follow`、`DELETE /users/:id/follow` | `followingCount`、`followerCount`、`followedByMe`，禁止自己关注自己 | A |
| 关注动态流 | `GET /feeds/following?cursor=` | 登录后按时间倒序返回已关注账号的公开动态，复用 C 的动态摘要 | A |

动态摘要包括 `id`、`author`（`id`、`nickname`、`avatarUrl`）、`content`、`imageUrls`、`visibility`、`likeCount`、`commentCount`、`likedByMe` 和 `createdAt`。`visibility` 取 `public` 或 `private`，仅作者可查看 `private`。时间流以发布时间和 ID 倒序作为稳定排序。成员 A 负责列表承载和导航，成员 C 负责卡片的交互及接口。

## 数据与权限

- 数据表至少包含用户、会话、动态、图片、评论、点赞和关注。学号唯一，点赞和关注分别按用户与目标组合去重。
- 使用服务端会话与 HttpOnly Cookie。记住我延长会话有效期，服务端校验访问权限和封禁状态，封禁后使现有会话失效。密码保存哈希。公开响应省略学号和凭据。
- 游客可读取公开首页及动态详情。登录且未封禁的学生可互动。动态删除由服务端确认作者，管理接口由服务端确认管理员角色。
- 本地图片限制类型和大小，图片链接只接受 `http` 和 `https`。动态文本与评论以纯文本展示。联调数据使用虚构学号和演示素材。
