/**
 * 平台门禁：把各端官方文档里写死的包体 / 路径 / 体积规则做成可复用的 check。
 *
 * 端插件通过 `gates` / `gatesFor(surface)` 引用这些 id，例如：
 *   defineEndPlugin({ id: 'bilibili', gates: ['toy-entry-html'] })
 *
 * 所有规则都来自官方文档（见 docs/平台能力与限制调研.md）：
 * - 哔哩哔哩 Toy：入口 index.html 解压后 ≤ 1MB；文件数建议 ≤ 2000（> 10000 拒绝）；仅白名单后缀；
 *   部署在 /toy/<slug>/ 子目录，必须用相对路径（base: './'）。
 * - 小红书小工具：ZIP ≤ 10MiB、解压 ≤ 30MiB、≤ 2000 条目；仅白名单后缀；禁止内联脚本 / eval / WASM。
 * - 抖音兴趣卡：卡面是固定 widget，不得出现纵向滚动容器与 move 手势；落地页不受此限。
 */
import fs from 'node:fs/promises';
import { existsSync as fsSync } from 'node:fs';
import path from 'node:path';
import { isTextFile, walkFiles } from '../utils/fs.mjs';

const MIB = 1024 * 1024;

/** 文本文件内容（读不到就当空串，交给调用方判断） */
async function readText(file) {
  try {
    return await fs.readFile(file, 'utf-8');
  } catch {
    return '';
  }
}

function relativeTo(dir, file) {
  return path.relative(dir, file).split(path.sep).join('/');
}

function findEntryHtml(files, dir) {
  // 入口：产物根 index.html，或唯一一级子目录下的 index.html
  const rootEntry = path.resolve(dir, 'index.html');
  const atRoot = files.find((f) => path.resolve(f) === rootEntry);
  if (atRoot) return atRoot;

  const nested = files.filter((f) => /(^|[\\/])index\.html$/i.test(f));
  const topLevel = new Set(nested.map((f) => relativeTo(dir, f).split('/')[0]));
  if (topLevel.size === 1) return nested[0];
  return null;
}

// ---------------------------------------------------------------------------
// 哔哩哔哩 Toy
// ---------------------------------------------------------------------------

/** 入口 HTML 解压后 ≤ 1MB（官方硬上限，超限 307000） */
export const toyEntryHtmlGate = {
  id: 'toy-entry-html',
  async check(unit) {
    const dir = unit.outDirAbs;
    const files = await walkFiles(dir);
    const entry = findEntryHtml(files, dir);
    if (!entry) throw new Error('产物里找不到入口 index.html（包根或唯一一级子目录下）');
    const size = (await fs.stat(entry)).size;
    if (size > MIB) {
      throw new Error(
        `入口 ${relativeTo(dir, entry)} 解压后 ${(size / MIB).toFixed(2)}MB，超过 Toy 的 1MB 上限（307000）`,
      );
    }
    return `入口 HTML ${(size / 1024).toFixed(1)}KB ≤ 1MB`;
  },
};

/** 文件数：建议 ≤ 2000，> 10000 拒绝准入 */
export const toyFileCountGate = {
  id: 'toy-file-count',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs);
    if (files.length > 10000) {
      throw new Error(`产物 ${files.length} 个文件，超过 Toy 的 10000 个上限（平台拒绝准入）`);
    }
    if (files.length > 2000) {
      return `产物 ${files.length} 个文件：超过建议值 2000（可能拖慢上传与首屏）`;
    }
    return `${files.length} 个文件 ≤ 2000`;
  },
};

const TOY_ALLOWED_EXT = new Set([
  '.html', '.htm', '.css', '.js', '.json', '.wasm', '.webmanifest', '.map',
  '.txt', '.data', '.md', '.csv', '.tsv', '.xml', '.lrc', '.ini', '.pdf',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico',
  '.woff2', '.woff', '.ttf', '.eot', '.otf',
  '.mp3', '.wav', '.ogg', '.m4a', '.mp4', '.webm', '.mov',
  '.atlas', '.ani', '.part', '.nani', '.unityweb', '.pck', '.sog', '.bin', '.dat', '.glb',
  '.hdr', '.cconb', '.skel', '.dbbin', '.resj', '.resjson', '.csf', '.mix', '.hva', '.vxl',
]);

/** 仅白名单后缀：不在列表里的文件会被平台过滤（导致 404 / 白屏） */
export const toyAllowedFilesGate = {
  id: 'toy-allowed-files',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs);
    const bad = files
      .map((f) => path.extname(f).toLowerCase())
      .filter((ext) => ext && !TOY_ALLOWED_EXT.has(ext));
    if (bad.length > 0) {
      const sample = [...new Set(bad)].slice(0, 8).join(', ');
      throw new Error(`产物含 Toy 不支持的扩展名：${sample}（上传时会被过滤）`);
    }
    return `${files.length} 个文件均在 Toy 白名单内`;
  },
};

/** 不得使用站点根绝对路径（base 必须是 './' 或相对） */
export const toyRelativeBaseGate = {
  id: 'toy-relative-base',
  async check(unit) {
    const base = unit.base ?? unit.target?.base ?? './';
    if (base === '/' || /^https?:\/\//.test(base)) {
      throw new Error(`base="${base}"：Toy 部署在 /toy/<slug>/ 子目录，必须使用相对路径（./）`);
    }
    const files = await walkFiles(unit.outDirAbs, isTextFile);
    const hits = [];
    for (const file of files) {
      if (!/\.(html|htm|js|mjs|css)$/i.test(file)) continue;
      const text = await readText(file);
      const match = text.match(/(?:src|href)\s*=\s*["']\/(?!\/)/);
      if (match) hits.push(`${relativeTo(unit.outDirAbs, file)} 含根绝对路径引用`);
    }
    if (hits.length > 0) throw new Error(hits.slice(0, 5).join('；'));
    return `base=${base}，无根绝对路径引用`;
  },
};

// ---------------------------------------------------------------------------
// 小红书小工具
// ---------------------------------------------------------------------------

const XHS_ALLOWED_EXT = new Set([
  '.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg',
  '.woff', '.woff2', '.json',
]);

/** 仅白名单后缀（.html 唯一入口、.js 必须外置、无 .map / 源码 / 依赖目录） */
export const xhsAllowedFilesGate = {
  id: 'xhs-allowed-files',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs);
    const bad = files
      .map((f) => path.extname(f).toLowerCase())
      .filter((ext) => !ext || !XHS_ALLOWED_EXT.has(ext));
    if (bad.length > 0) {
      const sample = [...new Set(bad)].slice(0, 8).join(', ');
      throw new Error(`产物含小红书容器不允许的文件类型：${sample}`);
    }
    return `${files.length} 个文件均在小红书白名单内`;
  },
};

/** 包体：解压总量 ≤ 30MiB、文件数 ≤ 2000（ZIP 压缩后 ≤ 10MiB 由打包阶段保证） */
export const xhsBundleGate = {
  id: 'xhs-bundle',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs);
    let bytes = 0;
    for (const file of files) bytes += (await fs.stat(file)).size;
    if (bytes > 30 * MIB) {
      throw new Error(`产物解压后 ${(bytes / MIB).toFixed(1)}MB，超过小红书 30MiB 上限`);
    }
    if (files.length > 2000) {
      throw new Error(`产物 ${files.length} 个文件，超过小红书 2000 条目上限`);
    }
    return `${files.length} 个文件 / ${(bytes / MIB).toFixed(1)}MB（≤ 2000 条 / 30MiB）`;
  },
};

/** 禁止内联脚本、行内事件、eval / new Function、WASM */
export const xhsNoInlineScriptGate = {
  id: 'xhs-no-inline-script',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs, isTextFile);
    const hits = [];
    for (const file of files) {
      if (!/\.(html|htm)$/i.test(file)) continue;
      const text = await readText(file);
      if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 含内联 <script>`);
      if (/\son[a-z]+\s*=\s*["']/i.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 含行内事件`);
    }
    for (const file of files) {
      if (!/\.js$/i.test(file)) continue;
      const text = await readText(file);
      if (/\beval\s*\(/.test(text) || /\bnew\s+Function\s*\(/.test(text)) {
        hits.push(`${relativeTo(unit.outDirAbs, file)} 含 eval / new Function`);
      }
      if (/\bWebAssembly\b/.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 含 WebAssembly`);
    }
    if (hits.length > 0) throw new Error(hits.slice(0, 6).join('；'));
    return '无内联脚本 / 行内事件 / eval / WASM';
  },
};

/** 构建目标：ES2017（Chrome 61 基线） */
export const xhsEs2017Gate = {
  id: 'xhs-es2017',
  async check(unit) {
    const target = unit.target?.build?.target ?? unit.target?.viteTarget;
    if (target !== 'es2017') {
      throw new Error(`小红书需要 ES2017 构建目标（Chrome 61 基线），当前 target=${target ?? '未设置'}`);
    }
    return 'target=es2017';
  },
};

// ---------------------------------------------------------------------------
// 抖音兴趣卡（卡面）
// ---------------------------------------------------------------------------

/** 卡面是固定 widget：不得出现纵向滚动容器与 move 手势 */
export const opencardNoScrollGate = {
  id: 'opencard-no-scroll',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs, isTextFile);
    const hits = [];
    for (const file of files) {
      const text = await readText(file);
      if (/overflow-y\s*:\s*(auto|scroll)/i.test(text)) {
        hits.push(`${relativeTo(unit.outDirAbs, file)} 含纵向滚动（overflow-y）`);
      }
      if (/scroll-view/i.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 含 scroll-view`);
      if (/\bonTouchMove\b|\bonMouseMove\b|\bonPointerMove\b|\bonDrag\w*\b|\bonPan\w*\b|\bonSwipe\w*\b/.test(text)) {
        hits.push(`${relativeTo(unit.outDirAbs, file)} 含 move 手势处理`);
      }
    }
    if (hits.length > 0) throw new Error(hits.slice(0, 6).join('；'));
    return '卡面无纵向滚动 / move 手势';
  },
};

/** 卡面组件白名单与 SVG 禁用（Lynx 不支持 SVG 资源） */
export const opencardComponentsGate = {
  id: 'opencard-components',
  async check(unit) {
    const files = await walkFiles(unit.outDirAbs, isTextFile);
    const hits = [];
    for (const file of files) {
      const text = await readText(file);
      if (/<svg\b/i.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 含 <svg>`);
      if (/\.svg(\?|["')])/i.test(text)) hits.push(`${relativeTo(unit.outDirAbs, file)} 引用 SVG 资源`);
    }
    if (hits.length > 0) throw new Error(hits.slice(0, 6).join('；'));
    return '无 SVG 资源 / 标签';
  },
};

/**
 * 卡面右下安全区：兴趣卡最右侧、中部以下的区域会被宿主头像 / 点赞等遮住，**不得放任何元素**。
 * 落地页（landing）不受此约束，不启用这个门禁。
 *
 * 静态约定（卡面源码，默认 `${target.dir}/opencard/src`，可用 surface.root 覆盖）：
 * 1. 元素禁止在右下带：带 `data-safe-zone="right-bottom"` 的元素直接判定违规；
 * 2. 绝对定位（CSS 规则块或 JSX 内联 style）落在右下带的判定违规：
 *    - 横向：`right` 有值（%）或 `left` >= 50%，或 `left` 用 px 时按 375 基准换算 >= 50%；
 *    - 纵向：`top` >= 50% 或 `bottom` 有值（即贴底）；
 *    - 两者同时满足 → 该元素落在右下覆盖区。
 * 3. 该区域可以留空（没有元素即通过）；如需占位，用 `data-safe-zone="reserve"` 显式声明为占位。
 */
const RIGHT_BAND_RATIO = 0.5;
const LOWER_HALF_RATIO = 0.5;
const SAFE_ZONE_ATTR = 'data-safe-zone';
const SAFE_ZONE_VALUE = 'right-bottom';
const MOBILE_BASE = { width: 375, height: 667 };

/** 把一个尺寸字符串（px / % / vw / vh）换算为 0..1 的比例；无法解析返回 null */
function toRatio(raw, axis) {
  if (raw == null) return null;
  const m = String(raw).trim().match(/^(-?[\d.]+)\s*(px|%|vw|vh)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = m[2] ?? 'px';
  if (unit === '%') return n / 100;
  if (unit === 'vw') return n / 100;
  if (unit === 'vh') return n / 100;
  return n / (axis === 'x' ? MOBILE_BASE.width : MOBILE_BASE.height);
}

// 属性名边界：必须前面不是 - 或单词字符，避免 border-right / padding-bottom / margin-left 误判
function propPattern(prop) {
  return new RegExp(`(?:^|[^-\\w])${prop}\\s*[:=]\\s*['"]?(-?[\\d.]+)\\s*(px|%|vw|vh)?`, 'i');
}

function hasProp(block, prop) {
  return new RegExp(`(?:^|[^-\\w])${prop}\\s*[:=]`, 'i').test(block);
}

function pick(block, prop) {
  const m = block.match(propPattern(prop));
  if (!m) return null;
  return {
    value: Number(m[1]),
    unit: m[2] ?? 'px',
    ratio: toRatio(`${m[1]}${m[2] ?? ''}`, prop === 'left' || prop === 'right' ? 'x' : 'y'),
  };
}

function placementInSafeZone(body) {
  const position = body.match(/(?:^|[^-\w])position\s*[:=]\s*['"]?(absolute|fixed)/i);
  if (!position) return null;

  const top = pick(body, 'top');
  const bottom = pick(body, 'bottom');
  const right = pick(body, 'right');
  const left = pick(body, 'left');

  // 横向：right 有值（含 calc/var 等无法静态求值的形式）→ 锚在右侧；
  // 或 left 可求值且起点 >= 50% → 进入右半带
  const anchoredRight = hasProp(body, 'right');
  const startsRightHalf = left !== null && left.ratio !== null && left.ratio >= RIGHT_BAND_RATIO;
  if (!anchoredRight && !startsRightHalf) return null;

  // 纵向：top >= 50%，或 bottom 有值（含贴底 / 无法求值）
  const startsLowerHalf = top !== null && top.ratio !== null && Math.abs(top.ratio) >= LOWER_HALF_RATIO;
  const anchoredBottom = hasProp(body, 'bottom');
  if (!startsLowerHalf && !anchoredBottom) return null;

  const horizontal = anchoredRight
    ? `right=${right ? `${right.value}${right.unit}` : '（不可静态求值）'}`
    : `left=${left.value}${left.unit}`;
  const vertical = anchoredBottom
    ? `bottom=${bottom ? `${bottom.value}${bottom.unit}` : '（不可静态求值）'}`
    : `top=${top.value}${top.unit}`;

  return { horizontal, vertical };
}

/** 在一个文本里收集可判定「定位」的块：CSS 规则块 + JSX 内联 style + CSS-in-JS 对象字面量 */
function collectPlacementBlocks(text) {
  const blocks = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    blocks.push({ label: m[1].trim().slice(0, 60), body: m[2] });
  }
  for (const m of text.matchAll(/style\s*=\s*\{\{([^}]*)\}\}/g)) {
    blocks.push({ label: 'inline-style', body: m[1] });
  }
  for (const m of text.matchAll(/\{\s*position\s*:\s*['"]?(?:absolute|fixed)[^{}]*\}/gi)) {
    blocks.push({ label: 'object-style', body: m[0] });
  }
  return blocks;
}

export const opencardSafeZoneGate = {
  id: 'opencard-safe-zone',
  async check(unit) {
    const rootDir = unit.target?.dirAbs ?? unit.outDirAbs;
    const sourceRoot = unit.surface?.root
      ? path.resolve(rootDir, unit.surface.root)
      : path.join(rootDir, 'opencard', 'src');
    const outRoot = unit.outDirAbs;

    const roots = [];
    if (fsSync(sourceRoot)) roots.push(sourceRoot);
    if (outRoot && fsSync(outRoot)) roots.push(outRoot);
    if (roots.length === 0) {
      throw new Error(`卡面源码目录不存在：${relativeTo(rootDir, sourceRoot)}（安全区检查需要卡面源码，或配置 surface.root）`);
    }

    const hits = [];
    const seen = new Set();

    for (const root of roots) {
      const files = await walkFiles(root, (f) => /\.(tsx?|jsx?|css|scss|less|html?)$/i.test(f));
      for (const file of files) {
        const text = await readText(file);
        const rel = relativeTo(rootDir, file);

        // 1) 显式标记（双引号 / 单引号 / JSX 模板字符串写法）
        for (const m of text.matchAll(new RegExp(`${SAFE_ZONE_ATTR}\\s*=\\s*['"\`]([^'"\`]+)['"\`]`, 'gi'))) {
          if (m[1].split(/\s+/).includes(SAFE_ZONE_VALUE)) {
            const hit = `${rel} 含 ${SAFE_ZONE_ATTR}="${SAFE_ZONE_VALUE}" 元素（右下覆盖区不得放元素）`;
            if (!seen.has(hit)) { seen.add(hit); hits.push(hit); }
          }
        }

        // 2) class 命名约定：safe-zone-right-bottom / right-bottom-safe-zone
        for (const m of text.matchAll(/className\s*=\s*["'`]([^"'`]+)["'`]/g)) {
          if (/(?:safe[-_]?zone[^"'`]*right[-_]?bottom|right[-_]?bottom[^"'`]*safe[-_]?zone)/i.test(m[1])) {
            const hit = `${rel} 的 className 命中右下安全区命名约定（${m[1].trim().slice(0, 60)}）`;
            if (!seen.has(hit)) { seen.add(hit); hits.push(hit); }
          }
        }

        // 3) 绝对定位 / 固定定位落在右下带
        for (const block of collectPlacementBlocks(text)) {
          const placement = placementInSafeZone(block.body);
          if (placement) {
            const hit = `${rel} 的 ${block.label} 绝对定位落在右下覆盖区（${placement.horizontal}，${placement.vertical}）`;
            if (!seen.has(hit)) { seen.add(hit); hits.push(hit); }
          }
        }
      }
    }

    if (hits.length > 0) throw new Error(hits.slice(0, 6).join('；'));
    return '卡面右下安全区（最右侧中部以下）无元素';
  },
};

export const PLATFORM_GATES = [
  toyEntryHtmlGate,
  toyFileCountGate,
  toyAllowedFilesGate,
  toyRelativeBaseGate,
  xhsAllowedFilesGate,
  xhsBundleGate,
  xhsNoInlineScriptGate,
  xhsEs2017Gate,
  opencardNoScrollGate,
  opencardComponentsGate,
  opencardSafeZoneGate,
];
