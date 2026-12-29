# 端插件规范

> 一个「端」= 一个插件包。新增平台 = 新增一个插件包 + 在 `build.config.ts` 的 `endPlugins` 里注册，**不改内核**。

## 一、两层插件

| 层 | 作用 | 例子 |
|---|---|---|
| **runner 插件**（`plugins`） | 提供构建实现（`build(unit, ctx)`） | 内置 `vite` / `static` / `interest-card-cli`；外部插件可注册自己的 |
| **端插件**（`endPlugins`） | 描述端：id、产物列表、门禁、命令 | `@moruteaven/coral-bean-plugin-douyin` 等 |

端插件只描述，不实现构建；构建由它引用的 runner 完成。这样「端」和「构建器」解耦：换构建器不用改端，加端不用改内核。

## 二、端插件契约

```js
// plugins/<端>/src/index.mjs
export default {
  id: 'douyin',                    // 端 id（小写连字符）
  label: '抖音兴趣卡',
  runner: 'interest-card-cli',     // 端级默认 runner（可省略，默认 vite）
  surfaces: [                      // 该端支持的产物列表
    { id: 'opencard', label: '卡面（Lynx widget）', default: true },
    { id: 'landing', label: '落地页（Taro 页面）', default: false },
  ],
  gatesFor(surface) {              // 按产物决定门禁
    return surface.id === 'opencard'
      ? ['opencard-no-scroll', 'opencard-components', 'opencard-safe-zone']
      : ['no-core-leak', 'env-leak', 'bom'];
  },
};
```

**右下安全区约定**（卡面专用）：

- 卡面最右侧、中部以下（右下象限）会被宿主头像、点赞等覆盖，**不得放任何元素**；该区域留空即可。
- 静态检查（`opencard-safe-zone`）扫**卡面源码**（默认 `${target.dir}/opencard/src`，可用 `surface.root` 覆盖）**与产物目录**：
  - 带 `data-safe-zone="right-bottom"` 的元素直接判违规；
  - `className` 命中 `safe-zone-right-bottom` / `right-bottom-safe-zone` 命名约定的判违规；
  - `position: absolute|fixed` 且落在右下带的判违规（横向锚在右侧或起点 ≥ 50%，纵向 `top` ≥ 50% 或锚在底部）；`right` / `bottom` 写成 `calc(...)` / `var(...)` 无法静态求值时也按其存在判定（保守命中）。
  - `border-right` / `padding-bottom` / `margin-left` 等非定位属性不误报。
- 该门禁只在抖音卡面上启用，落地页不启用。

字段说明：

| 字段 | 说明 |
|---|---|
| `id` | 端 id，必须小写字母开头、只含小写字母 / 数字 / 连字符 |
| `label` | 显示名 |
| `runner` | 端级默认 runner（省略 = `vite`） |
| `surfaces` | 产物列表；`default: false` 的产物需在 target 里显式声明才会编 |
| `gates` / `gatesFor(surface)` | 门禁；`gatesFor` 优先于 `gates` |
| `env` | 端级默认环境变量（target 里显式写的优先） |

## 三、target 里怎么写

```ts
import douyin from '@moruteaven/coral-bean-plugin-douyin';
import bilibili from '@moruteaven/coral-bean-plugin-bilibili';
import xhs from '@moruteaven/coral-bean-plugin-xhs';

export default defineBuildConfig({
  app: { name: 'zayu-games' },
  endPlugins: [douyin, bilibili, xhs],
  targets: {
    web:      { dir: 'clients/web', base: '/' },
    bilibili: { dir: 'clients/bilibili', base: './' },
    xhs:      { dir: 'clients/xhs', base: './', build: { target: 'es2017' } },
    douyin:   { dir: 'clients/douyin', surfaces: ['opencard', 'landing'] },
  },
});
```

- **只写 `surfaces: ['landing']` 的端只编落地页**（bilibili / xhs / web）
- **抖音默认只编卡面**；要两个产物就显式写 `surfaces: ['opencard', 'landing']`
- 产物 id 写错会明确报错并列出该端可用的产物

## 四、构建单元

一个 target 的每个产物 = 一个构建单元（unit），单元 id：

- 单产物端：`web`、`bilibili`、`xhs`
- 多产物端：`douyin/opencard`、`douyin/landing`

产物目录：单产物端 `dist/<端>`；多产物端 `dist/<端>/<产物>`。

`coral-bean build douyin` 会构建该端声明的全部产物；`coral-bean build douyin/opencard` 只构建一个。

## 五、平台门禁（内置）

端插件可以引用这些内置门禁 id（无需自己实现）：

| 门禁 | 规则 |
|---|---|
| `toy-entry-html` | 入口 `index.html` 解压后 ≤ 1MB（官方硬上限） |
| `toy-file-count` | 文件数 ≤ 2000 建议，> 10000 拒绝 |
| `toy-allowed-files` | 仅白名单后缀 |
| `toy-relative-base` | 不得用站点根绝对路径 |
| `xhs-allowed-files` | 仅白名单后缀 |
| `xhs-bundle` | 解压 ≤ 30MiB、≤ 2000 文件 |
| `xhs-no-inline-script` | 禁内联脚本 / 行内事件 / eval / WASM |
| `xhs-es2017` | 构建目标必须是 ES2017（Chrome 61） |
| `opencard-no-scroll` | 卡面不得有纵向滚动 / move 手势 |
| `opencard-components` | 卡面不得用 SVG |
| `opencard-safe-zone` | 卡面最右侧、中部以下不得有元素（被宿主头像 / 点赞遮挡）；落地页不受限 |

## 六、新增一个端

1. 在 `plugins/<端>/` 建包（`package.json` + `src/index.mjs`），按上面契约写端插件
2. 在 `build.config.ts` 的 `endPlugins` 里注册，`targets` 里加该端
3. 如需新的构建方式，写一个 runner 插件并在 `plugins` 里注册
4. 如需新门禁，用 `registerGate` 注册（`@moruteaven/coral-bean-compiler` 导出）
