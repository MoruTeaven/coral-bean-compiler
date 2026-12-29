# @moruteaven/coral-bean-plugin-bilibili

哔哩哔哩 Toy 端插件。只有落地页：纯静态 H5，部署在 `https://www.bilibili.com/toy/<slug>/` 子目录。

```ts
import bilibili from '@moruteaven/coral-bean-plugin-bilibili';

export default defineBuildConfig({
  endPlugins: [bilibili],
  targets: {
    bilibili: { dir: 'clients/bilibili', base: './' },
  },
});
```

自动启用的门禁：`toy-entry-html`（入口 ≤ 1MB）、`toy-file-count`、`toy-allowed-files`、`toy-relative-base`。

发布：官方 CLI `toy create <dist>` → 预览 → 确认 → `toy create <dist> --yes` 提交审核（见官方 Skill）。
