/**
 * 哔哩哔哩 Toy 端插件。
 *
 * 形态（官方核实）：纯静态 H5 资源包，部署在 https://www.bilibili.com/toy/<slug>/ 子目录；
 * 入口 index.html 解压 ≤ 1MB（硬上限），文件数建议 ≤ 2000（> 10000 拒绝），仅白名单后缀，
 * 必须相对路径（base: './'）。只有落地页，没有卡面。
 */
export default {
  id: 'bilibili',
  label: '哔哩哔哩 Toy',
  runner: 'vite',
  surfaces: [{ id: 'landing', label: '落地页（静态 H5）', default: true }],
  gates: ['toy-entry-html', 'toy-file-count', 'toy-allowed-files', 'toy-relative-base'],
};
