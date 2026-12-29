import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getRunner, registerPlugins } from './runner.mjs';
import { registerEndPlugin, registerEndPluginSpecs } from './plugins.mjs';
import { describeEnd } from './units.mjs';

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.exitCode = 2;
  }
}

const CONFIG_FILES = [
  'build.config.ts',
  'build.config.mts',
  'build.config.mjs',
  'build.config.js',
];

const TARGET_ID = /^[a-z][a-z0-9-]*$/;

/**
 * 恒等函数，只为在 build.config.ts 里获得类型提示。
 * @template {import('./index.d.ts').BuildConfig} T
 * @param {T} config
 * @returns {T}
 */
export function defineBuildConfig(config) {
  return config;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readVersion(rootDir, versionFrom) {
  const file = path.resolve(rootDir, versionFrom);
  if (!fs.existsSync(file)) {
    throw new ConfigError(`app.versionFrom 指向的文件不存在：${versionFrom}`);
  }
  if (path.extname(file) === '.json') {
    let pkg;
    try {
      // 容忍 Windows 编辑器写入的 UTF-8 BOM
      pkg = JSON.parse(fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
    } catch (error) {
      throw new ConfigError(`${versionFrom} 不是合法 JSON：${error.message}`);
    }
    if (!pkg.version) throw new ConfigError(`${versionFrom} 里没有 version 字段`);
    return pkg.version;
  }
  throw new ConfigError(`暂不支持的版本来源：${versionFrom}（目前只支持 JSON）`);
}

/**
 * 校验并规范化配置（纯函数，不读文件，便于测试）。
 * @param {object} raw build.config 导出的原始对象
 * @param {{ rootDir?: string, configPath?: string | null }} [options]
 */
export function normalizeConfig(raw, options = {}) {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const configPath = options.configPath ?? null;

  if (!isPlainObject(raw)) throw new ConfigError('构建配置必须是一个对象');

  const app = raw.app;
  if (!isPlainObject(app) || typeof app.name !== 'string' || app.name.length === 0) {
    throw new ConfigError('app.name 必填（字符串）');
  }
  const versionFrom = typeof app.versionFrom === 'string' ? app.versionFrom : 'package.json';

  if (raw.plugins !== undefined && !Array.isArray(raw.plugins)) {
    throw new ConfigError('plugins 必须是数组');
  }
  registerPlugins(raw.plugins ?? []);

  if (raw.endPlugins !== undefined && !Array.isArray(raw.endPlugins)) {
    throw new ConfigError('endPlugins 必须是数组');
  }
  for (const plugin of raw.endPlugins ?? []) {
    try {
      registerEndPlugin(plugin, { replace: true });
    } catch (error) {
      throw new ConfigError(error.message);
    }
  }

  if (!isPlainObject(raw.targets) || Object.keys(raw.targets).length === 0) {
    throw new ConfigError('targets 至少需要一个端（target）');
  }

  const outDir = typeof raw.outDir === 'string' && raw.outDir ? raw.outDir : 'dist';
  const outDirAbs = path.resolve(rootDir, outDir);

  let core = null;
  if (raw.core !== undefined) {
    if (!isPlainObject(raw.core)) throw new ConfigError('core 必须是对象');
    core = {
      root: typeof raw.core.root === 'string' && raw.core.root ? raw.core.root : 'core/src',
      alias: typeof raw.core.alias === 'string' && raw.core.alias ? raw.core.alias : '@moruteaven/zayu-core',
    };
  } else if (fs.existsSync(path.resolve(rootDir, 'core/src'))) {
    core = { root: 'core/src', alias: '@moruteaven/zayu-core' };
  }
  if (core) core.rootAbs = path.resolve(rootDir, core.root);

  const targets = {};
  const usedOutDirs = new Map();

  for (const [id, target] of Object.entries(raw.targets)) {
    if (!TARGET_ID.test(id)) {
      throw new ConfigError(`target id "${id}" 不合法：必须小写字母开头，只含小写字母、数字与连字符`);
    }
    if (!isPlainObject(target)) throw new ConfigError(`target "${id}" 必须是对象`);
    if (typeof target.dir !== 'string' || target.dir.length === 0) {
      throw new ConfigError(`target "${id}" 缺少 dir（客户端目录）`);
    }

    // 端插件提供的默认值：target 里显式写的优先
    const end = describeEnd(id);
    const endSurfaces = Array.isArray(end?.surfaces) ? end.surfaces : [];
    const defaultSurface = endSurfaces.find((s) => s.default !== false);
    const endRunner = typeof end?.runner === 'string' ? end.runner : undefined;

    const runner = typeof target.runner === 'string' && target.runner
      ? target.runner
      : (endRunner ?? 'vite');
    try {
      getRunner(runner);
    } catch (error) {
      throw new ConfigError(`target "${id}"：${error.message}`);
    }

    const targetOutDir = typeof target.outDir === 'string' && target.outDir
      ? target.outDir
      : path.posix.join(outDir, id);
    const targetOutDirAbs = path.resolve(rootDir, targetOutDir);
    const relative = path.relative(outDirAbs, targetOutDirAbs);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new ConfigError(`target "${id}" 的 outDir（${targetOutDir}）必须位于 ${outDir}/ 之内`);
    }
    if (usedOutDirs.has(targetOutDirAbs)) {
      throw new ConfigError(`target "${id}" 与 "${usedOutDirs.get(targetOutDirAbs)}" 产出到同一目录：${targetOutDir}`);
    }
    // 多产物端的 target 目录是单元目录的父目录，单产物端的 target 目录就是单元目录；
    // 统一在单元级登记（见下方 units 循环），这里不重复登记。

    if (target.env !== undefined && !isPlainObject(target.env)) {
      throw new ConfigError(`target "${id}" 的 env 必须是对象`);
    }
    if (target.define !== undefined && !isPlainObject(target.define)) {
      throw new ConfigError(`target "${id}" 的 define 必须是对象`);
    }
    if (target.port !== undefined && (!Number.isInteger(target.port) || target.port <= 0)) {
      throw new ConfigError(`target "${id}" 的 port 必须是正整数`);
    }
    if (target.assets !== undefined && !Array.isArray(target.assets)) {
      throw new ConfigError(`target "${id}" 的 assets 必须是字符串数组`);
    }
    if (target.gates !== undefined && !Array.isArray(target.gates)) {
      throw new ConfigError(`target "${id}" 的 gates 必须是字符串数组`);
    }
    if (target.build !== undefined && !isPlainObject(target.build)) {
      throw new ConfigError(`target "${id}" 的 build 必须是对象`);
    }

    const dirAbs = path.resolve(rootDir, target.dir);

    // 产物列表：target.surfaces 显式声明；省略时用端插件声明的默认产物
    let surfaces;
    if (target.surfaces !== undefined) {
      if (!Array.isArray(target.surfaces)) {
        throw new ConfigError(`target "${id}" 的 surfaces 必须是数组`);
      }
      surfaces = target.surfaces.map((surfaceId) => {
        if (typeof surfaceId !== 'string') {
          throw new ConfigError(`target "${id}" 的 surfaces 里只能写字符串（产物 id）`);
        }
        const found = endSurfaces.find((s) => s.id === surfaceId);
        if (!found) {
          throw new ConfigError(
            `target "${id}" 的产物 "${surfaceId}" 不在该端支持的列表里（可用：${endSurfaces.map((s) => s.id).join(' / ') || '无'}）`,
          );
        }
        return found;
      });
      if (surfaces.length === 0) {
        throw new ConfigError(`target "${id}" 的 surfaces 不能为空`);
      }
    } else {
      surfaces = endSurfaces.filter((s) => s.default !== false);
      if (surfaces.length === 0) {
        // 没有端插件也没有默认产物：退回通用落地页
        surfaces = [{ id: 'landing', label: '落地页', default: true }];
      }
    }

    // 单元 id：单产物 = 端 id；多产物 = `${端id}/${产物id}`
    // 单产物端的产物目录就是 dist/<端>，不再套一层 landing/
    const units = surfaces.map((surface) => ({
      id: surfaces.length === 1 ? id : `${id}/${surface.id}`,
      surface,
      runner: surface.runner ?? runner,
    }));

    for (const unit of units) {
      const unitOutDir = units.length === 1
        ? targetOutDir
        : path.posix.join(targetOutDir, unit.surface.id);
      const unitOutDirAbs = path.resolve(rootDir, unitOutDir);
      const unitRelative = path.relative(outDirAbs, unitOutDirAbs);
      if (unitRelative.startsWith('..') || path.isAbsolute(unitRelative)) {
        throw new ConfigError(`target "${id}" 的 outDir（${unitOutDir}）必须位于 ${outDir}/ 之内`);
      }
      if (usedOutDirs.has(unitOutDirAbs)) {
        throw new ConfigError(
          `target "${id}" 与 "${usedOutDirs.get(unitOutDirAbs)}" 产出到同一目录：${unitOutDir}`,
        );
      }
      usedOutDirs.set(unitOutDirAbs, unit.id);
      try {
        getRunner(unit.runner);
      } catch (error) {
        throw new ConfigError(`target "${id}"：${error.message}`);
      }
      unit.outDir = unitOutDir;
      unit.outDirAbs = unitOutDirAbs;
      unit.base = unit.surface.base ?? (typeof target.base === 'string' ? target.base : './');
      unit.entry = unit.surface.entry ?? target.entry;
      unit.unavailable = fs.existsSync(dirAbs) ? null : `目录不存在：${target.dir}`;
    }

    targets[id] = {
      id,
      runner,
      surfaces: surfaces.map((s) => s.id),
      units,
      dir: target.dir,
      dirAbs,
      outDir: targetOutDir,
      outDirAbs: targetOutDirAbs,
      base: typeof target.base === 'string' ? target.base : './',
      entry: typeof target.entry === 'string' ? target.entry : undefined,
      plugins: Array.isArray(target.plugins) ? target.plugins : [],
      env: target.env ?? {},
      define: target.define ?? {},
      assets: target.assets ?? [],
      build: isPlainObject(target.build) ? target.build : {},
      gates: Array.isArray(target.gates) ? target.gates : undefined,
      port: target.port,
      optional: target.optional === true,
      unavailable: fs.existsSync(dirAbs) ? null : `目录不存在：${target.dir}`,
      end,
      endPlugin: end,
    };
  }

  const gatesRaw = isPlainObject(raw.gates) ? raw.gates : {};
  if (gatesRaw.enabled !== undefined && !Array.isArray(gatesRaw.enabled)) {
    throw new ConfigError('gates.enabled 必须是字符串数组');
  }

  return {
    rootDir,
    configPath,
    app: {
      name: app.name,
      displayName: typeof app.displayName === 'string' ? app.displayName : app.name,
      versionFrom,
    },
    version: readVersion(rootDir, versionFrom),
    plugins: raw.plugins ?? [],
    endPlugins: raw.endPlugins ?? [],
    core,
    outDir,
    outDirAbs,
    targets,
    gates: {
      enabled: Array.isArray(gatesRaw.enabled) ? gatesRaw.enabled : [],
      options: isPlainObject(gatesRaw.options) ? gatesRaw.options : {},
    },
  };
}

/**
 * 读取并校验项目根目录下的构建配置。
 * 支持 build.config.ts（Node 22 原生类型剥离，只允许可擦除语法）/ .mts / .mjs / .js。
 */
export async function loadConfig(rootDir, options = {}) {
  const root = path.resolve(rootDir);
  const configPath = options.config
    ? path.resolve(root, options.config)
    : CONFIG_FILES.map((file) => path.join(root, file)).find((file) => fs.existsSync(file));

  if (!configPath || !fs.existsSync(configPath)) {
    throw new ConfigError(`找不到构建配置（${CONFIG_FILES.join(' / ')}），请确认在项目根目录运行`);
  }

  let loaded;
  try {
    loaded = await import(`${pathToFileURL(configPath).href}?t=${Date.now()}`);
  } catch (error) {
    throw new ConfigError(`加载 ${path.basename(configPath)} 失败：${error.message}`);
  }

  const raw = loaded?.default ?? loaded;

  // 先注册端插件包（endPlugins 可以是包名），再规范化配置
  if (Array.isArray(raw?.endPlugins)) {
    try {
      await registerEndPluginSpecs(raw.endPlugins);
    } catch (error) {
      throw new ConfigError(`加载端插件失败：${error.message}`);
    }
  }

  return normalizeConfig(raw, { rootDir: root, configPath });
}
