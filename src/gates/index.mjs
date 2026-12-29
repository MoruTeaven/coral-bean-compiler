import { bomGate } from './bom.mjs';
import { envLeakGate } from './env-leak.mjs';
import { noCoreLeakGate } from './no-core-leak.mjs';
import { PLATFORM_GATES } from './platform.mjs';

export const GATES = new Map([
  [bomGate.id, bomGate],
  [envLeakGate.id, envLeakGate],
  [noCoreLeakGate.id, noCoreLeakGate],
]);

/** 平台门禁是可选启用项（由端插件声明），不进入默认集合 */
for (const gate of PLATFORM_GATES) GATES.set(gate.id, gate);

export const DEFAULT_GATES = ['no-core-leak', 'env-leak', 'bom'];

/**
 * 注册一个门禁（端插件用）。内置门禁不可覆盖；重复注册同名门禁视为更新。
 * @param {{id: string, check: (unit: object, ctx: object) => Promise<string> | string}} gate
 */
export function registerGate(gate) {
  if (!gate || typeof gate !== 'object' || typeof gate.id !== 'string') {
    throw new Error('门禁必须是 { id, check } 对象');
  }
  if (typeof gate.check !== 'function') {
    throw new Error(`门禁 ${gate.id} 缺少 check() 方法`);
  }
  GATES.set(gate.id, gate);
  return gate;
}

export async function runGates(target, ctx, enabled) {
  const ids = target.gates ?? enabled ?? DEFAULT_GATES;
  const results = [];

  for (const id of ids) {
    const gate = GATES.get(id);
    if (!gate) {
      results.push({ id, ok: false, detail: `未知门禁：${id}（可用：${[...GATES.keys()].join(' / ')}）` });
      continue;
    }
    try {
      const detail = await gate.check(target, ctx);
      results.push({ id, ok: true, detail: String(detail) });
    } catch (error) {
      results.push({ id, ok: false, detail: error.message });
    }
  }

  return results;
}
