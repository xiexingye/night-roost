# 夜栖 Night Roost

夜栖是一款可自部署的助眠音声视频目录，使用哔哩哔哩和 YouTube 的官方播放器。Java 21 和 Spring Boot 3.5 提供页面、片库、周月榜、元数据查询与推荐接口。浏览器收藏仍保存在本机。原版页面与静态资源继续由同一域名提供。

## 快速开始

准备 JDK 21 和 Maven 3.9。在项目根目录运行 `mvn -B package`。若使用已打包的 JAR，只需 Java 21。

Windows 可双击 `start-java.cmd`，等待提示 Tomcat 已启动后打开 [本机管理页](http://127.0.0.1:3108/admin)。使用控制台显示的一次性启动密码登录。每次重启重新生成密码，片库保存在 `data/java-local.sqlite`。脚本只监听本机，优先加载 `data/catalog.json`，其次读取相邻的 `../night-roost-selfhost-v16/lib/catalog.json`。两者都没有时使用打包片单，仓库默认为空。脚本不读取旧库或旧密钥。

Linux 和 macOS 可在终端运行以下命令，然后打开 [本地管理页](http://127.0.0.1:3000/admin)。

```bash
read -rs -p 'ADMIN_PASSWORD (32-128 characters) ' ADMIN_PASSWORD
export ADMIN_PASSWORD
java -jar target/night-roost.jar
```

正式部署、MySQL 切换、数据备份与回退见 [部署文档](DEPLOY.md)。Java 直接启动时读取系统环境变量，Compose 另支持项目根目录的 `.env`。

## 后端结构

| 模块 | 行为 |
| --- | --- |
| AccessFilter、Pages | 校验来源与签名 Cookie，限制请求频率，区分私有站点和公开站点，提供管理、目录与播放页 |
| LibraryController、Inputs、Library | 校验 JSON、视频来源、标签和可见性。用参数化 SQL 访问片库，访客查询在数据库层排除私有作品和备注 |
| Database、DataTools | SQLite 复用 v16 的 SQL 与迁移记录。支持 MySQL 8.4、在线备份与一次性迁移 |
| Rankings | 按北京时间自然日、作品和匿名访客标识去重。用条件聚合生成近 7 天和 30 天各前 10 名 |
| IntentParser、Recommendations | 千问只提取结构化偏好。后端校验标签，过滤、打分并返回至多 5 条公开内容。超时、无密钥或输出不合法时使用本地规则 |
| Providers、Upstream | 读取公开元数据和封面，只请求允许的服务，限制响应大小和耗时 |

默认 SQLite 适合单实例小片库。推荐仍在内存中评估公开候选项。未引入独立缓存、消息队列或分布式会话。

## HTTP 接口

| 方法与路径 | 用途 |
| --- | --- |
| GET /healthz | 进程健康检查 |
| GET、POST /admin | 登录或退出，表单编码 |
| GET /、/watch、/catalog.js | 目录、播放页、内置片单与分类 |
| GET、POST /api/library | 读取和创建收录。创建成功返回 201，同平台、视频 ID、分集重复返回 409 |
| GET、PATCH、DELETE /api/library/{id} | 查看、更新元数据、删除。PATCH 沿用原表单，提交完整元数据，省略 tags 时保留已有标签 |
| GET、POST /api/rankings | 获取榜单、记录一次打开。请求体示例 `{"key":"entry:<id>"}` |
| POST /api/recommendations | 请求体示例 `{"query":"30 分钟以内的雨声，不要人声"}`，返回 mode 和 picks |
| POST /api/import-preview | 管理员读取标题、作者、时长和标签。提交 platform、videoId、part |
| GET /api/covers/{platform}/{id} | 读取封面，失败时由前端显示占位图 |

写请求必须带与 PUBLIC_ORIGIN 相同的 Origin。API 使用 JSON，输入上限 16 KiB。公开模式允许访客浏览、推荐和记录打开，片库写入与读取私有信息需要管理员权限。

## 验证和维护

运行 `mvn test`。测试使用临时 SQLite 文件、本地随机端口及模拟的外部服务响应，覆盖并发重复写入、隐私、推荐回退、排行榜、迁移与回滚。测试不需要平台账号。

Java 项目位于 `src/`，Maven 从 `app/`、`public/`、`lib/catalog.json` 和 `drizzle/` 读取共用资源。Java 的标签词典在 `src/main/resources/taxonomy.json`。保留了旧版 TypeScript 源码与 npm 构建流程用于回退，运行 Java 版无需 Node.js。
