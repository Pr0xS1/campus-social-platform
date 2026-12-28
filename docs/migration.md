# Litchi 后端迁移方案与验收

## 范围与顺序

1. 以 `223495f` 的[接口约定](../interface.md)和浏览器调用为基准，保留端口 3000、Hash 路由、同源 Cookie、HTTP 方法、数据包结构和图片 URL。
2. 建立单个 JDK 17 Spring Boot 工程。Maven Wrapper 3.3.4 固定 Maven 3.9.11 并校验压缩包。[pom.xml](../pom.xml) 固定 Spring Boot 3.5.13、Spring MVC 6.2.17、MyBatis Starter 3.0.5、MySQL Connector/J 8.4.0、Flyway 11.7.2 和 JUnit Jupiter 5.12.2。
3. 将 [public](../public/) 的 HTML、脚本、样式、图标和 [mock](../mock/) 的示例脚本、媒体按白名单复制到 JAR 的 static 目录。Spring MVC 仅公开该目录，上传文件另经控制器鉴权。前端无构建步骤。
4. 使用 [Flyway](../src/main/resources/db/migration/) 创建表、索引和外键，逐模块迁移 SQLite 专用 SQL 与触发器，改用 MyBatis 和 Spring 事务。新增[旧库导入与回退说明](../database/README.md)。
5. 在 H2 与隔离的 MySQL 8.0 上执行 JUnit 回归，核对浏览器交互与 JAR 内容后提交 PR。原 Node 服务、npm 启动配置及直接依赖旧服务的测试退出主工程。独立前端测试保留。

## 代码导航

各模块在 [src/main/java/campus](../src/main/java/campus/)。Controller 绑定请求与响应，Service 负责权限和事务，Mapper 执行 SQL，DTO 区分输入、数据库行与返回字段。

| 模块 | 负责的功能 |
| --- | --- |
| common | 响应、异常、同源检查、请求长度、分页游标 |
| account | 注册、登录、密码重置、管理员、Cookie 会话 |
| social | 公开资料、找人、关注及粉丝列表 |
| post | 动态、评论回复、点赞收藏、关注流和主页分栏 |
| upload | 图片签名、存储、权限、缩略图和下载 |
| chat | 私信请求、互关直聊、转发与未读计数 |
| notice | 互动通知、撤回、已读和快照 |
| Bootstrap | 可选管理员与演示种子 |

## 验收清单

- [自动化用例](../src/test/java/campus/PlatformTest.java)覆盖账号撤销、公开字段、关注幂等、分页、私密动态、上传归属、回复占位、通知快照、并发首发与转发失效。数据库导入另用[合成旧库](../src/test/java/campus/migration/ImportSqliteTest.java)。
- 在浏览器打开首页、关注、详情、个人主页、发布、私信与通知。分别以游客和两个学生检查公开/私密权限、互关、评论和聊天，使用 390px 与桌面视口切换主题及语言。
- 检查 `/mock/media/aju.svg`、`/main.js` 可访问，`/pom.xml`、`/application.properties`、`/db/migration/V1__campus.sql`、源码、测试文件、未授权图片返回 404。
- 执行 `java -jar target/litchi-1.0.0.jar`，在没有独立前端服务器的情况下复核页面与接口。停止并重启同一数据库，核对 Flyway 无重复初始化。
