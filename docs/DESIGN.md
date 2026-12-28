# 珊瑚豆编译器 · 设计说明

> 英文名 Coral Bean Compiler，CLI 命令 `coral-bean`，npm 包 `@moruteaven/coral-bean-compiler`。
> 定位：**面向 Web 的多端构建器**——一个 core、多个 client、一条命令构建。
> 与 Matcha Build 的区别：Matcha Build 面向桌面 / 小程序 / 鸿蒙等多运行时（Taro / Tauri / uTools / ZTools / ArkTS），
> 珊瑚豆编译器只做 Web 系（H5 / WebView / 静态站），因此零外部依赖（只用 Node 内置 API），配置更小、更专注。

## 一、原则

1. **配置唯一真相源**：`build.config.ts`（或 `.mjs`）里声明 app / core / targets / gates，端目录里不放任何构建脚本。
2. **零依赖**：只用 Node 内置模块；Vite 是可选 peer（只有用到 `vite` runner 时才需要项目自己安装）。
3. **TypeScript 配置零编译**：Node 22.18+ 原生剥离类型，`build.config.ts` 可直接被动态 import（只允许可擦除语法：类型注解、`import type`、`as` / `satisfies`）。
4. **core 只有一个出口**：客户端只允许 `import ... from '@moruteaven/zayu-core'`，禁止深层导入。
5. **门禁默认全开**：`no-core-leak` / `env-leak` / `bom`，可在 `gates.enabled` 或 target.gates 里覆盖。

## 二、命令

| 命令 | 作用 |
| --- | --- |
| `coral-bean build [targets...]` | 清理 → runner 构建 → 额外资源 → 门禁 → 写 `dist/build-manifest.json` |
| `coral-bean verify [targets...]` | 只对已有产物跑门禁 |
| `coral-bean dev [targets...]` | 启动 vite dev server（并行多端） |
| `coral-bean clean [targets...]` | 清理产物 |
| `coral-bean doctor` | 环境自检：Node 版本、配置、core 目录、vite、各端目录 |
| `coral-bean graph` | 打印 target → 步骤 |

退出码：`0` 成功；`1` 构建失败；`2` 配置错误；`3` 门禁失败。

## 三、配置示例（杂鱼游戏）

```ts
import { defineBuildConfig } from '@moruteaven/coral-bean-compiler';
import react from '@vitejs/plugin-react';

export default defineBuildConfig({
  app: { name: 'zayu-games', displayName: '杂鱼游戏', versionFrom: 'package.json' },
  core: { root: 'core/src', alias: '@moruteaven/zayu-core' },
  targets: {
    web:      { dir: 'clients/web',      port: 5180, base: '/',  plugins: [react()], env: { VITE_PLATFORM: 'web' },      define: { __PLATFORM__: 'web' } },
    douyin:   { dir: 'clients/douyin',   port: 5181, base: './', env: { VITE_PLATFORM: 'douyin' },   define: { __PLATFORM__: 'douyin' } },
    bilibili: { dir: 'clients/bilibili', port: 5182, base: './', env: { VITE_PLATFORM: 'bilibili' }, define: { __PLATFORM__: 'bilibili' } },
    xhs:      { dir: 'clients/xhs',      port: 5183, base: './', env: { VITE_PLATFORM: 'xhs' },      define: { __PLATFORM__: 'xhs' } },
  },
});
```

## 四、runner 模型

```ts
interface RunnerPlugin {
  id: string;
  preflight?(target, ctx): Promise<void> | void;
  build(target, ctx): Promise<{ outDir: string; runner: string }>;
  dev?(target, ctx): Promise<void>;
}
```

- 内置 `vite`（动态 `import('vite')`，项目自装）与 `static`（原样拷贝客户端目录）。
- 新 runner 通过 `registerRunner(plugin)` 或配置 `plugins: [plugin]` 注册；内置 id 不可被覆盖。
- vite runner 自动注入：`__APP_VERSION__`、`__PLATFORM__`、core alias（`@moruteaven/zayu-core` → `core/src/index.ts`）、`target.env` 写入进程环境（`VITE_` 前缀暴露给 `import.meta.env`）。

## 五、后续路线

- [ ] `selfcheck`（通用自检 SDK + 报告）
- [ ] `release-check`（版本号 / 更新日志 / git 干净度）
- [ ] 构建报告增强（体积预算、分块明细）
- [ ] `--watch` 构建
- [ ] 插件体系完善（manifest 生成、平台清单拷贝）
