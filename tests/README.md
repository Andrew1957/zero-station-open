# 发行验证

在仓库根目录运行 `npm ci`、`npm test`。需要 Node.js 22.13 或更新版本，依赖版本见 `package-lock.json`。仅构建游戏可直接运行 `node build.mjs`。

测试读取构建后的 `dist/zero-station-offline.html`，解开 gzip 和 ZSP4 资源包，使用发行脚本、发行模型与实际解码的图片。测试夹具只向内存中的脚本副本注入内部控制接口。发行文件保留只读的 `window.zeroStation.snapshot()` 供检查。

| 用例 | 重点 |
| --- | --- |
| bootstrap.cjs | 原生和 Pako 解压、原生失败后回退、损坏文件提示、Blob URL 释放、无外部请求 |
| webapp.cjs | 安装与更新、断网启动、登录页拒绝缓存、房间消息隔离 |
| resource-integrity.cjs | 包边界与源码一致性、角色网格和动画、HDR 字节、颜色与辅助图、主题和两段环境音 |
| npc-combat.cjs | 骨骼动画、独立克隆、头部命中、掩体、倒地、增援和清理 |
| rooms.cjs | 回环 HTTP 服务、4 人满房、准备、切图、身份与权限、断线恢复、超时、移出和解散 |
| cloud-api.cjs | D1 房间隔离、消息顺序、角色权限、移除成员、关房 |
| cloud-party.cjs | 并发加入、四人满员、重连、换人、退出和解散 |
| cloud-play.cjs | 两个独立客户端，延迟、乱序与丢包，云端转发两种任务并结算 |
| squad.cjs | 两份独立发行页面通过真实 WebSocket 连接，测试移动、射击、救援、断线换弹、集合、双模式通关、失败、再开与单人隔离 |
| mobile-input.cjs | 合成触屏输入、移动、转向、开火、换弹、闪避、长按接入、切后台暂停与释放输入 |
| integration.cjs | 经典三塔、真实碰撞路线、瞄准、接入、撤离、阵亡与重试 |
| campaign.cjs | 轻松难度三章通关、收集三份档案、购买并装备护甲、离开防区暂停传输、打断截击机和撤离 |
| campaign.cjs --normal | 同一战役按标准难度完整执行 |
| expeditions.cjs | 双地图切换、所有箱子可达、独立弹匣、医疗箱、油桶、满包替换、撤离中断、死亡不入账、存档隔离 |
| boundaries.cjs | 倒计时边界、超时重试、终章结算、回基地、重复结算防护、取消章节切换 |
| progress.cjs | 存档导入验证和取消、装备去重、分区纪录、11 个战役目标恢复点、难度变更 |
| compatibility.cjs | 模拟 WebGL 无法初始化后，用原生 Canvas2D 执行软件渲染，核对四个不同场景均有像素内容，检查两张地图上的导航路线 |

战役测试按实际按键、瞄准、开火和长按互动推进，脚本根据场景和目标坐标自动规划路线。回收、存档、边界和部分战斗用例使用预设位置、时间、伤害或存档，便于精确命中特定条件。

运行器把成绩、环境、体积和交付 HTML 的 SHA-256 写入 [verification.json](../docs/verification.json)。GPU 接口采用模拟，浏览器与手机的实测结果见 [联机验收](../docs/acceptance-v7.md)。这里的计时是测试脚本耗时，不能用作游戏帧率、首屏加载或玩家通关时长。

通过后执行 `python3 scripts/package-release.py`，生成带操作指南和素材声明的玩家 ZIP 与 SHA-256 清单。打包脚本会比较交付文件和回归记录，并解压核对每个文件。

macOS 或装有 Bash 和 unzip 的 Linux 上可运行 `node tests/portable.mjs` 复测 ZIP。它在独立临时目录中解压，直接运行随包附带的启动器，检查发布文件哈希、主屏幕资源、两人同房和离开流程。测试只绑定回环地址，结束时关闭服务并清理临时目录。

## 公网验证

测试默认使用内存数据库，无需外部服务。针对自有 Worker 的联机验证见 [部署指南](../cloud/README.md)。在指定测试站点设置 STATION_USE_SOCKET=1 后，cloud-party.cjs 会强制中断队长的长连接，并校验同一序号的消息通过 HTTP 重发。edge-socket.cjs 单独测试 Worker 的 WebSocket 升级。

## iOS 验收

先运行 `node build.mjs`，用 Xcode 打开 `ios/ZeroStation.xcodeproj`，选择一个 iOS 17 或更新版 iPhone 模拟器并执行 Test。单模拟器用例启动真实 WKWebView，点击创建房间，从屏幕读取二维码，用独立客户端请求 HTML、加入、准备、检查开局数据，然后暂停并解散。

双模拟器用例需要 Python 3、支持 xcresulttool 的 Xcode 和两个已经启动的 iPhone 模拟器。用 `xcrun simctl list devices booted` 查看模拟器，按队长、队员的顺序传入它们的标识。

```sh
python3 tests/ios-pair.py "$HOST_SIMULATOR" "$GUEST_SIMULATOR"
```

脚本只接受模拟器。临时本机 HTTP 服务负责把屏幕上识别的邀请链接交给另一台模拟器。第二台模拟器通过界面输入链接、准备、标记、开火和使用脉冲。另有两个 WebSocket 测试客户端占用剩余席位。断言由独立客户端接收的战场状态、队伍人数、敌人数和解散后的队员界面。只有模拟器支持测试参数 `-LocalRoomTest`，使用回环地址，无法据此验证真机 Wi-Fi 入站。测试附件与日志在 `.qa/paired/`，其中可能包含临时房间码，不要对外分享。
