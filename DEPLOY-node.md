> 这份说明只用于保留的 Node.js 版本。Java 主版本见 [部署文档](DEPLOY.md)，数据卷切换前请先备份并停止旧服务。

# 夜栖 v16 自部署说明

夜栖可在 Linux 云服务器运行。应用使用 Node.js 24 和 SQLite，Caddy 负责 HTTPS。代码包含声音目录、每日轮播和千问推荐接入，首次启动时片库为空。

## 第一次部署

1. 准备装有 Docker Engine 和 Docker Compose 插件的 Linux 云服务器。给域名添加指向服务器公网 IP 的 DNS 记录，放行入站 TCP 80 和 443。检查域名没有指向其他地址的旧 AAAA 记录。[Docker Compose 安装文档](https://docs.docker.com/compose/install/linux/) · [Caddy HTTPS 文档](https://caddyserver.com/docs/automatic-https)
2. 将仓库代码放到服务器。进入包含 `compose.yaml` 的项目目录，运行以下命令创建配置。

   ```bash
   (umask 077 && cp -n .env.example .env)
   openssl rand -hex 32
   nano .env
   ```

   将 `SITE_DOMAIN` 改成你自己的域名，只填域名。把刚生成的随机密码填进 `ADMIN_PASSWORD`，密码需要 32–128 个字符。默认 `SITE_ACCESS=private`，所有访问者需要管理员密码才能浏览。希望别人免登录浏览时，把它设成 `public`。公开模式下，后台操作和私有收录仍要求管理员登录。
3. 启动服务并查看状态。

   ```bash
   docker compose -f compose.node.yaml up -d --build
   docker compose -f compose.node.yaml ps
   ```

4. 在浏览器打开 `https://你的域名`。管理入口是 `https://你的域名/admin`，输入环境配置里的管理员密码即可管理收录。遇到启动或证书问题时，可用 `docker compose -f compose.node.yaml logs --tail=100 app proxy` 查看两项服务的日志。

## 数据与备份

- 首次启动会创建空 SQLite 数据库。管理员可登录后台添加自己的收录。切换域名后，原浏览器收藏也不会自动迁移。
- SQLite 保存在 Compose 的 `night_roost_data` 数据卷，文件位于卷内的 `data/night-roost.sqlite`。常规更新可以用 `docker compose -f compose.node.yaml up -d --build` 启动新版。删除数据卷会移除收录和榜单记录。
- 可以在服务运行时生成 SQLite 一致性备份。以下命令里的时间戳会为每次备份生成不同的文件名。

  ```bash
  backup_name="night-roost-$(date -u +%Y%m%d-%H%M%S).sqlite"
  docker compose -f compose.node.yaml exec -T app node vps/backup.mjs "/tmp/$backup_name"
  docker compose -f compose.node.yaml cp "app:/tmp/$backup_name" "./$backup_name"
  chmod 600 "./$backup_name"
  ```

  备份包含私人备注和私有收录，请妥善保存。需要恢复时，先停止应用，备份当前数据库，再用备份替换数据卷中的 `night-roost.sqlite`。替换时应同时移开旧数据库对应的 `-wal` 和 `-shm` 文件，确保替换后的文件归容器的 `node` 用户读写，最后重新启动应用。

## 在电脑上试跑或修改代码

在 Windows PowerShell 中进入项目目录，依次执行下列命令。密码生成命令会打印一串随机密码。把它填到记事本打开的 `.env` 的 `ADMIN_PASSWORD=` 后面，保存后启动服务。

```powershell
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
node -p "require('node:crypto').randomBytes(32).toString('hex')"
notepad .env
npm ci
npm run build
npm start
```

打开 `http://127.0.0.1:3000/admin`，输入你刚设的密码。修改服务端源码后需要重新执行 `npm run build`。前端资源在 `public/`。网站通过 B 站和 YouTube 官方播放器播放。原站接口暂时不可用时，可以手动补录标题和标签。

## 启用千问推荐

在 `.env` 中填写你自己的阿里云百炼 API Key，变量名是 `DASHSCOPE_API_KEY`。默认使用北京地域和 `qwen3.8-flash`。密钥属于其他地域时，请同时按百炼文档填写 `DASHSCOPE_BASE_URL`。如需更换兼容的千问模型，可填写 `DASHSCOPE_MODEL`。

保存后，本地重启 `npm start`，Docker 部署运行 `docker compose -f compose.node.yaml up -d` 以载入新配置。页面显示「千问推荐」时已使用模型解释偏好。没有配置密钥或模型请求失败时，页面显示「站内标签匹配」。
