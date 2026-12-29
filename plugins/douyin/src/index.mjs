/**
 * 抖音兴趣卡端插件。
 *
 * 形态（官方核实）：
 * - 卡面：Taro + React + Lynx 固定 widget（opencard）
 * - 落地页：Taro 页面（默认 WebView renderer）
 * 两者必须同时存在；默认只编卡面（default: false 的落地页需显式声明）。
 *
 * 构建由官方工具链完成（官方 Skill 明确要求不要自己跑项目级 taro build）：
 * 在含 .dycard/project.json 的工程里用 `interest-card-cli push` + `verify`。
 */
export default {
  id: 'douyin',
  label: '抖音兴趣卡',
  runner: 'interest-card-cli',
  surfaces: [
    { id: 'opencard', label: '卡面（Lynx widget）', default: true },
    { id: 'landing', label: '落地页（Taro 页面）', default: false },
  ],
  // 卡面：Lynx 固定 widget 的限制 + 右下安全区（最右侧中部以下被宿主头像 / 点赞遮挡）；
  // 落地页不受这些限制
  gatesFor(surface) {
    if (surface.id === 'opencard') {
      return ['opencard-no-scroll', 'opencard-components', 'opencard-safe-zone'];
    }
    return ['no-core-leak', 'env-leak', 'bom'];
  },
};
