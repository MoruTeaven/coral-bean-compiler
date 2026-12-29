import { existsSync } from 'node:fs';
import path from 'node:path';
import { log } from '../utils/log.mjs';

let viteModule = null;

export async function loadVite() {
  if (viteModule) return viteModule;
  try {
    viteModule = await import('vite');
  } catch {
    throw new Error('珊瑚豆编译器找不到 vite：请在该项目根目录安装 vite（pnpm add -D vite）');
  }
  return viteModule;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolveCoreEntry(config) {
  const candidates = ['index.ts', 'index.tsx', 'index.js', 'index.jsx'];
  for (const candidate of candidates) {
    const file = path.join(config.core.rootAbs, candidate);
    if (existsSync(file)) return file;
  }
  return path.join(config.core.rootAbs, 'index.ts');
}

/** 由配置生成 alias，客户端不再自己写 resolve.alias */
export function buildAlias(config) {
  const alias = escapeRegExp(config.core.alias);
  return [
    { find: new RegExp(`^${alias}$`), replacement: resolveCoreEntry(config) },
    { find: new RegExp(`^${alias}/(.*)$`), replacement: path.join(config.core.rootAbs, '$1') },
  ];
}

/** 配置里的 define 写原始值，这里统一 JSON.stringify */
function normalizeDefine(unit, config) {
  const merged = {
    __APP_VERSION__: config.version,
    __PLATFORM__: unit.endId ?? unit.id,
    ...(unit.target?.define ?? {}),
    ...(unit.define ?? {}),
  };
  const output = {};
  for (const [key, value] of Object.entries(merged)) output[key] = JSON.stringify(value);
  return output;
}

export function createViteConfig(unit, ctx) {
  const root = unit.dirAbs;
  const entry = unit.entry ?? unit.target?.entry;
  const input = entry ? path.resolve(root, entry) : path.resolve(root, 'index.html');
  const outDirAbs = unit.outDirAbs ?? unit.target?.outDirAbs ?? path.resolve(root, 'dist');

  return {
    root,
    base: unit.base ?? unit.target?.base ?? './',
    configFile: false,
    publicDir: path.join(root, 'public'),
    plugins: unit.target?.plugins ?? [],
    resolve: ctx.config.core ? { alias: buildAlias(ctx.config) } : undefined,
    define: normalizeDefine(unit, ctx.config),
    envPrefix: ['VITE_'],
    build: {
      outDir: outDirAbs,
      emptyOutDir: false,
      sourcemap: ctx.env !== 'prod',
      target: 'es2022',
      rollupOptions: { input },
    },
    server: {
      port: unit.target?.port ?? 5177,
      strictPort: Boolean(unit.target?.port),
    },
    logLevel: 'info',
  };
}

/** 把 target.env 注入进程环境，返回恢复函数（Vite 会把 VITE_ 前缀变量暴露给 import.meta.env） */
function applyEnv(env = {}) {
  const previous = new Map();
  for (const [key, value] of Object.entries(env)) {
    previous.set(key, process.env[key]);
    process.env[key] = String(value);
  }
  return () => {
    for (const [key, old] of previous) {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  };
}

export default {
  id: 'vite',

  async preflight() {
    await loadVite();
  },

  async build(unit, ctx) {
    const vite = await loadVite();
    log.step(`vite build（base=${unit.base}）`);
    const restore = applyEnv(unit.target?.env);
    try {
      await vite.build(createViteConfig(unit, ctx));
    } finally {
      restore();
    }
    return { outDir: unit.outDirAbs ?? unit.target?.outDirAbs, runner: 'vite' };
  },

  async dev(unit, ctx) {
    const vite = await loadVite();
    const config = createViteConfig(unit, ctx);
    config.build = undefined;
    const restore = applyEnv(unit.target?.env);
    try {
      const server = await vite.createServer(config);
      await server.listen();
      server.printUrls();
      log.info(`dev 已启动：${unit.id}（Ctrl+C 退出）`);
    } finally {
      restore();
    }
  },
};
