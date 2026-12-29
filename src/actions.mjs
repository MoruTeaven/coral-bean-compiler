import fs from 'node:fs';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { loadVite } from './runners/vite.mjs';
import { ConfigError, loadConfig } from './config.mjs';
import { DEFAULT_GATES, runGates } from './gates/index.mjs';
import { getRunner } from './runner.mjs';
import { ensureDir, formatBytes, removeDir, walkFiles } from './utils/fs.mjs';
import { banner, log } from './utils/log.mjs';

const require = await import('node:module').then((m) => m.createRequire(import.meta.url));
const pkg = require('../package.json');

export function selectTargets(config, requested, filter) {
  const all = Object.keys(config.targets);
  let ids = requested?.length ? [...requested] : all;

  for (const id of ids) {
    if (!config.targets[id]) {
      throw new ConfigError(`未知 target：${id}（可用：${all.join(' / ')}）`);
    }
  }

  if (filter) ids = ids.filter((id) => id.includes(filter));
  return ids;
}

/**
 * 把请求的 target 展开成构建单元。
 * 每个单元 = 一个端的一个产物（如 douyin/opencard、douyin/landing、web）。
 * @returns {Array<{id: string, endId: string, target: object, surface: object, runner: string}>}
 */
export function selectUnits(config, requested, filter) {
  const ids = selectTargets(config, requested, filter);
  const units = [];
  for (const id of ids) {
    const target = config.targets[id];
    const declared = target.units ?? [];
    if (declared.length === 0) {
      units.push({
        id,
        endId: id,
        target,
        surface: { id: 'landing', label: '落地页', default: true },
        runner: target.runner,
      });
      continue;
    }
    for (const unit of declared) {
      units.push({
        id: unit.id,
        endId: id,
        target,
        surface: unit.surface,
        runner: unit.runner,
        outDir: unit.outDir,
        outDirAbs: unit.outDirAbs,
        base: unit.base,
        entry: unit.entry,
        unavailable: unit.unavailable,
      });
    }
  }
  return units;
}

export function enabledGates(config) {
  return config.gates.enabled.length > 0 ? config.gates.enabled : DEFAULT_GATES;
}

/** 某个单元实际启用的门禁：target 显式声明 > 端插件 gatesFor() > 全局默认 */
export function gatesForUnit(config, unit) {
  if (unit.target?.gates) return unit.target.gates;
  const end = unit.target?.endPlugin;
  if (end?.gatesFor) {
    const list = end.gatesFor(unit.surface);
    if (Array.isArray(list)) return list;
  }
  if (Array.isArray(end?.gates) && end.gates.length > 0) return end.gates;
  return enabledGates(config);
}

function printGates(gates) {
  for (const gate of gates) {
    if (gate.ok) log.dim(`✓ ${gate.id}：${gate.detail}`);
    else log.error(`${gate.id}：${gate.detail}`);
  }
}

export async function cleanTarget(target) {
  await removeDir(target.outDirAbs);
  await ensureDir(target.outDirAbs);
}

/** 复制 target.assets 里声明的额外资源到产物根（路径相对项目根） */
async function applyAssets(target, ctx) {
  for (const asset of target.assets ?? []) {
    const source = path.resolve(ctx.rootDir, asset);
    if (!existsSync(source)) {
      log.warn(`资源不存在，已跳过：${asset}`);
      continue;
    }
    const dest = path.join(target.outDirAbs, path.basename(asset));
    await fs.promises.copyFile(source, dest);
  }
}

async function summarizeTarget(target) {
  const files = await walkFiles(target.outDirAbs);
  let bytes = 0;
  for (const file of files) {
    const stat = await fs.promises.stat(file);
    bytes += stat.size;
  }
  return { outDir: target.outDir, outDirAbs: target.outDirAbs, files: files.length, bytes };
}

async function writeBuildManifest(ctx, results, startedAt) {
  const config = ctx.config;
  await ensureDir(config.outDirAbs);
  const file = path.join(config.outDirAbs, 'build-manifest.json');
  const manifest = {
    generator: `coral-bean-compiler@${pkg.version}`,
    app: config.app.name,
    version: config.version,
    env: ctx.env,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,
    targets: results,
  };
  await fs.promises.writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  return { file };
}

async function runBuildForUnit(unit, ctx, options) {
  const target = unit.target;

  if (unit.unavailable) {
    log.warn(`跳过 ${unit.id}：${unit.unavailable}`);
    return { id: unit.id, skipped: true, reason: unit.unavailable };
  }

  await cleanTarget(unit);
  log.step(`[${unit.id}] 已清空产物目录`);

  const runner = getRunner(unit.runner);
  await runner.preflight?.(unit, ctx);
  const built = await runner.build(unit, ctx);
  await applyAssets(unit, ctx);

  const gates = options.gates === false ? [] : await runGates(unit, ctx, gatesForUnit(ctx.config, unit));
  printGates(gates);

  const summary = await summarizeTarget(unit);
  log.success(`[${unit.id}] 产出 ${summary.files} 个文件 / ${formatBytes(summary.bytes)} → ${summary.outDir}`);

  return { id: unit.id, ok: true, runner: unit.runner, ...built, ...summary, gates };
}

export async function buildAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const units = selectUnits(config, targets, options.filter);
  const env = options.env ?? 'prod';

  banner(`build ${units.map((u) => u.id).join(' ')}`, `${config.app.name}@${config.version} · env=${env}`);

  const ctx = { rootDir, config, env };
  const startedAt = Date.now();
  const results = [];
  let buildFailed = false;

  for (const unit of units) {
    try {
      results.push(await runBuildForUnit(unit, ctx, options));
    } catch (error) {
      const target = unit.target;
      if (target?.optional) {
        log.warn(`可选 target 未就绪，跳过 ${unit.id}：${error.message}`);
        results.push({ id: unit.id, skipped: true, reason: error.message });
        continue;
      }
      buildFailed = true;
      log.error(`[${unit.id}] ${error.message}`);
      if (error.stack && process.env.CORAL_BEAN_DEBUG) log.dim(error.stack);
      results.push({ id: unit.id, ok: false, error: error.message });
    }
  }

  const { file } = await writeBuildManifest(ctx, results, startedAt);
  log.info(`元数据：${path.relative(rootDir, file)}`);

  if (options.json) console.log(JSON.stringify({ results }, null, 2));

  const gateFailed = results.some((item) => item.gates?.some((gate) => !gate.ok));
  const success = results.filter((item) => item.ok).map((item) => item.id);
  const skipped = results.filter((item) => item.skipped).map((item) => item.id);

  banner('完成', `${success.join(' ') || '无'}${skipped.length ? ` · 跳过 ${skipped.join(' ')}` : ''}`);

  if (buildFailed) return 1;
  if (gateFailed || results.some((item) => item.ok === false)) return 3;
  return 0;
}

export async function verifyAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const units = selectUnits(config, targets, options.filter ?? null);
  const ctx = { rootDir, config, env: options.env ?? 'prod' };
  let failed = false;

  banner(`verify ${units.map((u) => u.id).join(' ')}`, `${config.app.name}@${config.version}`);

  for (const unit of units) {
    const produced = existsSync(unit.outDirAbs) ? await walkFiles(unit.outDirAbs) : [];
    if (produced.length === 0) {
      if (unit.target?.optional) {
        log.warn(`可选 target 尚未构建：${unit.outDir}`);
        continue;
      }
      log.warn(`尚未构建：${unit.outDir}`);
      failed = true;
      continue;
    }
    const gates = await runGates(unit, ctx, gatesForUnit(config, unit));
    printGates(gates);
    if (gates.some((gate) => !gate.ok)) failed = true;
  }

  return failed ? 3 : 0;
}

export async function cleanAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const filtered = Boolean(options.filter);
  const ids = selectTargets(config, targets, options.filter ?? null);

  for (const id of ids) {
    const target = config.targets[id];
    if (!target) throw new ConfigError(`未知 target：${id}`);
    await removeDir(target.outDirAbs);
    log.success(`已清理 ${target.outDir}`);
  }

  if (!targets?.length && !filtered) {
    await removeDir(config.outDirAbs);
    log.dim(`已清理 ${config.outDir}/`);
  }
  return 0;
}

export async function devAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const units = selectUnits(config, targets, options.filter ?? null);
  if (units.length === 0) throw new ConfigError('请指定要启动的 target');

  const ctx = { rootDir, config, env: 'dev' };
  banner(`dev ${units.map((u) => u.id).join(' ')}`, 'Ctrl+C 退出');

  const tasks = units.map(async (unit) => {
    if (unit.unavailable) {
      log.warn(`跳过 ${unit.id}：${unit.unavailable}`);
      return;
    }
    const runner = getRunner(unit.runner);
    await runner.preflight?.(unit, ctx);
    if (!runner.dev) throw new Error(`${unit.runner} runner 不支持 dev`);
    await runner.dev(unit, ctx);
  });

  await Promise.all(tasks);
  return 0;
}

export async function doctorAction(options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const checks = [];

  const nodeVersion = process.versions.node;
  const [major, minor] = nodeVersion.split('.').map(Number);
  const nodeOk = major > 22 || (major === 22 && minor >= 18);
  checks.push({
    name: 'Node 版本',
    ok: nodeOk,
    level: nodeOk ? 'ok' : 'error',
    detail: `v${nodeVersion}${nodeOk ? '' : '（需要 >= 22.18：原生剥离 TypeScript 类型）'}`,
  });

  checks.push({
    name: '构建配置',
    ok: true,
    level: 'ok',
    detail: config.configPath ? path.relative(rootDir, config.configPath) : '（内存配置）',
  });

  if (config.core) {
    const exists = existsSync(config.core.rootAbs);
    checks.push({
      name: 'core 目录',
      ok: exists,
      level: exists ? 'ok' : 'warning',
      detail: config.core.root,
    });
  }

  const usesVite = Object.values(config.targets).some((t) => (t.units ?? []).some((u) => u.runner === 'vite'));
  if (usesVite) {
    try {
      await loadVite();
      checks.push({ name: 'vite', ok: true, level: 'ok', detail: '可解析' });
    } catch (error) {
      checks.push({ name: 'vite', ok: false, level: 'error', detail: error.message });
    }
  }

  for (const target of Object.values(config.targets)) {
    const units = target.units ?? [];
    if (units.length === 0) {
      const ok = !target.unavailable;
      checks.push({
        name: `target ${target.id}`,
        ok,
        level: ok ? 'ok' : target.optional ? 'warning' : 'error',
        detail: ok ? `${target.runner} → ${target.outDir}` : target.unavailable,
      });
      continue;
    }
    for (const unit of units) {
      const ok = !unit.unavailable;
      checks.push({
        name: `单元 ${unit.id}`,
        ok,
        level: ok ? 'ok' : target.optional ? 'warning' : 'error',
        detail: ok ? `${unit.runner} → ${unit.outDir}` : unit.unavailable,
      });
    }
  }

  banner('doctor', `${config.app.name}@${config.version}`);
  for (const check of checks) {
    const line = `${check.name}：${check.detail}`;
    if (check.ok) log.success(line);
    else if (check.level === 'warning') log.warn(line);
    else log.error(line);
  }

  const fatal = checks.filter((check) => !check.ok && check.level === 'error');
  return fatal.length === 0 ? 0 : 1;
}

export async function graphAction(options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const steps = ['clean', 'build', 'assets', 'gates', 'report'];

  banner('graph', `${config.app.name}@${config.version}`);
  for (const id of Object.keys(config.targets)) {
    const target = config.targets[id];
    const units = target.units ?? [];
    console.log(`${id}  (${target.runner} → ${target.outDir})`);
    for (const unit of units) {
      console.log(`  · ${unit.id}  [${unit.surface.label}] ${unit.runner} → ${unit.outDir}`);
    }
    for (const step of steps) console.log(`  · ${step}`);
  }
  return 0;
}
