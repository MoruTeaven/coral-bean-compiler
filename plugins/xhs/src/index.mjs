/**
 * 小红书小工具端插件。
 *
 * 形态（官方核实）：离线 H5 容器，ZIP 上传；页面不能主动联网，禁用内联脚本 / eval / WASM；
 * 构建目标 ES2017 / Chrome 61；ZIP ≤ 10MiB、解压 ≤ 30MiB、≤ 2000 条目。只有落地页，没有卡面。
 */
export default {
  id: 'xhs',
  label: '小红书小工具',
  runner: 'vite',
  surfaces: [{ id: 'landing', label: '落地页（离线 H5）', default: true }],
  gates: ['xhs-allowed-files', 'xhs-bundle', 'xhs-no-inline-script', 'xhs-es2017'],
};
