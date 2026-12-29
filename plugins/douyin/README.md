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
- 卡面启用门禁：`opencard-no-scroll`、`opencard-components`

官方工具链：`interest-card-cli`（npm `@open-dy/interest-card-cli`），构建与发布以它为准。
