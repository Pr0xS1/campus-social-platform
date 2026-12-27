# 数据库与迁移

## 选择数据库

本地单机预览默认使用 H2 2.3.232 文件库，开启 MySQL 模式。工作目录为项目根目录时，文件在 `data/`。不要同时用两个进程打开这个文件。小组共享或部署使用 MySQL 8.0，前端只访问 Spring Boot。

MySQL 8.0.46 已验证。使用支持 CHECK 约束的 MySQL 8.0.16 及以上版本和 InnoDB。DBA 在已有实例上先建立空库，使用 utf8mb4 和二进制排序规则来区分大小写不同的请求 ID。

```sql
CREATE DATABASE litchi CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
```

为专用账户分配该库的读写和 Flyway 建表、索引、外键、修改表所需权限。不要把数据库管理员密码写入配置或提交 Git。在启动服务的 PowerShell 中设置以下变量。若已有机密管理工具，可直接注入同名环境变量。

```powershell
$env:SPRING_PROFILES_ACTIVE = 'mysql'
$env:DB_URL = 'jdbc:mysql://127.0.0.1:3306/litchi?connectionTimeZone=UTC&characterEncoding=UTF-8'
$env:DB_USER = 'litchi'
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host '数据库密码' -AsSecureString)).Password
.\mvnw.cmd spring-boot:run
```

MySQL 模式不会在连接失败后回退到本地库。要恢复本地预览，关闭该终端并在没有上述环境变量的终端启动。切换配置只改变连接目标，H2 与 MySQL 之间不会自动复制数据。计划使用 MySQL 的小组可直接在空 MySQL 库上初始化或导入旧数据。

## 升级与事务

同一套 [Flyway 迁移](../src/main/resources/db/migration/) 管理两种数据库。首次启动执行 V1，后续启动用 `flyway_schema_history` 核对版本及校验和。已应用的脚本保持不变，新增结构用 `V2__说明.sql` 等递增脚本。升级前同时备份数据库和上传目录。MySQL 的 DDL 可能隐式提交，失败后先核查已执行的语句和备份。

- `users`、`sessions`、`reset_codes` 保存账号、会话和一次性验证码。密码使用与旧版兼容的 scrypt 派生值。会话和重置码只保存 SHA-256 摘要。普通登录服务端有效期 1 天，勾选记住登录为 14 天。
- 首次启动前可设置环境变量 `ADMIN_PASSWORD`（8–128 位）来创建学号为 `admin` 的管理员，已有账号不会覆盖。管理员核验身份后签发 10 分钟有效的单次重置码。重置密码或封禁会撤销全部会话。
- `follows` 保存有向关系，关注和粉丝数从关系表统计。私信与关注变更先按固定顺序锁定用户，重复请求受唯一键保护。
- `posts`、`post_images`、`uploads`、`comments`、`likes`、`bookmarks` 保存发布与互动记录。动态写入先锁定目标帖子，评论校验同帖父级、继承楼层，软删只留必要占位。互动与 `notifications` 在同一事务写入或撤销。
- `conversations`、`conversation_members`、`messages` 记录唯一用户对、各自阅读进度和消息。转发只保存原帖引用，删除时外键置空。消息只读到本次确认的序号，通知全部已读只处理指定快照以内的数据。
- 业务事务由 Spring Service 上的 `@Transactional` 管理，隔离级别 READ COMMITTED。MyBatis 使用绑定参数。图片不存入数据库，写库失败回滚时清理本次新增文件。

## 可选的一次性 SQLite 导入

仅适用于迁移前 `223495f` 版本的[完整表结构](../src/test/resources/legacy-schema.sql)。这是手动离线步骤。正常启动不会打开 `database/campus.db`。旧库更早时先在副本上用对应旧版完成结构升级。

1. 停止新旧服务。使用 SQLite 备份功能生成一致的独立数据库副本，并另行备份 `uploads/`。存在未合并 WAL 时不能仅复制主文件。
2. 选择还没有业务数据的目标库。在创建管理员或开启演示数据前导入。导入 MySQL 时先按上文设置 `DB_URL`、`DB_USER`、`DB_PASSWORD`。导入 H2 时把下方目标改为 `h2`。
3. 从仓库根目录运行以下命令。把路径换成实际备份文件。

```powershell
$env:IMPORT_SQLITE = 'D:\backup\campus.db'
$env:IMPORT_TARGET = 'mysql'
.\mvnw.cmd -Pimport-sqlite test-compile exec:java
```

工具以只读方式打开备份。Flyway 先初始化目标表，导入器拒绝覆盖有业务数据的目标，单个事务按依赖顺序复制并核对 12 张表的行数。保留账号 ID、密码摘要、历史互动、消息、已读位置和上传地址。重新统计关注人数，跳过旧会话和重置码，所有人需重新登录。数据复制失败会回滚，表结构仍保留。SQLite 驱动和导入入口只在 Maven 测试类路径中，发布 JAR 不包含它们。

启动前将 `LITCHI_UPLOAD_DIR` 指向原上传目录的副本，启动后核对登录、动态详情、私信及仅本人可见图片。确认前保留旧版、数据库备份和原文件。回退时停止新服务并使用旧版和原备份，新库中后来写入的数据不会自动合并。

## MySQL 测试

创建独立的 `litchi_test` 库并为测试账户授权，排序规则同上。设置 `TEST_DB_URL`、`TEST_DB_USER`、`TEST_DB_PASSWORD` 后执行 `.\mvnw.cmd test`。测试会插入演示和随机账号及业务记录，请勿指向业务库。未设置测试变量时使用内存 H2 和临时上传目录。导入单元测试独立使用合成 SQLite 和内存 H2。
