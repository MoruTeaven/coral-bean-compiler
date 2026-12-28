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

export function enabledGates(config) {
  return config.gates.enabled.length > 0 ? config.gates.enabled : DEFAULT_GATES;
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

async function runBuildForTarget(id, ctx, options) {
  const config = ctx.config;
  const target = config.targets[id];

  if (target.unavailable) {
    log.warn(`跳过 ${id}：${target.unavailable}`);
    return { id, skipped: true, reason: target.unavailable };
  }

  await cleanTarget(target);
  log.step(`[${id}] 已清空产物目录`);

  const runner = getRunner(target.runner);
  await runner.preflight?.(target, ctx);
  const built = await runner.build(target, ctx);
  await applyAssets(target, ctx);

  const gates = options.gates === false ? [] : await runGates(target, ctx, enabledGates(config));
  printGates(gates);

  const summary = await summarizeTarget(target);
  log.success(`[${id}] 产出 ${summary.files} 个文件 / ${formatBytes(summary.bytes)} → ${summary.outDir}`);

  return { id, ok: true, runner: target.runner, ...built, ...summary, gates };
}

export async function buildAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const ids = selectTargets(config, targets, options.filter);
  const env = options.env ?? 'prod';

  banner(`build ${ids.join(' ')}`, `${config.app.name}@${config.version} · env=${env}`);

  const ctx = { rootDir, config, env };
  const startedAt = Date.now();
  const results = [];
  let buildFailed = false;

  for (const id of ids) {
    try {
      results.push(await runBuildForTarget(id, ctx, options));
    } catch (error) {
      const target = config.targets[id];
      if (target?.optional) {
        log.warn(`可选 target 未就绪，跳过 ${id}：${error.message}`);
        results.push({ id, skipped: true, reason: error.message });
        continue;
      }
      buildFailed = true;
      log.error(`[${id}] ${error.message}`);
      if (error.stack && process.env.CORAL_BEAN_DEBUG) log.dim(error.stack);
      results.push({ id, ok: false, error: error.message });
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
  if (gateFailed) return 3;
  return 0;
}

export async function verifyAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const ids = selectTargets(config, targets, options.filter);
  const ctx = { rootDir, config, env: options.env ?? 'prod' };
  let failed = false;

  banner(`verify ${ids.join(' ')}`, `${config.app.name}@${config.version}`);

  for (const id of ids) {
    const target = config.targets[id];
    const produced = existsSync(target.outDirAbs) ? await walkFiles(target.outDirAbs) : [];
    if (produced.length === 0) {
      if (target.optional) {
        log.warn(`可选 target 尚未构建：${target.outDir}`);
        continue;
      }
      log.warn(`尚未构建：${target.outDir}`);
      failed = true;
      continue;
    }
    const gates = await runGates(target, ctx, enabledGates(config));
    printGates(gates);
    if (gates.some((gate) => !gate.ok)) failed = true;
  }

  return failed ? 3 : 0;
}

export async function cleanAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const ids = targets?.length ? targets : Object.keys(config.targets);

  for (const id of ids) {
    const target = config.targets[id];
    if (!target) throw new ConfigError(`未知 target：${id}`);
    await removeDir(target.outDirAbs);
    log.success(`已清理 ${target.outDir}`);
  }

  if (!targets?.length) {
    await removeDir(config.outDirAbs);
    log.dim(`已清理 ${config.outDir}/`);
  }
  return 0;
}

export async function devAction(targets, options = {}) {
  const rootDir = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig(rootDir, { config: options.config });
  const ids = selectTargets(config, targets, null);
  if (ids.length === 0) throw new ConfigError('请指定要启动的 target');

  const ctx = { rootDir, config, env: 'dev' };
  banner(`dev ${ids.join(' ')}`, 'Ctrl+C 退出');

  const tasks = ids.map(async (id) => {
    const target = config.targets[id];
    if (target.unavailable) {
      log.warn(`跳过 ${id}：${target.unavailable}`);
      return;
    }
    const runner = getRunner(target.runner);
    await runner.preflight?.(target, ctx);
    if (!runner.dev) throw new Error(`${target.runner} runner 不支持 dev`);
    await runner.dev(target, ctx);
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

  const usesVite = Object.values(config.targets).some((t) => t.runner === 'vite');
  if (usesVite) {
    try {
      await loadVite();
      checks.push({ name: 'vite', ok: true, level: 'ok', detail: '可解析' });
    } catch (error) {
      checks.push({ name: 'vite', ok: false, level: 'error', detail: error.message });
    }
  }

  for (const target of Object.values(config.targets)) {
    const ok = !target.unavailable;
    checks.push({
      name: `target ${target.id}`,
      ok,
      level: ok ? 'ok' : target.optional ? 'warning' : 'error',
      detail: ok ? `${target.runner} → ${target.outDir}` : target.unavailable,
    });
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
    console.log(`${id}  (${target.runner} → ${target.outDir})`);
    for (const step of steps) console.log(`  · ${step}`);
  }
  return 0;
}
