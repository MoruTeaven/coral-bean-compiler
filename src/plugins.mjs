/**
 * 端插件注册表（client plugins）。
 *
 * 一个「端」= 一个插件包，例如 @moruteaven/coral-bean-plugin-douyin。
 * 插件只描述端（id / label / 产物列表 / 门禁 / 命令），不实现构建：
 * 构建由它引用的 runner 完成（内置 vite / static，或插件自带的 runner，如官方 CLI）。
 *
 * 内核只负责：注册表 + 冲突检查 + 加载插件包。
 */
const END_REGISTRY = new Map();

const PLUGIN_ID = /^[a-z][a-z0-9-]*$/;
const SURFACE_ID = /^[a-z][a-z0-9-]*$/;

/**
 * 定义一个端插件（恒等函数，只为类型提示）。
 * @template {import('./index.d.ts').EndPlugin} T
 * @param {T} plugin
 * @returns {T}
 */
export function defineEndPlugin(plugin) {
  return plugin;
}

/**
 * 校验并规范化一个端插件。
 * @param {object} plugin 插件对象（defineEndPlugin 的产物）
 */
export function normalizeEndPlugin(plugin) {
  if (!plugin || typeof plugin !== 'object') {
    throw new Error('端插件必须是对象');
  }
  if (typeof plugin.id !== 'string' || !PLUGIN_ID.test(plugin.id)) {
    throw new Error(`端插件缺少合法的 id（小写字母开头，只含小写字母、数字与连字符）：${String(plugin.id)}`);
  }
  if (plugin.label !== undefined && typeof plugin.label !== 'string') {
    throw new Error(`端插件 ${plugin.id} 的 label 必须是字符串`);
  }
  if (plugin.runner !== undefined && typeof plugin.runner !== 'string') {
    throw new Error(`端插件 ${plugin.id} 的 runner 必须是字符串`);
  }
  if (plugin.surfaces !== undefined && !Array.isArray(plugin.surfaces)) {
    throw new Error(`端插件 ${plugin.id} 的 surfaces 必须是数组`);
  }

  const surfaces = (plugin.surfaces ?? []).map((surface) => {
    if (!surface || typeof surface !== 'object') {
      throw new Error(`端插件 ${plugin.id} 的 surface 必须是对象`);
    }
    if (typeof surface.id !== 'string' || !SURFACE_ID.test(surface.id)) {
      throw new Error(`端插件 ${plugin.id} 的 surface id 不合法：${String(surface.id)}`);
    }
    if (typeof surface.label !== 'string' || surface.label.length === 0) {
      throw new Error(`端插件 ${plugin.id} 的 surface「${surface.id}」缺少 label`);
    }
    return {
      id: surface.id,
      label: surface.label,
      runner: typeof surface.runner === 'string' ? surface.runner : undefined,
      default: surface.default !== false,
    };
  });

  if (surfaces.length > 0) {
    const seen = new Set();
    for (const surface of surfaces) {
      if (seen.has(surface.id)) {
        throw new Error(`端插件 ${plugin.id} 的 surface id 重复：${surface.id}`);
      }
      seen.add(surface.id);
    }
  }

  return {
    id: plugin.id,
    label: typeof plugin.label === 'string' ? plugin.label : plugin.id,
    runner: typeof plugin.runner === 'string' ? plugin.runner : undefined,
    surfaces,
    gates: Array.isArray(plugin.gates) ? plugin.gates : [],
    gatesFor: typeof plugin.gatesFor === 'function' ? plugin.gatesFor : undefined,
    commands: plugin.commands ?? {},
    env: plugin.env ?? {},
    configSchema: plugin.configSchema ?? null,
  };
}

/**
 * 注册一个端插件。同名重复注册视为更新（配置热重载时会出现）。
 * 同一个 id 不允许被两个插件占用（后注册者必须显式覆盖）。
 */
export function registerEndPlugin(plugin, options = {}) {
  const normalized = normalizeEndPlugin(plugin);
  if (END_REGISTRY.has(normalized.id) && options.replace !== true) {
    throw new Error(`端插件 id 冲突：${normalized.id}（已注册：${END_REGISTRY.get(normalized.id).label}）`);
  }
  END_REGISTRY.set(normalized.id, normalized);
  return normalized;
}

export function getEndPlugin(id) {
  return END_REGISTRY.get(id) ?? null;
}

export function hasEndPlugin(id) {
  return END_REGISTRY.has(id);
}

export function listEndPlugins() {
  return [...END_REGISTRY.values()];
}

export function listEndPluginIds() {
  return [...END_REGISTRY.keys()];
}

/** 清空注册表（测试用） */
export function resetEndPlugins() {
  END_REGISTRY.clear();
}

/**
 * 注册一组端插件。数组元素可以是：
 * - 端插件对象（defineEndPlugin 产物）
 * - 字符串模块说明符（会动态 import，取其 default 导出）
 */
export async function registerEndPluginSpecs(specs = []) {
  for (const spec of specs ?? []) {
    if (typeof spec === 'string') {
      const mod = await import(spec);
      const plugin = mod?.default ?? mod;
      registerEndPlugin(plugin, { replace: true });
    } else {
      registerEndPlugin(spec, { replace: true });
    }
  }
}
