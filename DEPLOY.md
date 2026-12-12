# 夜栖 Java 版部署和数据迁移

## 从 v16 升级

1. 先在旧版备份 SQLite、外部片单和环境配置。管理员新增的片库及榜单存在 SQLite，预置作品在 `lib/catalog.json`。收藏仍属于浏览器原域名，换域名或端口不会自动迁移。
2. 用数据库副本试跑。保持原 SQLite 文件路径或设置 DATABASE_PATH。若原片单非空，将它放在受保护的外部目录，通过 CATALOG_PATH 指向该文件。它是公开片单，任何能浏览站点的用户均能读取，切勿放入私有备注。
3. 保留原 Compose 项目名、原数据卷和域名。切换前停止旧后端写入。不要同时运行两个版本操作同一个数据库。Java 在启动时复用 schema_migrations 和 v16 两份 SQL 文件，不会重新导入预置片单。
4. 核查登录、私有收录、推荐和周月榜。需要回退到 SQLite 版 Node 时停止 Java，使用 `docker compose -f compose.node.yaml up -d --build`。旧版镜像读取构建时的 lib/catalog.json，不识别 CATALOG_PATH，须另外保留原镜像或原片单。MySQL 切换后的新写入不会同步回 SQLite。

## 通过 Docker Compose 部署

在 Linux 服务器安装 Docker Engine 与 Compose 插件，将域名指向服务器，开放 80 和 443 端口。根目录执行：

```bash
(umask 077 && cp -n .env.example .env)
openssl rand -hex 32
```

编辑 .env，设置 SITE_DOMAIN 为纯域名，ADMIN_PASSWORD 为随机生成的 32–128 字符密码。默认 SITE_ACCESS=private。若要允许免登录浏览，改为 public。不要提交 .env 或数据库。默认配置只向外开放 Caddy，由它设置转发地址，Java 端口不直接发布。

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=80 app
```

打开 `https://你的域名/admin` 登录。镜像使用 UID 1000，与原 Node 容器的数据目录权限一致。SQLite 默认位于 night_roost_data 卷中的 `/app/state/data/night-roost.sqlite`。外置片单可通过只读挂载或复制到卷内并设置 CATALOG_PATH，修改后重启。

## 本地配置

JAR 直接运行时默认监听 127.0.0.1:3000。自定义 HOST、PORT 时，请设置 PUBLIC_ORIGIN 为浏览器实际访问的完整来源，包含协议和非默认端口。仅本机支持明文 HTTP。TRUST_PROXY 仅在受信反代覆盖转发头且应用端口未直接暴露时设为 1。

千问为可选项。在环境中设置 DASHSCOPE_API_KEY，按需设置 DASHSCOPE_BASE_URL 和 DASHSCOPE_MODEL。默认沿用旧版北京兼容接口及 qwen3.8-flash。启用后用户输入的推荐需求会发送给所配置的千问服务。未配置时只使用本地标签。

## SQLite 在线备份

在使用 SQLite 的容器内执行以下命令。备份文件必须使用新名称。裸机可用 `java -jar target/night-roost.jar backup 新文件.sqlite`，确保 DATABASE_PATH 指向实际数据库。Windows 启动脚本的本地库为 data/java-local.sqlite。

```bash
name="night-$(date -u +%Y%m%d-%H%M%S).sqlite"
docker compose exec -T app java -jar /app/night-roost.jar backup "/tmp/$name"
docker compose cp "app:/tmp/$name" "./$name"
chmod 600 "./$name"
```

备份用 VACUUM INTO 创建一致性快照，只包含 SQLite。单独备份外部 JSON。恢复时先停止写入，保留当前数据库和对应的 -wal、-shm 文件。将备份放到新的独立路径，再修改 DATABASE_PATH，确认可读写后重新启动。

## 切换到 MySQL 8.4

准备空数据库，字符集 utf8mb4，使用专用数据库账号。首次建表需要建表权限。配置 MYSQL_URL（如 `jdbc:mysql://db.example.com:3306/night_roost?sslMode=VERIFY_IDENTITY`）、MYSQL_USER 和 MYSQL_PASSWORD。生产环境应配置受信任的服务器证书。留空 MYSQL_URL 即使用 SQLite。

迁移前暂停写入，备份 SQLite。用 DATABASE_PATH 指向该备份，设置上述 MySQL 变量后运行一次命令。无需管理员密码，命令不会启动网站。

```bash
java -jar target/night-roost.jar import-mysql
```

若使用 Compose，在 .env 指定 MySQL 配置后，可执行 `docker compose run --rm --no-deps app import-mysql` 读取卷内旧库。迁移工具只读打开源文件，创建缺失的目标表，在事务中复制收录和打开记录。目标表已有记录时拒绝合并，失败时回滚数据写入，建表操作可能保留空表。核对命令输出的两项计数后用相同 MySQL 配置启动应用。MySQL 需单独备份，SQLite 备份命令不能用于 MySQL。
