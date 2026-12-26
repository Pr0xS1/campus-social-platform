# 数据库使用与更新说明

项目统一使用 SQLite。这个目录存放数据库结构、演示数据种子和使用说明。

后端启动时由 `server/database.mjs` 打开默认数据库，并自动执行 `database/schema.sql`。所有建表和索引语句都是 `IF NOT EXISTS`，因此旧库重启后会自动补建本次新增的动态相关表，不需要删库。连接会开启 `PRAGMA foreign_keys = ON`、`busy_timeout` 和文件库的 WAL 模式。

## 文件放在哪里

| 路径（相对 `database/`） | 用途 | 提交到 Git |
| --- | --- | --- |
| `README.md` | 表结构、初始化、升级和演示数据说明 | 是 |
| `schema.sql` | 全部表、约束和索引的当前完整结构 | 是 |
| `demo-seed.mjs` | 可选的两位虚学生、三条演示动态等种子数据 | 是 |
| `seed.mjs` | `npm run seed:demo` 的命令入口 | 是 |
| `migrations/` | 将来如需转换旧数据时，按编号放增量更新脚本 | 是 |
| `campus.db` | 后端实际读写的本地 SQLite 库 | 否 |
| `../uploads/` | 用户上传图片的保存目录 | 否 |

数据库文件在 `public/` 之外，上传目录也单独隔离。`.gitignore` 已忽略 `*.db`、WAL 和 `uploads/`，不要提交实际数据库、上传图片、真实学号或个人数据。

## 启动与初始化

在项目根目录使用 Node.js 24：

```powershell
npm test
npm run preview
```

`npm run preview` 会自动创建或升级默认库 `database/campus.db`；`LITCHI_DB` 可以指定独立测试库，`LITCHI_UPLOAD_DIR` 可以指定上传目录。无需安装第三方依赖，也无需手动执行 `schema.sql`。

### 可选演示数据

新库默认没有动态。为了方便本机预览和答辩，可以先停止服务，再运行一次：

```powershell
npm run seed:demo
npm run preview
```

种子写入两位虚构学生、三条公开动态、五条评论和三条点赞。演示账号为 `90000001`（阿橘）、`90000002`（林夏），演示密码为 `litchiDemo123`，仅用于本地课程演示。

种子会在已有演示账号、学号冲突或库中已有动态时跳过，不覆盖真实数据。`seedDemo()` 也由 `tests/demo-seed.test.mjs` 验证幂等。

### 旧数据库升级与备份

- 已有本地库：先停止服务，备份 `campus.db`（如存在 `-wal`、`-shm` 文件也一并备份）和 `uploads/`，再启动新版本。`schema.sql` 会用 `CREATE TABLE IF NOT EXISTS` 补建 `posts`、`post_images`、`comments`、`likes`、`uploads`，原有 `users`、`sessions`、`reset_codes` 不变。
- 新库：直接启动即可，无需手动创建空 `.db` 文件。
- 如将来需要修改已有列的约束或转换数据，请新增 `migrations/NNN_说明.sql`，先备份，再按编号执行；不要直接改写已执行过的历史脚本，也不要删除原库重建。
- 联调时只由运行共享后端的同学升级那台主机的数据库；其他设备通过同一个 HTTP 地址访问。

### 管理员初始化与账号验证

在 PowerShell 中使用以下命令首次创建管理员，账号为 `admin`。若预览已运行，先按 Ctrl+C 停止；已有管理员的密码不会被启动参数覆盖：

```powershell
$env:ADMIN_PASSWORD = Read-Host '管理员初始密码' -MaskInput
try { npm run preview } finally { Remove-Item Env:ADMIN_PASSWORD }
```

1. 打开 `#/register`，用 6 至 16 位虚构数字学号注册；编辑资料并刷新，确认资料保留。
2. 另开隐私窗口在 `#/login` 用 admin 登录，从个人主页进入账号管理。可封禁、解封、重置资料和生成验证码。封禁会撤销会话，解封后需重新登录。
3. 核实学生身份后将验证码交给本人。学生在 `#/forgot` 输入学号、验证码和新密码；验证码 10 分钟有效，重设成功后旧会话全部失效。

## 表结构

所有结构以 [schema.sql](schema.sql) 为准。`users.id` 是 `TEXT`，真实注册用户为 UUID；C 的动态相关表通过 `TEXT` 外键关联它。新动态主键为 UUID，演示种子使用 `post-001` 之类可读 ID；两者可以共存。

### B 负责：账号与会话

| 表 | 字段与用途 |
| --- | --- |
| `users` | `id` 主键；`studentId` 唯一；`passwordHash` 保存随机盐和 scrypt 摘要；`role` 为 student/admin；`banned` 封禁标记；`nickname`、`bio`、`interests`（JSON 数组）、`avatarUrl` 为资料字段。演示账号允许使用仓库内置的静态测试头像 |
| `sessions` | `tokenHash` 主键，`userId` 外键，`expires` 过期毫秒时间戳。普通会话最长 1 天，记住我 14 天 |
| `reset_codes` | `userId` 主键和外键，`codeHash` 一次性验证码摘要，`expires` 过期时间戳 |

### C 负责：动态、互动与上传

| 表 | 关键字段与约束 |
| --- | --- |
| `posts` | `id TEXT PRIMARY KEY`；`authorId` 外键→users(id) ON DELETE CASCADE；`content TEXT`；`visibility` 只允许 public/private；`createdAt` ISO 8601 UTC 文本。索引 `(createdAt DESC,id DESC)` 与 `(authorId,createdAt DESC,id DESC)` |
| `post_images` | `id INTEGER` 自增；`postId` 外键→posts(id) 级联删除；`url` 保存相对/绝对图片地址；`position` 从 0 开始的顺序，`UNIQUE(postId,position)` |
| `comments` | `id TEXT` 主键 UUID；`postId` 外键→posts(id) 级联删除；`authorId` 外键→users(id)；`content`；`createdAt`；索引 `(postId,createdAt,id)`，个人主页评论查询使用 `(authorId,createdAt DESC,id DESC)` |
| `likes` | 复合主键 `(postId,userId)`，两列分别外键→posts/users 并级联删除，`createdAt` 记录点赞时间。复合主键保证一人一帖最多一条赞；索引 `(userId,createdAt DESC,postId DESC)` 支持按点赞时间读取“我的点赞” |
| `uploads` | `id` 主键 UUID；`userId` 外键→users(id)；`url` 唯一；`mime`；`size`；`createdAt`。用于记录上传归属、供 `/uploads/<uuid>.<ext>` 做读取授权并阻止引用他人的上传；服务端根据是否存在公开动态引用决定图片是否公开 |

说明：

- 删除动态时，`post_images`、`comments`、`likes` 通过外键 `ON DELETE CASCADE` 自动清理；`uploads` 记录和磁盘文件保留，因为允许同一已上传地址被再次引用。
- 发布时图片数组顺序写入 `post_images.position`，读取时按 `ORDER BY position` 还原。
- 列表默认按 `createdAt DESC, id DESC` 稳定排序；详情评论按 `createdAt ASC, id ASC`。
- `uploads/` 是运行时数据，不提交 Git；需要迁移备份时与数据库一起复制。

## 数据库更新日志

| 日期 | 修改人 | 变更内容 | 脚本路径 | 同伴需要执行的操作与验证方法 |
| --- | --- | --- | --- | --- |
| 2026-12-24 | B | 首次引入 users、sessions、reset_codes，启动自动执行 schema.sql | `schema.sql` | 重启服务自动建表；按上文验证账号流程 |
| 2026-12-26 | C | 新增 posts、post_images、comments、likes、uploads 及索引和外键，支持真实持久化动态与上传 | `schema.sql`（新增表均为 IF NOT EXISTS） | 停止服务并备份数据库/上传目录，拉取代码后重启 `npm run preview` 自动补建新表；运行 `npm test`，再按动态验收流程验证发帖、点赞、评论、删除和刷新持久化 |
| 2026-12-26 | C | 为个人主页“评论 / 点赞”分栏新增 `comments_author_created` 与 `likes_user_created` 索引 | `schema.sql`（`CREATE INDEX IF NOT EXISTS`） | 重新启动服务自动补建索引，无需转换数据；旧索引保留不影响使用 |

## 测试说明

`npm test` 使用内存 SQLite 或系统临时目录，不会改动 `database/campus.db`。动态 API 测试覆盖发布校验、公开/私密权限、游标分页、上传类型和大小、点赞与评论幂等、作者删除、外键级联、封禁以及两个服务连接同一文件库时共享数据。详细接口说明见 [动态后端技术文档](../docs/posts-backend.md)。
