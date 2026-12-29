# @moruteaven/coral-bean-plugin-xhs

小红书小工具端插件。只有落地页：离线 H5 容器，ZIP 上传，构建目标 ES2017（Chrome 61 基线）。

```ts
import xhs from '@moruteaven/coral-bean-plugin-xhs';

export default defineBuildConfig({
  endPlugins: [xhs],
  targets: {
    xhs: { dir: 'clients/xhs', base: './', build: { target: 'es2017' } },
  },
});
```

自动启用的门禁：`xhs-allowed-files`、`xhs-bundle`（≤ 2000 文件 / ≤ 30MiB）、`xhs-no-inline-script`（禁内联脚本 / eval / WASM）、`xhs-es2017`。

官方工具链：`redminitool upload --file ./tool.zip --type pkg --dry-run --json`。
