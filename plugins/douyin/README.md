# @moruteaven/coral-bean-plugin-douyin

抖音兴趣卡端插件。卡面是 Taro + React + **Lynx** 的固定 widget，落地页是 Taro 页面，两者必须同时存在。

```ts
import douyin from '@moruteaven/coral-bean-plugin-douyin';

export default defineBuildConfig({
  endPlugins: [douyin],
  targets: {
    douyin: {
      dir: 'clients/douyin',
      surfaces: ['opencard', 'landing'],
    },
  },
});
```

- 默认产物：卡面（`opencard`）
- 显式声明 `surfaces: ['opencard', 'landing']` 才会同时编落地页
- 卡面启用门禁：`opencard-no-scroll`、`opencard-components`、`opencard-safe-zone`
- **右下安全区（`opencard-safe-zone`）**：卡面最右侧、中部以下会被宿主头像 / 点赞等遮挡，不得放任何元素；落地页不受此限制。检查范围：卡面源码（默认 `opencard/src`）+ 产物目录——带 `data-safe-zone="right-bottom"` 的元素、`className` 命中 `safe-zone-right-bottom` 命名约定、或绝对定位落在右下带的元素都判违规（详见 `珊瑚豆编译器/docs/PLUGIN-SPEC.md`）

官方工具链：`interest-card-cli`（npm `@open-dy/interest-card-cli`），构建与发布以它为准。
