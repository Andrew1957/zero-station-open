# 部署公网小队服务

部署一份静态游戏、一个 Worker 和一个 D1 数据库即可。所有客户端使用同一站点的 `/api/squad`，无需配置外部游戏服务器。客户端可用 HTTPS 或 WebSocket 交换房间消息，双方均允许时尝试 WebRTC 直连。队长设备运行战斗逻辑，队长关闭游戏会结束房间。

以下指令在项目根目录执行。开发环境采用 Node.js 24，Wrangler 4.92.0。如需了解运行时配置，参阅 [Workers 静态资源与绑定](https://developers.cloudflare.com/workers/static-assets/binding/) 和 [D1 命令](https://developers.cloudflare.com/d1/wrangler-commands/)。

## 本地验证

首次执行以下命令。已有本地配置时保留自己的文件，SQL 只需在空库中初始化一次。

```sh
npm ci
npm run build:cloud
cp cloud/wrangler.example.jsonc cloud/wrangler.jsonc
npx wrangler@4.92.0 d1 execute DB --local --config cloud/wrangler.jsonc --file cloud/drizzle/0000_dear_martin_li.sql
npx wrangler@4.92.0 dev --local --config cloud/wrangler.jsonc --ip 127.0.0.1 --port 8791
```

用两个浏览器页面打开本地首页，分别创建和加入房间。在另一个终端可以用实际服务运行以下回归。各脚本自行创建临时房间并在结束时关闭。

```sh
export STATION_TEST_SITE=http://127.0.0.1:8791
node tests/cloud-api.cjs
node tests/edge-socket.cjs
STATION_USE_SOCKET=1 node tests/cloud-party.cjs
node tests/cloud-play.cjs
```

## 发布到自己的账号

1. 检查账号的 Workers、D1 与流量配额，确认适用的计费方案。执行 `npx wrangler@4.92.0 login` 登录自己的 Cloudflare 账号。
2. 为这款游戏新建独立的空库。执行 `npx wrangler@4.92.0 d1 create zero-station-rooms`。把返回的数据库 ID 填入本地 `cloud/wrangler.jsonc`，替换全零占位符，按需修改 Worker 名称。绑定名保持为 `DB` 和 `ASSETS`。
3. 核对目标账号和新库，执行一次下面的初始化。已有数据的部署请按迁移方案升级，避免重复执行建表脚本。

```sh
npx wrangler@4.92.0 d1 execute DB --remote --config cloud/wrangler.jsonc --file cloud/drizzle/0000_dear_martin_li.sql
npm run build:cloud
npx wrangler@4.92.0 deploy --config cloud/wrangler.jsonc
```

4. 打开部署返回的 HTTPS 地址。访问同一站点的 `/api/squad` 应返回 `online` 为 true 且 `capacity` 为 4。随后用两个浏览器或手机实测组队。首页可通过 Safari 添加到主屏幕。
5. 以后更新游戏，重新执行构建和部署即可。若希望本地下载版也带「进入公网大厅」按钮，构建前设置 `STATION_PUBLIC_URL` 为你自己的 HTTPS 根地址，之后用同一设置执行测试和打包。只接受无账号信息、路径、查询参数和片段的 HTTPS 站点根地址。

## 文件与数据边界

- 静态发布目录为 `.qa/online`，只放游戏首页、图标、清单、Service Worker 和 robots.txt。不要把源码仓库根目录作为静态站点。
- `cloud/worker.mjs` 提供标准 Worker 入口，已有后端也可将同源路由交给 `roomsAPI(request, env.DB)`。部署必须支持 WebSocket 升级或同源 HTTPS POST。
- 客户端在应用内默认只用转发。服务器保存临时房间、席位、信令和待收发的游戏消息。过期后清理。部署时避免记录请求体、邀请或访问凭据。房间码和客户端席位凭据都不应发布。
- 不提交实际部署配置、账号密钥、签名资料和本地数据库。公开源码中的 JSONC 文件是空白示例。数据库结构以 `drizzle` 目录中的 SQL 为准，`schema.ts` 仅供使用 Drizzle 的开发者参考。
