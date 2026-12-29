/**
 * 构建单元（unit）：一个端插件 + 一个产物（surface）→ 一个可构建、可门禁的单元。
 *
 * target 形态：{ plugin: 'douyin', surfaces: ['opencard'] }
 * 默认产物：插件 surfaces 中 default !== false 的全部项。
 *
 * 单元 id 规则：
 * - 端只声明了一个产物：单元 id = 端 id（如 douyin）
 * - 端声明了多个产物：单元 id = `${端id}/${产物id}`（如 douyin/opencard、douyin/landing）
 */
import { ConfigError } from './config.mjs';
import { getEndPlugin, listEndPluginIds } from './plugins.mjs';

/** 内置端（无需插件）：web（落地页）、h5（通用 H5 落地页） */
export const BUILTIN_ENDS = {
  web: {
    id: 'web',
    label: 'Web',
    surfaces: [{ id: 'landing', label: '落地页', default: true }],
  },
  h5: {
    id: 'h5',
    label: '通用 H5',
    surfaces: [{ id: 'landing', label: '落地页', default: true }],
  },
};

export function isBuiltinEnd(id) {
  return Object.prototype.hasOwnProperty.call(BUILTIN_ENDS, id);
}

/** 端描述：内置端优先，其次插件注册表 */
export function describeEnd(id) {
  if (isBuiltinEnd(id)) {
    const builtin = BUILTIN_ENDS[id];
    return {
      id: builtin.id,
      label: builtin.label,
      surfaces: builtin.surfaces,
      gates: [],
      gatesFor: undefined,
      commands: {},
      env: {},
      configSchema: null,
    };
  }
  return getEndPlugin(id);
}

/**
 * 解析某个 target 声明的产物列表。
 * @param {string} endId
 * @param {object} raw target 配置
 * @returns {{ end: object, surfaces: Array<object>, unitIds: string[] }}
 */
export function resolveSurfaces(endId, raw) {
  const end = describeEnd(endId);
  if (!end) {
    throw new ConfigError(
      `未知的端：${endId}（可用：${[...listEndPluginIds(), ...Object.keys(BUILTIN_ENDS)].join(' / ')}）。` +
        `如需 ${endId}，请安装对应端插件包并在 build.config 的 endPlugins 里注册`,
    );
  }

  const declared = raw.surfaces;
  if (declared !== undefined && !Array.isArray(declared)) {
    throw new ConfigError(`target "${endId}" 的 surfaces 必须是数组`);
  }

  const available = end.surfaces ?? [];
  const availableIds = available.map((s) => s.id);

  let surfaces;
  if (declared && declared.length > 0) {
    surfaces = declared.map((surfaceId) => {
      if (typeof surfaceId !== 'string') {
        throw new ConfigError(`target "${endId}" 的 surfaces 里只能写字符串（产物 id）`);
      }
      const found = available.find((s) => s.id === surfaceId);
      if (!found) {
        throw new ConfigError(
          `target "${endId}" 的产物 "${surfaceId}" 不在该端支持的列表里（可用：${availableIds.join(' / ') || '无'}）`,
        );
      }
      return found;
    });
  } else {
    surfaces = available.filter((s) => s.default !== false);
    if (surfaces.length === 0) {
      throw new ConfigError(`target "${endId}" 没有默认产物：请显式声明 surfaces`);
    }
  }

  const seen = new Set();
  for (const surface of surfaces) {
    if (seen.has(surface.id)) {
      throw new ConfigError(`target "${endId}" 的产物重复：${surface.id}`);
    }
    seen.add(surface.id);
  }

  const unitIds = surfaces.map((surface) => (surfaces.length === 1 ? endId : `${endId}/${surface.id}`));
  return { end, surfaces, unitIds };
}

/**
 * 解析整个配置的构建单元列表（顺序稳定，去重）。
 */
export function resolveUnits(config) {
  const units = [];
  const seen = new Set();

  for (const [targetId, target] of Object.entries(config.targets)) {
    const { end, surfaces, unitIds } = resolveSurfaces(targetId, target);
    for (let i = 0; i < surfaces.length; i += 1) {
      const unitId = unitIds[i];
      if (seen.has(unitId)) {
        throw new ConfigError(`构建单元重复：${unitId}`);
      }
      seen.add(unitId);
      const surface = surfaces[i];
      units.push({
        id: unitId,
        endId: targetId,
        end,
        surface,
        runner: surface.runner ?? target.runner,
        target,
      });
    }
  }

  return units;
}
