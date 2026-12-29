/**
 * Web 端插件。基线端：普通浏览器，无平台限制，只有落地页。
 */
export default {
  id: 'web',
  label: 'Web',
  runner: 'vite',
  surfaces: [{ id: 'landing', label: '落地页', default: true }],
  gates: ['no-core-leak', 'env-leak', 'bom'],
};
