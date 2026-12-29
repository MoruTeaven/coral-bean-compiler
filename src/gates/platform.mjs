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
];
