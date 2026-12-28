# 技术与接口约定

## 多人多端的运行方式

前端使用原生 HTML5、CSS3 和 JavaScript，Spring Boot 3 和 Spring MVC 提供页面和同源 JSON 接口。电脑与手机打开同一个服务地址即可共享 MySQL 8.0（本地可用 H2）中的账号、关注关系、动态、点赞和评论。上传文件保存在同一主机的 `uploads/` 目录。

当前预览使用原生 JavaScript 单页面应用。浏览器加载一次 `public/index.html`，再由 `public/main.js` 读取 Hash 路由并更新主内容区。启动步骤见 [README](../README.md)。账号、会话、动态、上传记录、点赞、评论、关注关系、一对一私信和互动通知均已接入 MySQL 8.0（本地可用 H2）。

| 页面 | 路径约定 | 负责 |
| --- | --- | --- |
| 首页 | `/#/home`，根地址默认进入首页 | A |
| 关注 | `/#/following`，可追加 `?author=user-01` 按作者筛选 | A |
| 发布 | `/#/publish` | C |
| 私信 | `/#/message` 会话列表，`?box=requests` 消息请求，`?peer=<用户ID>` 聊天 | 项目组 |
| 通知 | `/#/notification?type=all`，可选 `likes` 或 `comments` | 项目组 |
| 个人主页 | `/#/profile`、`/#/profile/comments`、`/#/profile/likes`、`/#/profile/bookmarks` | B、C |
| 他人主页 | `/#/user?id=...`，可加 `&tab=comments&type=reply` 或 `&tab=likes`。本人转入对应个人分栏 | A |

B 的登录、注册、找回、编辑、管理入口分别为 `#/login`、`#/register`、`#/forgot`、`#/settings`、`#/admin`。C 的动态详情为 `#/post?id=...`。

## 接口约定

所有路径加 `/api` 前缀。成功返回 `{ "data": ... }`，列表的 `data` 包含 `items` 和 `nextCursor`。失败返回 `{ "error": { "code": "...", "message": "..." } }`，使用 `400` 校验错误、`401` 未登录、`403` 无权限、`404` 不可见或不存在、`409` 学号重复等状态码。时间字段统一用 ISO 8601，前端按浏览器时区展示。

| 操作 | 请求 | 关键输入或输出 | 负责 |
| --- | --- | --- | --- |
| 注册、登录、登出、当前账号 | `POST /auth/register`、`POST /auth/login`、`POST /auth/logout`、`GET /auth/me` | `studentId`、`password`、`rememberMe`，注册另接收资料字段。`me` 返回 `id`、`role`、`nickname`、`avatarUrl` | B |
| 找回密码、修改资料 | `POST /auth/password-reset`、`PATCH /users/me` | 找回使用仅供演示的管理员发放一次性验证码，提交 studentId、code 及 newPassword。资料字段为 `nickname`、`avatarUrl`、`bio`、`interests` | B |
| 公开资料 | `GET /users/:id` | 返回公开资料和账号 ID，与 `GET /auth/me` 一样包含只读整数 `followingCount` 和 `followerCount` | B |
| 搜索用户 | `POST /users/search` | JSON 传 `keyword`（去除首尾空白后 1–24 字）、`limit`（默认且最多 20）、`cursor`（首屏为 null）。登录后完整学号优先，其次为昵称全等、昵称包含，同组按 ID 排序。返回 `items, total, nextCursor, loginForStudentId`。每项仅含 id、nickname、avatarUrl、bio、interests、followedByMe、isMe、matchType（studentId 或 nickname）。游客只匹配昵称，输入 6–16 位数字均提示登录。排除管理员、封禁和旧占位账号。 | 项目组 |
| 搜索动态 | `POST /posts/search` | JSON 参数同用户搜索，按正文包含关键词匹配，按发布时间和 ID 倒序，仅返回未封禁作者的公开动态。返回 `items, nextCursor`，每项含 `id, content, createdAt, nickname, avatarUrl`。 |
| 管理账号 | `GET /admin/users`、`PATCH /admin/users/:id/status`、`POST /admin/users/:id/reset-profile` | 管理员通过 `POST /admin/users/:id/reset-code` 签发验证码。查看账号、封禁和恢复，重置头像、昵称、简介和兴趣为默认值 | B |
| 查看动态流和作者动态 | `GET /posts?scope=all`、`GET /posts?authorId=&cursor=&limit=` | 倒序返回可见动态，`limit` 默认 20、最大 50。作者本人查询自己的历史可包含仅自己可见的动态 | C |
| 上传与发布 | `POST /uploads`、`POST /posts` | 上传用 `multipart/form-data`，字段名 `image`，限单张 JPEG/PNG/WebP/GIF 且不超过 5 MB，返回同源相对 `url`。发布用 `content`（≤2000 字）、`imageUrls`（≤9 个）、`visibility`；本地地址须为当前用户上传，外链只接受 `http/https`；发布页同时支持本地选图和粘贴图片链接 | C |
| 动态详情、删除 | `GET /posts/:id`、`DELETE /posts/:id` | 详情含时间、点赞数与评论列表，删除限作者 | C |
| 点赞、取消点赞、评论 | `PUT /posts/:id/like`、`DELETE /posts/:id/like`、`POST /posts/:id/comments` | 点赞操作返回 `likedByMe` 和 `likeCount`。评论请求含 `content`，回复时另传 `parentId`，重试复用可选的 `clientCommentId` | C |
| 删除自己的评论 | `DELETE /posts/:id/comments/:commentId` | 清空正文，保留有效回复，返回 `id`、`deletedAt` 和 `commentCount` | 项目组 |
| 我的评论、我的点赞 | `GET /me/comments`、`GET /me/likes` | 需要登录，分页返回当前用户自己的评论（含原动态预览）和点赞过的动态，供个人主页“评论 / 点赞”分栏使用 | C |
| 公开主页互动 | `GET /users/:id/comments`、`GET /users/:id/likes` | 公开帖下的有效评论和回复、点赞过的公开帖。评论支持 `type=all/post/reply`，两者均支持游标分页 | A、C |
| 分栏计数 | `GET /users/:id/activity-counts`、`GET /me/activity-counts` | `notes`、`comments`（含回复）、`replies`、`likes`。只有 `/me` 包括本人私密记录及 `bookmarks` 数量 | A、C |
| 私人收藏 | `PUT /posts/:id/bookmark`、`DELETE /posts/:id/bookmark`、`GET /me/bookmarks` | 写入返回 `bookmarkedByMe`，列表按收藏时间倒序分页，仅登录本人可读 | C |
| 关注状态与统计、关注、取关 | `GET /users/:id/follow-stats`、`PUT /users/:id/follow`、`DELETE /users/:id/follow` | 返回目标用户的 `followingCount`、`followerCount` 和当前访问者的 `followedByMe`，公开资料也包含这三项。写入操作从会话识别当前用户，重复操作不重复计数，禁止关注自己，最多关注 1000 人 | A |
| 关注作者 | `GET /users/me/following` | 登录后返回已关注作者的 id、nickname 和 avatarUrl，前端据此筛选当前可见的公开动态 | A |
| 主页关系列表 | `GET /users/:id/following`、`GET /users/:id/followers` | 传入主页用户的实际 ID。公开列表仅含 id、nickname、avatarUrl，排除封禁账号。按关注时间倒序，每页 20 人，下一页携带 `?cursor=上次返回的nextCursor` | A |
| 关注动态流 | `GET /feeds/following?authorId=&cursor=&limit=` | 登录后分页返回已关注账号的公开动态，按时间倒序，可选作者筛选不会绕过关注限制 | A |

### 一对一私信

以下路径也使用 `/api` 前缀。登录身份来自会话 Cookie，前端另传 `X-Litchi-User` 核对当前页面所属用户，换号后旧页面请求返回 401。所有操作以当前用户和对方用户 ID 确定会话。未登录不能使用私信接口。

| 请求 | 说明 |
| --- | --- |
| `GET /me/conversations?box=inbox` | 会话列表，包括自己已发出的等待中请求。`box=requests` 仅含待处理的收件请求。按最后消息序号倒序分页，`cursor` 传上页 `nextCursor`。 |
| `GET /me/share-targets` | 返回已同意聊天的用户和互关好友，按用户去重，最近聊天在前。支持 `cursor`、`limit`。每项仅包含 `id, nickname, avatarUrl`。 |
| `GET /me/chats/:peerId` | 返回 `conversationId`、`peer`、`state`、`canSendText`、`canHandleRequest`、`canShare`。未发消息时不建会话。 |
| `GET /me/chats/:peerId/messages` | 最新一页或按 `before` 加载更早消息，按 `after` 增量获取新消息。两个参数互斥。返回 `chat, items, nextCursor, invalidated`，页内按序号正序。增量请求同时传入 `refreshFrom` 时，`invalidated` 列出该会话从此序号至 `after` 间已失效的帖子卡片消息 ID。列表与消息默认每页 20 条，最多 50 条。 |
| `POST /me/chats/:peerId/messages` | 文字传 `{kind:"text", text, clientMessageId}`，转发传 `{kind:"post", postId, clientMessageId}`，两种内容互斥。文字去掉首尾空白后 1–500 个 Unicode 码点。客户端 ID 使用字母、数字、下划线或连字符，最多 100 位。重试复用 ID，改变内容或接收者返回 409。 |
| `PUT /me/chats/:peerId/request` | 收件人提交 `{action:"accept"}` 或 `{action:"ignore"}`，直接回复也表示接受。 |
| `PUT /me/chats/:peerId/read` | 上报 `{throughMessageId}`，只能推进本人的当前会话已读位置。 |
| `GET /me/unread-counts` | 返回 `userId, messages, requests, notifications`。私信角标为 `messages + requests`，通知角标独立显示 `notifications`。 |

状态包括 `new`（可发首条）、`waiting`（禁止追加）、`request`（可处理）、`ignored`（仅接收方可见）、`direct`（互关或已经同意）和 `blocked`（对方账号封禁，既有记录只读）。`canShare` 只表示双方是否可以直接聊天。发送时在写事务内复核双方关系和公开动态的可见性。不可直接聊天返回 403，原帖已删除、私密或作者被封禁时返回 404。

转发不产生新动态。消息中的 `post` 为读取时生成的 `{id, author, excerpt, thumbnail}`，含当前作者昵称、最多 120 字的摘要和第一张图片地址。无图时 `thumbnail` 为空。不可见时 `postId` 和 `post` 均返回 null。会话列表只显示通用分享提示。

### 互动通知

路径使用 `/api` 前缀，沿用会话身份及 `X-Litchi-User` 核对。通知只对收件人可见。写操作返回 `{ unread }`，表示所有分类的剩余未读总数。

| 请求 | 说明 |
| --- | --- |
| `GET /me/notifications?type=all` | `all` 全部、`likes` 赞、`comments` 一级评论与回复。按通知序号倒序，`limit` 默认 20、最多 50，下一页传 `cursor=上一页的 nextCursor`。返回 `items, nextCursor, throughId, unread`。 |
| `PUT /me/notifications/:id/read` | 发送 `{}`。重复标记保留首次已读时间。记录已撤销、不可见或不属于当前账号时返回 404。 |
| `PUT /me/notifications/read-all` | 发送 `{throughId}`，使用首屏返回的跨分类最新序号，空列表上界为 0。仅标记该序号及以前的可见通知，后到的互动保持未读。 |

每项含 `id, type, actor, post, commentId, rootId, content, parent, createdAt, readAt`。`like` 和 `comment` 通知帖子作者，`reply` 只通知直接父评论作者，跳过本人。点击正文用 `post.id` 打开原帖，评论或回复用新留言的 `commentId` 定位，`rootId` 辅助展开。父评论已删除时只显示占位。撤赞、删除触发留言或删除原帖后，对应通知从列表和未读统计移除。

### 动态与上传

动态摘要包括 `id`、`author`（`id`、`nickname`、`avatarUrl`）、`content`、`imageUrls`、`visibility`、`likeCount`、`commentCount`、`likedByMe`、`bookmarkedByMe` 和 `createdAt`。`visibility` 取 `public` 或 `private`，仅作者可查看 `private`。时间流以发布时间和 ID 倒序作为稳定排序。成员 A 负责列表承载和导航，成员 C 负责卡片的交互及接口。

动态与上传接口的完整请求字段、响应示例、错误码、权限矩阵和数据库表见 [动态后端技术文档](posts-backend.md)。成功响应仍为 `{ "data": ... }`，动态列表的 `data` 为 `{ "items": [...], "nextCursor": string | null }`，游标对客户端不透明。

## 数据与权限

- 数据表至少包含用户、会话、动态、图片、评论、点赞和关注。学号唯一，点赞和关注分别按用户与目标组合去重。
- 使用服务端会话与 HttpOnly Cookie。记住我延长会话有效期，服务端校验访问权限和封禁状态，封禁后使现有会话失效。密码保存哈希。公开响应省略学号和凭据。
- 游客可读取公开首页及动态详情。登录且未封禁的学生可互动。动态删除由服务端确认作者，管理接口由服务端确认管理员角色。
- 本地图片限制类型、内容签名和大小，图片外链只接受 `http` 和 `https`。本地上传文件按引用授权：被公开动态引用后任何人可读；仅被私密动态引用或尚未发布时仅上传者本人可读，其他访问按不存在处理。外链图片由第三方托管，无法由本项目控制其访问权限。动态文本与评论以纯文本展示。联调数据使用虚构学号和演示素材。
