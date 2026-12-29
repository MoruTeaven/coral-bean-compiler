# 更新记录

## 0.1.0-dev.1 — 2026-12-28

### 新增
- 多端构建编排器骨架：配置加载与校验、target 规划、vite / static 运行器、开发态
- 产物门禁（core 泄漏、环境变量泄漏、UTF-8 BOM）与构建元数据
- 命令行：build / verify / clean / dev / doctor / graph
- 支持直接读取 TypeScript 构建配置（Node 22 原生类型剥离，零外部依赖）

- 端插件体系：每个端一个插件包（`endPlugins`），声明产物列表、门禁与默认 runner；新增端不改内核
- 产物列表（`surfaces`）：抖音 = 卡面 + 落地页，哔哩哔哩 / 小红书 / Web = 只有落地页
- 平台门禁：哔哩哔哩入口体积与文件数、小红书包体与内联脚本、抖音卡面滚动与组件限制
- 四个端插件包：抖音、哔哩哔哩、小红书、Web

### 调整
- 更名为「珊瑚豆编译器（Coral Bean Compiler）」


