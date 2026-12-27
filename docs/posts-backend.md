# C 同学模块技术文档：动态发布与浏览后端

本文档说明 Litchi 的动态、图片上传、点赞、评论与作者删除功能。它与现有用户系统、前端页面和 SQLite 数据库共同工作，不依赖任何第三方 npm 包。

## 1. 技术栈与模块分工

- 运行环境：Node.js 24（使用内置 `node:sqlite`、`Request.formData()` 和全局 `fetch`）。
- HTTP 服务：`node:http`，当前为课程演示用的单进程服务。
- 数据存储：SQLite，默认文件为 `database/campus.db`。
- 上传图片：保存在 `uploads/`，通过同源 `/uploads/<文件名>` 访问。
- 前端：原生 HTML、CSS、JavaScript 单页面应用，Hash 路由。

| 文件 | 职责 |
| --- | --- |
| `server/dev.mjs` | 启动入口，加载配置、初始化数据库、提供静态页面并挂载 API |
| `server/app.mjs` | 把 `/api/posts*`、`/api/uploads` 和 `/uploads/*` 交给 C 的处理器，其余 `/api/*` 交给 B 的账号处理器 |
| `server/posts.mjs` | 动态、图片、点赞、评论及权限校验的全部业务逻辑 |
| `server/database.mjs` | 打开 SQLite 连接，设置外键/WAL，执行建表脚本 |
| `server/auth.mjs` | 从 HttpOnly Cookie 读取会话并查询未封禁的当前用户 |
| `server/http.mjs` | JSON 请求读取、同源检查、统一响应和错误处理 |
| `server/accounts.mjs` | B 负责的注册、登录、资料与管理员接口 |
| `database/schema.sql` | 全部业务表、索引与约束 |
| `database/demo-seed.mjs`、`database/seed.mjs` | 可选的本地演示数据种子 |
| `public/services/postService.js` | 前端请求封装、乐观表单校验和错误转换 |
| `public/services/sessionService.js` | 真实 `/api/auth/me` 与账号接口请求 |
| `public/services/feedService.js` | 首页动态、作者动态及关注页的列表适配 |

请求流程：

1. 浏览器把同一源的 `/api/...` 请求发给服务器，HttpOnly `sid` Cookie 自动携带。
2. `server/dev.mjs` 交给 `createApp()`；C 的路径进入 `posts.handleApi()`。
3. `posts.mjs` 通过 `requireUser()` 或 `optionalUser()` 识别身份，执行校验和 SQL。
4. 成功返回 `{ "data": ... }`，失败返回统一 JSON 错误。
5. 前端 `postService.js` 把响应的 `data` 交给页面，把错误转成带 `code`、`message`、`status` 的 `ApiError`。

## 2. 启动、配置和演示数据

在项目根目录安装依赖（sharp 用于生成缩略图和预览图）并启动服务。

```powershell
npm ci
npm test
npm run preview
```

然后打开 `http://127.0.0.1:3000/`。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `LITCHI_DB` | `database/campus.db` | SQLite 文件路径，测试可用 `:memory:` |
| `LITCHI_UPLOAD_DIR` | `uploads/` | 上传文件保存目录 |
| `ADMIN_PASSWORD` | 无 | 首次启动时创建管理员账号的密码 |

`npm run preview:lan` 会把服务监听在 `0.0.0.0`，用于可信局域网内电脑与手机联调；未加 `--lan` 时只监听 `127.0.0.1`。

### 可选演示数据

新数据库的动态表为空。为了便于本地验收和答辩，可在**停止预览服务后**执行：

```powershell
npm run seed:demo
npm run preview
```

种子会写入：

- 两位虚构学生：`90000001 / litchiDemo123`（阿橘）、`90000002 / litchiDemo123`（林夏）；
- 三条公开动态、五条评论、三条点赞；
- 图片使用仓库内的 `/mock/media/...` 演示素材。

种子具有幂等保护：只要已存在演示账号、演示学号或已有动态，就会跳过并输出原因，不会覆盖真实数据。生产或录入真实数据后不要执行演示种子。

## 3. 数据库设计

数据库连接在 `server/database.mjs` 统一创建。启动时执行 `PRAGMA foreign_keys = ON`、`PRAGMA busy_timeout = 5000`，文件型数据库开启 WAL；随后执行可重复运行的 `schema.sql`（全部为 `CREATE TABLE/INDEX IF NOT EXISTS`）。旧数据库只要重启服务就会自动补建本次新增的表，不需要删除原库。升级前仍建议备份数据库和 `uploads/`。

### 3.1 users / sessions 的依赖

账号表由 B 维护：`users.id` 是 `TEXT`，真实注册用户为 UUID；`sessions` 保存会话。C 的表只通过 `users(id)` 外键关联，不复制账号字段，也不会在公开响应中返回学号、密码哈希等隐私字段。

### 3.2 新增表

**posts**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | 新动态为随机 UUID；演示种子保留 `post-001` 等可读 ID |
| `authorId` | `TEXT NOT NULL` | 外键 → `users(id)`，删除用户时级联删除其动态 |
| `content` | `TEXT NOT NULL` | 去除首尾空白后的正文，可为空字符串（仅图片） |
| `visibility` | `TEXT NOT NULL` | `public` 或 `private`，CHECK 约束 |
| `createdAt` | `TEXT NOT NULL` | UTC ISO 8601 时间字符串 |

索引：`(createdAt DESC, id DESC)`、`(authorId, createdAt DESC, id DESC)`。

**post_images**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | 内部排序主键，不对外暴露 |
| `postId` | `TEXT NOT NULL` | 外键 → `posts(id)`，级联删除 |
| `url` | `TEXT NOT NULL` | 本站 `/uploads/...` 地址或 `http/https` 外链 |
| `position` | `INTEGER NOT NULL` | 从 0 开始的顺序，`UNIQUE(postId, position)` |

**comments**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `postId` | `TEXT NOT NULL` | 外键 → `posts(id)`，级联删除 |
| `authorId` | `TEXT NOT NULL` | 外键 → `users(id)` |
| `content` | `TEXT NOT NULL` | 去除首尾空白的评论正文 |
| `createdAt` | `TEXT NOT NULL` | UTC ISO 8601 |
| `clientCommentId` | `TEXT` | 可空。与作者 ID 组成唯一索引，用于评论重试去重，不在公开响应中返回 |
| `parentId` | `TEXT` | 直接回复的评论 ID，一级评论为 NULL |
| `rootId` | `TEXT` | 所属一级评论 ID，一级评论本身为 NULL |
| `deletedAt` | `TEXT` | 有效评论为 NULL，删除后写入 UTC 时间并将正文清空 |

保留动态及作者的时间索引，新增楼层时间索引、直接上级索引和仅包含有效评论的动态索引。原有库在启动时自动补列，原有数据均作为一级评论。

**likes**

复合主键 `(postId, userId)`，从数据库层面保证同一用户对同一动态只记一次赞。两个字段分别外键关联 `posts`、`users`，删除动态或用户时级联清理。`createdAt` 记录首次点赞时间。

索引：`(userId)`、`(userId, createdAt DESC, postId DESC)`，后者支持按点赞时间倒序读取“我的点赞”。

**uploads**

记录已上传文件，`id`、`userId`、`url`（唯一）、`mime`、`size`、`createdAt`。发布时若图片地址以 `/uploads/` 开头，必须是当前用户自己上传且登记在 `uploads` 中的地址，不能借用他人的上传结果或任意拼接路径。删除动态不会删除已上传文件，因为同一上传地址可能被再次引用；课程演示环境不自动清理孤儿文件。图片的读取权限由 `uploads.userId` 和 `post_images` 中是否存在引用它的 `visibility='public'` 动态共同决定，详见 5.8。

### 3.3 排序与时间

- 动态列表统一按 `createdAt DESC, id DESC`；`createdAt` 相同时用 ID 保证稳定顺序。
- `nextCursor` 是包含上一页最后一条 `createdAt` 与 `id` 的不透明 Base64URL JSON，只对客户端可见，不解析具体内容。
- 评论按 `createdAt ASC, id ASC`（从旧到新）。
- “我的评论”按评论 `createdAt DESC, id DESC`（最新评论在前）；“我的点赞”按点赞时间 `createdAt DESC, postId DESC`（最近点赞在前）。
- 前端展示时把 ISO 时间转为浏览器本地时区；列表显示相对时间，详情显示绝对时间。

## 4. API 通用约定

- 所有接口前缀：`/api`。
- 成功：`{ "data": ... }`。
- 失败：`{ "error": { "code": "...", "message": "..." } }`。
- C 的 JSON 写请求必须带 `Content-Type: application/json`，请求体为对象，最大 64 KiB（图片上传单独限制）。
- 所有 `/api` 响应带 `Cache-Control: no-store`；`X-Content-Type-Options: nosniff`。
- 写请求若带 `Origin`，必须等于当前 `http://<Host>`；否则返回 403，防跨站请求。
- Cookie 由 B 的登录接口设置：`sid=<随机值>; HttpOnly; Path=/; SameSite=Lax`，脚本无法读取，退出或封禁后会话失效。
- 图片上传使用 `multipart/form-data`，其余写请求使用 JSON。

### 4.1 错误码

| HTTP | `code` | 场景 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 正文/评论长度、空内容、图片数量或地址、非法游标/参数、错误 JSON 等 |
| 401 | `UNAUTHORIZED` | 未登录、Cookie 缺失/过期、账号被封禁 |
| 403 | `FORBIDDEN` | 删除他人的公开动态、来源不合法；其余无权操作 |
| 404 | `NOT_FOUND` | 动态不存在、私密动态对他人不可见、未知路由、上传文件不存在 |
| 405 | `METHOD_NOT_ALLOWED` | 已知路径使用了不支持的方法 |
| 413 | `PAYLOAD_TOO_LARGE` | JSON/表单请求体过大或单张图片超过 5 MB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON 接口不是 JSON、上传不是 multipart |
| 500 | `INTERNAL_ERROR` | 服务内部错误；响应不泄露 SQL/堆栈 |

账号接口（B）仍使用原有的 `HTTP_<状态码>` 错误码，不影响前端按 `message` 展示。

### 4.2 数据对象

**PostSummary（列表条目）**

```json
{
  "id": "0d647f0a-9e1b-4d30-a7e4-1bdcce76bff0",
  "author": { "id": "user-01", "nickname": "阿橘", "avatarUrl": "/mock/media/aju.svg" },
  "content": "今晚七点，南区操场夜跑，有人一起吗？",
  "imageUrls": [],
  "visibility": "public",
  "likeCount": 1,
  "commentCount": 2,
  "likedByMe": false,
  "bookmarkedByMe": false,
  "createdAt": "2026-12-26T05:19:49.229Z"
}
```

**PostDetail** 在 PostSummary 上增加两个数组。`comments` 只含有效评论和回复，按时间正序，长度等于 `commentCount`。`deletedComments` 只含仍有有效后代的已删除祖先，每项仅返回 `id`、`parentId`、`rootId`、`createdAt`、`deletedAt`。展示楼层时可按 ID 合并，旧页面继续使用原来的有效评论列表。`likedByMe` 只针对当前登录者计算，游客始终为 `false`。

**Comment**

```json
{
  "id": "b6e9f4d9-71c3-4b84-b4df-6e56e1bd4ec5",
  "author": { "id": "user-02", "nickname": "林夏", "avatarUrl": "/mock/media/linxia.svg" },
  "content": "算我一个，七点东门见！",
  "parentId": null,
  "rootId": null,
  "replyTo": null,
  "createdAt": "2026-12-26T05:20:49.000Z"
}
```

公开响应中不包含 `studentId`、`passwordHash`、内部 `likedByUserIds` 等信息。

## 5. 接口说明

### 5.1 上传一张图片

`POST /api/uploads`，需要登录。

- 请求：`multipart/form-data`，字段名必须是 `image`，每次恰好一个文件。
- 支持：JPEG、PNG、WebP、GIF。
- 大小：大于 0 且不超过 5 × 1024 × 1024 字节。
- 成功 `201`：

```json
{ "data": { "url": "/uploads/5fc0f6ee-9723-4b25-9000-2e0ab0c6e323.png", "mime": "image/png", "size": 3482 } }
```

- 文件保存名为随机 UUID 加根据内容检测出的扩展名，不使用用户原始文件名。
- 返回的 `url` 是**同源相对地址**，电脑和手机访问同一个服务时都能使用。

示例：

```bash
curl -i -b cookies.txt -F "image=@photo.png;type=image/png" http://127.0.0.1:3000/api/uploads
```

上传安全校验：

1. 只接受已登录且未封禁账号；
2. 只接受 multipart，且限制总请求体；
3. 同时检查声明的 MIME 和文件头魔数，并且两者必须一致；
4. 拒绝 SVG、HTML、文本伪装成图片等；
5. 固定白名单扩展名和 `Content-Type`，响应带 `X-Content-Type-Options: nosniff`；
6. 上传目录不在 `public/` 内，不经受静态目录遍历，只按精确 `uploads.url` 和文件名校验读取；
7. 上传成功后才把 URL 归属写入 `uploads` 表，发布时再次校验归属；
8. 未发布或仅被私密动态引用的文件只对上传者本人可读；权限不满足按 404 隐藏，且响应禁止公共缓存。

### 5.2 发布动态

`POST /api/posts`，需要登录。

请求 JSON：

```json
{
  "content": "图书馆的晚霞\n今天第一次用新样式发笔记。",
  "imageUrls": ["/uploads/5fc0f6ee-9723-4b25-9000-2e0ab0c6e323.png"],
  "visibility": "public"
}
```

- `content`：字符串，去除首尾空白后不超过 2000 字符。
- `imageUrls`：数组，最多 9 个，按数组顺序保存。
  - `/uploads/...` 必须是当前用户自己上传的地址；
  - 也接受 `http` 或 `https` 图片外链，发布页的“粘贴图片链接”输入框可直接添加；同一动态可混用本地上传与外链。
- `visibility`：`public` 或 `private`；`private` 只出现在作者本人的列表与详情中。
- `content` 与 `imageUrls` 至少一个非空。
- 成功 `201`，`data` 为创建后的完整 PostDetail（`comments: []`、计数为 0、`likedByMe:false`），前端直接使用返回的 `id` 进入详情。
- 动态插入和图片顺序写入在同一个事务中完成。

### 5.3 查看动态列表 / 作者动态

`GET /api/posts`，无须登录。

查询参数：

| 参数 | 说明 |
| --- | --- |
| `scope` | 可省略，当前只支持 `all`（传其他值返回 400） |
| `authorId` | 只列某位作者的动态，例如 B 个人主页 |
| `cursor` | 上一页返回的 `nextCursor`，首页请求不传 |
| `limit` | 可选，每页条数 1–50，默认 20 |

响应：

```json
{
  "data": {
    "items": [ /* PostSummary，按时间倒序 */ ],
    "nextCursor": "eyJjcmVhdGVkQXQiOiAiMjAyNi0xMi0yNlQwNToxOTo0OS4yMjlaIiwgImlkIjogInBvc3QtMDAxIn0"
  }
}
```

- 游客只能看到 `visibility=public`；
- 登录用户可以看到公开动态及自己发布的私密动态；
- 指定 `authorId` 为他人时，不返回对方的私密动态；
- 最后一页 `nextCursor` 为 `null`；
- 翻页期间新增动态不会改变旧游标的分页边界，不会重复或跳过旧数据；
- 非法游标、非法 `limit`、非法 `scope` 都返回 400 `VALIDATION_ERROR`。

### 5.4 查看动态详情

`GET /api/posts/:id`，无须登录。

- 公开动态：任何人可读。
- 私密动态：只有作者本人可读；游客或他人得到 `404 NOT_FOUND`，不暴露该动态是否存在。
- 成功 `200`，`data` 为 PostDetail，`comments` 按时间从旧到新；`likedByMe` 随当前登录者变化。

### 5.5 删除动态

`DELETE /api/posts/:id`，需要登录且为作者。

- 游客：401。
- 动态不存在，或为他人私密动态：404。
- 他人的公开动态：403 `FORBIDDEN`。
- 作者删除成功：`200`，`{ "data": { "id": "<动态 ID>" } }`。
- 数据库级联删除该动态的图片关系、评论、点赞；已上传的物理文件保留在 `uploads/`，不会影响其他引用。

### 5.6 点赞 / 取消点赞

- `PUT /api/posts/:id/like`：点赞。
- `DELETE /api/posts/:id/like`：取消点赞。
- 都需要登录，且动态必须对当前用户可见。
- 两个操作都是幂等的：重复点赞不会多加，重复取消不会减成负数。
- 成功 `200`：`{ "data": { "likedByMe": true, "likeCount": 2 } }`（取消时 `likedByMe:false`）。
- 对不存在或不可见的动态返回 404。

- 新增点赞时提醒动态作者，自己点赞不提醒。撤赞删除对应通知，再次点赞会产生新的通知。

### 5.7 发表评论

`POST /api/posts/:id/comments`，需要登录。

直接评论动态时提交 `{ "content": "这是一条评论" }`。回复评论时提交 `{ "content": "我也去", "parentId": "目标评论 ID" }`。省略 `parentId` 或传 null 均为一级评论。后端从目标推导 `rootId`，忽略客户端传入的楼层。

前端每次发送新评论时生成 `clientCommentId`，网络失败后重试同一草稿复用该 ID。接口兼容省略该字段，传入时只允许 1–100 位英文字母、数字、下划线或连字符。同一作者以同一 ID 重试相同动态、正文和上级时返回已有评论，目标或正文冲突、已删除的旧请求返回 409 `COMMENT_CONFLICT`。

一级评论通知动态作者，回复只通知直接上级作者，均跳过本人。删除留言时同步撤销该条通知。详见[互动通知接口](../interface.md#互动通知)。

返回的 `replyTo` 表示直接回复对象。一级评论为 null。目标有效时包含 `id`、`author`、`content`、`deletedAt`。已删除的目标只返回 `id` 和 `deletedAt`。不存在或跨帖的目标返回 404，已删除目标返回 409 `COMMENT_DELETED`，楼层内仍有效的其他回复可继续被回复。

- 去除首尾空白后 1–500 字符，非字符串、空白、超长返回 400。
- 动态不存在或私密动态对当前用户不可见返回 404。
- 成功 `201`：

```json
{
  "data": {
    "comment": { "id": "uuid", "author": { "id": "uuid", "nickname": "……", "avatarUrl": "……" }, "content": "这是一条评论", "createdAt": "2026-12-26T05:30:00.000Z", "parentId": null, "rootId": null, "replyTo": null },
    "commentCount": 3
  }
}
```

前端据此追加评论并同步详情操作栏、评论标题中的数量。

#### 删除自己的评论

`DELETE /api/posts/:id/comments/:commentId` 仅允许评论作者操作。未登录返回 401，删除他人的评论返回 403。动态不可见、评论不存在、已删或不属于指定动态均返回 404。成功返回 200，`data` 包含 `id`、`deletedAt` 和删除后的 `commentCount`。单条评论删除时清空正文，保留楼层关系。删除动态仍级联清理该帖全部评论和回复。

### 5.8 读取上传图片

`GET /uploads/<uuid>.<jpg|png|webp|gif>`，按引用可见性授权。

- 只允许 GET；文件名由服务端上传时生成。
- 必须存在 `uploads` 记录和磁盘文件，并且满足以下任一条件才返回 200：
  1. 存在任意一条 **公开动态** 的 `post_images` 引用了该 URL（此时图片已是公开内容）；
  2. 请求携带有效登录会话，且当前登录者的 `users.id` 等于 `uploads.userId`（上传者本人）。
- 其他情况一律返回 `404 Not Found`，不区分“不存在”“未发布”“仅自己可见”或“属于别人”，避免泄露文件是否存在。封禁或会话过期后上传者也无法读取仅自己的图片。
- `?size=thumb` 和 `?size=preview` 分别生成长边不超过 480px 和 1200px 的 WebP，沿用原图鉴权，公开图片使用 `public, max-age=0, must-revalidate`。缓存写入上传目录内的 `.previews`，无需数据库迁移。
- `?download=1` 以附件形式返回原文件，使用 `private, no-store`。
- 无参数且被公开动态引用的原图响应使用 `Cache-Control: public, max-age=31536000, immutable`，可以共享缓存。
- 仅上传者可见的响应（包括已上传但尚未发布、仅被私密动态引用、公开动态删除后不再有公开引用）：`Cache-Control: private, no-store`，不写入浏览器/代理共享缓存。404 等错误响应也带 `Cache-Control: no-store`。
- 所有成功响应带正确的图片 `Content-Type` 和 `X-Content-Type-Options: nosniff`；其他方法返回 405。
- 若同一上传 URL 同时被公开与私密动态引用，以公开引用为准（文件已经是公开内容）。外链图片由第三方托管，不受本服务读取授权控制；需要保密应使用本地上传。

### 5.9 我的评论

`GET /api/me/comments`，需要登录。

- `type=all` 为默认值。`type=post` 筛选对动态的直接评论，`type=reply` 筛选回复。分类筛选在分页前执行。已删除评论不进入记录。每项包含 `parentId`、`rootId`、`replyTo`，可用 `post.id` 和评论 `id` 定位原对话。

- 只返回当前登录者自己的评论，包含在公开动态、本人动态或本人私密动态下发表的评论；评论随动态删除时已级联移除，不会出现悬空记录。
- 可选查询参数：`cursor`（上一页的 `nextCursor`）、`limit`（1–50，默认 20）。
- 成功 `200`，列表按评论时间倒序，每条的 `data` 形如：

```json
{
  "data": {
    "items": [
      {
        "id": "评论 UUID",
        "content": "好呀，记得穿亮色衣服，跑完一起拉伸。",
        "parentId": null,
        "rootId": null,
        "replyTo": null,
        "createdAt": "2026-12-26T05:21:49.000Z",
        "post": {
          "id": "post-001",
          "author": { "id": "user-01", "nickname": "阿橘", "avatarUrl": "/mock/media/aju.svg" },
          "content": "今晚七点，南区操场夜跑，有人一起吗？……",
          "imageUrls": [],
          "visibility": "public",
          "likeCount": 1,
          "commentCount": 2,
          "likedByMe": false,
          "bookmarkedByMe": false,
          "createdAt": "2026-12-26T05:19:49.229Z"
        }
      }
    ],
    "nextCursor": null
  }
}
```

- `post` 与动态列表使用同一个 PostSummary 结构，包含作者、首图/全部图片地址、可见性、计数和当前用户对该帖的 `likedByMe`。
- 游客或会话失效返回 401；不能通过该接口读取别人的评论列表（没有 `authorId` 参数）。

### 5.10 我的点赞

`GET /api/me/likes`，需要登录。

- 返回当前用户点赞过、并且当前仍有权限查看的动态（公开动态或本人私密动态），按点赞时间倒序。
- 可选查询参数：`cursor`、`limit`（1–50，默认 20）。
- 成功 `200`，`data` 与 `GET /api/posts` 相同：`{ "items": [PostSummary...], "nextCursor": string | null }`。由于列表本身就是“我点赞过的”，其中每条的 `likedByMe` 均为 `true`，`likeCount` 为当前完整点赞人数。
- 取消点赞后该动态不再出现在此接口；重新点赞会按新的点赞时间出现在最前。
- 游客返回 401；本接口不提供查看他人点赞列表的参数。

### 5.11 主页公开记录和计数

- `GET /api/users/:id/comments`、`GET /api/users/:id/likes` 返回指定活跃用户在公开动态下的有效互动。支持与本人接口相同的分页和评论分类，游客也可查看。作者不存在或封禁时返回 404。卡片上的 `likedByMe`、`bookmarkedByMe` 始终按访问者计算。
- `GET /api/users/:id/activity-counts` 返回 `notes`、`comments`（含回复）、`replies`、`likes`。`GET /api/me/activity-counts` 需要登录，计入本人可见私密内容并增加 `bookmarks`。公开统计没有收藏字段。

### 5.12 私人收藏

- `PUT /api/posts/:id/bookmark` 和 `DELETE /api/posts/:id/bookmark` 需要登录且能查看原帖。返回 `{ "data": { "bookmarkedByMe": true } }`，取消时为 false。重复收藏不改变排序，不触发点赞或通知。
- `GET /api/me/bookmarks` 只读登录者当前可见的记录，按 `createdAt DESC, postId DESC` 使用收藏时间分页。无公开收藏列表或公开收藏数。原帖删除时外键级联清理。

## 6. 权限矩阵

| 操作 | 游客 | 登录学生 | 作者本人 | 被封禁/会话失效 |
| --- | --- | --- | --- | --- |
| 读公开列表/详情 | 可以 | 可以 | 可以 | 可以（按游客） |
| 读私密动态 | 404 | 404 | 可以 | 404 |
| 上传、发布 | 401 | 可以 | — | 401 |
| 点赞/取消/评论公开动态 | 401 | 可以 | 可以 | 401 |
| 点赞/评论私密动态 | 401/404 | 404 | 可以 | 401 |
| 删除自己的动态 | 401 | 不可删除他人 | 可以 | 401 |
| 删除他人公开动态 | 401 | 403 | — | 401 |
| 删除他人私密动态 | 404 | 404 | — | 404 |
| 读取未发布 / 仅私密引用的上传图片 | 404 | 非上传者 404 | 上传者 200 | 404 |
| 读取被公开动态引用的上传图片 | 200 | 200 | 200 | 200 |
| 我的评论 / 我的点赞 / 我的收藏 | 401 | 仅返回本人记录 | 仅返回本人记录 | 401 |

管理员同样受账号封禁和会话规则约束；管理员不因角色而自动获得删除他人动态的权限。当前封禁只让账号失去写入与登录能力，已发布的公开动态仍可被游客读取；若课程要求封禁同时隐藏内容，需要另加管理员内容治理规则。

## 7. 前端对接说明

`public/services/postService.js` 已不再引用内存模拟存储：

- `listHomePosts()` → `GET /api/posts?scope=all&limit=50`，服务层按 `nextCursor` 取完当前全部分页（当前首页 UI 没有“加载更多”按钮，所以先全量取回；以后可改为增量加载）。
- `getPostsByAuthor(id)` → `GET /api/posts?authorId=...`，可用于按作者全量取回动态，主页分栏用分页接口。
- `getPostDetail(id)` → `GET /api/posts/:id`，404 转为 `null` 供页面显示“动态不存在或不可见”。
- `publishPost(draft)`、`deletePost`、`likePost`、`unlikePost`、`addComment` 全部使用对应真实 API。
- `uploadImages(files)` → 逐个文件 `POST /api/uploads`，返回真实 `/uploads/...` 预览地址；发布页取消选择时不再调用 `URL.revokeObjectURL`。上传后的预览请求由登录 Cookie 授权给上传者本人。
- `getMyComments()` → `GET /api/me/comments`，读取自己的评论及原动态预览；`getMyLikedPosts()` → `GET /api/me/likes`，读取点赞过的动态卡片。
- 错误统一转成 `ApiError`，保留服务端 `code/message/status`。

其他页面：

- 发布页既可选择本地文件（立即上传并显示真实 `/uploads/...` 预览），也可在“粘贴图片链接”输入框中添加 `http/https` 图片外链，两种方式可以同时使用；前端与后端都会拒绝非 http/https 链接、重复链接和超过 9 张的混合图片数量。最终提交只发送 `/uploads/...` 相对地址或外链，不再发送数据 URL 或 blob URL。
- 本人主页提供动态、评论、点赞和收藏四栏。他人主页仅展示前三栏的公开记录。`getActivityCounts()` 读取分栏总数，`getActivityPage()` 仅加载当前分栏和分类，每次 20 条。
  - 点击留言和父引用可定位楼层。打开原帖后返回时保留主页、分栏、分类和位置。
  - `setBookmark()` 设置本人收藏，操作栏和详情复用同一按钮。仅在本人对应列表取消点赞或收藏时移除卡片，更新数量和空态。
- 修改昵称/头像后由 SQL JOIN 读取最新资料，不再需要维护内存作者对象。
- 首页通过 `getHomeFeed()` 读取真实公开动态。
- `getFollowingFeed()` 从 `GET /api/users/me/following` 读取作者列表，经 `GET /api/feeds/following` 分页查询已关注作者的公开动态。支持可选的 authorId，分页和点赞状态沿用首页接口。
- `public/services/mockStore.js` 与旧的内存版测试已删除，避免刷新恢复样例、两个标签页数据不同步的问题。

## 8. 测试与验收

```powershell
npm ci
npm test
```

当前共 19 项 Node 测试，覆盖：

- B 原有账号、会话、封禁、密码重置；
- 动态发布、校验、公开/私密可见、作者筛选、详情；
- 游标分页（翻页中插入新动态）与非法参数；
- 上传认证、字段数量、MIME/魔数一致性、大小，以及上传文件“未引用仅上传者 / 私密引用仍仅上传者 / 公开引用后公开 / 删除公开动态后收回”的访问控制与缓存头；
- 点赞/取消幂等与列表/详情同步；
- 评论校验、顺序、计数；
- 删除权限、数据库级联清理；
- 封禁后的写操作拒绝；
- 两个独立服务连接同一 SQLite 文件与上传目录时，发布、点赞、评论、图片共享；
- “我的评论”按本人过滤、带原动态预览、含本人私密动态评论和游标分页；“我的点赞”按点赞时间排序、只返回本人记录、取消后移除；
- 演示种子、客户端表单校验、时间与笔记内容工具。

另外使用无界面 Edge 对真实运行的 `server/dev.mjs` 做过端到端冒烟：游客首页、详情/登录提示、演示账号登录、点赞和评论后整页刷新仍存在、关注页、个人主页、本地图片上传、图片链接及两者混用发布后跳转详情、私密上传图片对游客和其他登录用户返回 404、刷新后仍在首页、作者删除后刷新消失，全部通过。

个人主页分栏另行验证：访客访问子页跳登录、桌面/390px 手机分栏显示、评论卡片与原动态预览跳转、点赞网格与主页一致、取消点赞即时移除并刷新持久化、在动态页点赞后“点赞”数量与子页同步、全新账号三个空状态。预览截图在本地被忽略的 `submission/note-ui-preview/profile-*.png`。

### 手工验收建议

1. 停止旧服务，备份 `database/` 与 `uploads/`；在全新测试库执行 `npm run seed:demo` 后再启动。
2. 电脑用 `90000001` 登录，发布一条带本地图片的动态；手机访问主机局域网地址登录 `90000002`，刷新首页/详情应看到同一条动态，点赞评论后电脑刷新能看到变化。
3. 用新账号注册并发布私密动态，游客和其他学生访问直接 URL 应看到不可见；作者本人可读。
4. 退出后游客点击点赞/评论应跳转登录或提示登录，修改地址栏直接发 `PUT/POST` 应返回 401。
5. 检查 `uploads/` 下新文件能被手机通过同源相对 URL 加载。

## 9. 运维与已知边界

- **备份**：停止服务后备份 `database/campus.db`（含可能的 WAL 文件）和 `uploads/`。不要将数据库、上传内容提交到 Git；`.gitignore` 已忽略 `*.db`、WAL 和 `uploads/`。
- **重置本地演示环境**：只在确认不需要原数据时，停止服务后删除本地测试库和 `uploads/`，再重新建库/种子；不要对真实数据这样做。
- **单机范围**：当前 SQLite + 本地上传目录是单主机共享方案，适合课程局域网联调；不是多机部署架构。
- **未实现**：动态编辑；上传文件自动清理/定时清理；视频上传与播放；图片内容解码级病毒扫描或限速。图片仅做魔数与 MIME 校验，不校验完整解码结构。
- **外链图片**：服务端只校验 `http/https` 语法和长度，不代服务器抓取、转存或代理，因此外链图片的访问控制由第三方站点决定；需要保证私密性的图片应使用本地上传。浏览器显示外链可能受对方站点防盗链、CORS/CSP 或网络影响；发布页已提供链接输入并与本地上传混用。
- **演示账号**：`npm run seed:demo` 写入的密码只为本地演示，公开仓库中不要写入真实学号、真实密码或个人数据。
