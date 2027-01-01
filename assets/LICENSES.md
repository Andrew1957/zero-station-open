# 零号哨站 · 资源和第三方许可

## 游戏代码与原创资源

本项目的游戏代码、关卡、界面、角色生成器、角色模型和动作以 [MIT 许可](../LICENSE) 提供。具体范围见 [角色说明](characters/LICENSE.md)。仓库中的第三方组件保留各自的许可和作者声明。

港口建筑、平台、渡船、救援直升机、截击机、武器、海面和特效由游戏代码生成。即时音效使用 Web Audio 合成。主题曲 `audio/tide.mp3` 与环境音 `audio/harbor.mp3`、`audio/squall.mp3` 由 OpenAI Sound 为本游戏生成，经过剪辑、混音和 MP3 编码，随项目按 MIT 条款提供。许可只涵盖贡献者有权授予的权利。

## 摄影纹理与天空

采用 [Poly Haven 提供的 CC0 素材](https://polyhaven.com/license)，保留作者和原作链接。构建时使用优化副本，四组纹理和天空的转换流程见 `scripts/optimize-assets.py`，校验数据见 `docs/asset-optimization.json`。

| Local asset | Original asset | Author / credit | Files used |
| --- | --- | --- | --- |
| `textures/concrete-*` | https://polyhaven.com/a/concrete | Rob Tuytel | 1K diffuse, OpenGL normal, roughness JPG |
| `textures/asphalt_02-*` | https://polyhaven.com/a/asphalt_02 | Rob Tuytel | 1K diffuse, OpenGL normal, roughness JPG |
| `textures/brick_wall_001-*` | https://polyhaven.com/a/brick_wall_001 | Dimitrios Savva / Rob Tuytel | 1K diffuse, OpenGL normal, roughness JPG |
| `textures/rusty_metal_sheet-*` | https://polyhaven.com/a/rusty_metal_sheet | Amal Kumar | 1K diffuse, OpenGL normal, roughness JPG |
| `environment/sky.hdr` | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | Greg Zaal / Jarod Guest | 1K HDR |

## 软件组件

- [Three.js r180](https://github.com/mrdoob/three.js/tree/r180) 和配套的模型、骨骼、HDR 加载组件采用 MIT 许可，声明保留在引擎和发行包中。
- [Pako](https://github.com/nodeca/pako) 的 MIT 和 Zlib 许可见 `src/vendor/PAKO-LICENSE.txt`。
- 房间二维码由 Kazuhiko Arase 的 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 在本地生成，MIT 许可见 `src/vendor/QRCODE-LICENSE.txt`。
- 电脑局域网服务使用 [ws](https://github.com/websockets/ws)，发行包附带 `node_modules/ws/LICENSE`。iOS 服务使用系统自带的 Network.framework。
- 生成图标和纹理、运行图形回归使用 [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)，运行游戏无需安装该工具。
