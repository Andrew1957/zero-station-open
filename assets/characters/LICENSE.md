# 防波堤 · 海岸救援队员

`responder.glb` 是本项目的可再生成角色，采用与项目相同的 MIT 许可。版权声明见根目录的 LICENSE。

`scripts/build-responder.cjs` 定义了人物截面、装备、面罩、纹理图集、23 个骨骼关节，以及待机、行走和奔跑三段动画。运行 `npm ci`、`npm run character` 可以重新生成源模型。随后运行 `python3 scripts/optimize-assets.py` 和 `npm run build`，即可在游戏中使用更新后的角色。

优化版的 `responder.glb` 与 `responder.glb-shuffle` 沿用同一许可。后者使用字节重排以便压缩，启动时还原。资源包里的逻辑键 `characters.soldier` 仅用于兼容既有加载代码。
