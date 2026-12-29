# 珊瑚豆编译器

**Coral Bean Compiler** —— 面向 Web 的多端构建器：一个 core、多个 client、一条命令构建。

```bash
# 在目标项目根目录（例如 杂鱼游戏）
pnpm add -D @moruteaven/coral-bean-compiler

coral-bean build           # 构建全部端，产物在 dist/
coral-bean build web       # 只构建 web
coral-bean verify          # 只跑产物门禁
coral-bean dev web         # 启动开发态
coral-bean doctor          # 环境自检
coral-bean graph           # 打印 target → 步骤
```

- 设计说明：[docs/DESIGN.md](docs/DESIGN.md)
- 端插件规范：[docs/PLUGIN-SPEC.md](docs/PLUGIN-SPEC.md)
- 更新记录：[CHANGELOG.md](CHANGELOG.md)

## 配置

项目根目录放 `build.config.ts`（Node 22.18+ 原生剥离类型，零编译）：

```ts
import { defineBuildConfig } from '@moruteaven/coral-bean-compiler';

export default defineBuildConfig({
  app: { name: 'zayu-games', displayName: '杂鱼游戏' },
  core: { root: 'core/src', alias: '@moruteaven/zayu-core' },
  targets: {
    web:    { dir: 'clients/web',    port: 5180, base: '/',  env: { VITE_PLATFORM: 'web' } },
    douyin: { dir: 'clients/douyin', port: 5181, base: './', env: { VITE_PLATFORM: 'douyin' } },
  },
});
```

## 端插件

每个端是一个插件包（`@moruteaven/coral-bean-plugin-*`），在 `endPlugins` 里注册。
端插件声明该端支持哪些产物（如抖音 = 卡面 + 落地页，哔哩哔哩 / 小红书 = 只有落地页）与平台门禁。

```ts
import douyin from '@moruteaven/coral-bean-plugin-douyin';

export default defineBuildConfig({
  endPlugins: [douyin],
  targets: {
    douyin: { dir: 'clients/douyin', surfaces: ['opencard', 'landing'] },
  },
});
```

新增一个端只需新增一个插件包，不改内核。详见 [端插件规范](docs/PLUGIN-SPEC.md)。

## 开发

```bash
pnpm test    # node:test 单元测试（零依赖）
```
