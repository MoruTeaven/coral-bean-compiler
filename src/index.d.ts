export interface TargetConfig {
  /** runner：内置 vite / static，或插件注册的 id。默认 vite */
  runner?: string;
  /** 客户端目录（相对项目根） */
  dir: string;
  /** 产物目录，默认 dist/<target id>，必须位于 outDir 之内 */
  outDir?: string;
  /** 资源基础路径，默认 './'（卡片 / 内嵌页友好） */
  base?: string;
  /** 入口文件（相对 dir），默认 index.html */
  entry?: string;
  /** 传给 vite 的插件 */
  plugins?: unknown[];
  /** 注入进程环境（VITE_ 前缀会被 Vite 暴露给 import.meta.env） */
  env?: Record<string, string>;
  /** 构建期常量替换：写原始值，构建器统一 JSON.stringify */
  define?: Record<string, unknown>;
  /** 额外拷贝到产物根的静态资源（相对项目根） */
  assets?: string[];
  /** 端级门禁覆盖 */
  gates?: string[];
  /** dev 端口 */
  port?: number;
  /** 可选端：目录 / 依赖未就绪时跳过而不是让整体构建失败 */
  optional?: boolean;
}

export interface BuildConfig {
  app: {
    name: string;
    displayName?: string;
    /** 版本来源，默认 package.json */
    versionFrom?: string;
  };
  /** 产物根目录，默认 dist */
  outDir?: string;
  /** 共享内核；省略且存在 core/src 时自动启用 */
  core?: {
    root?: string;
    alias?: string;
  };
  targets: Record<string, TargetConfig>;
  gates?: {
    enabled?: string[];
    options?: Record<string, unknown>;
  };
  /** runner 插件（需提供 id 与 build()） */
  plugins?: RunnerPlugin[];
}

export interface NormalizedTarget extends Required<Omit<TargetConfig, 'entry' | 'port' | 'gates'>> {
  id: string;
  dirAbs: string;
  outDirAbs: string;
  entry?: string;
  port?: number;
  gates?: string[];
  unavailable: string | null;
}

export interface NormalizedCore {
  root: string;
  alias: string;
  rootAbs: string;
}

export interface NormalizedConfig {
  rootDir: string;
  configPath: string | null;
  app: { name: string; displayName: string; versionFrom: string };
  version: string;
  plugins: RunnerPlugin[];
  core: NormalizedCore | null;
  outDir: string;
  outDirAbs: string;
  targets: Record<string, NormalizedTarget>;
  gates: { enabled: string[]; options: Record<string, unknown> };
}

export interface BuildContext {
  rootDir: string;
  config: NormalizedConfig;
  env: 'dev' | 'prod' | string;
}

export interface RunnerPlugin {
  id: string;
  preflight?(target: NormalizedTarget, ctx: BuildContext): Promise<void> | void;
  build(target: NormalizedTarget, ctx: BuildContext): Promise<{ outDir: string; runner: string }>;
  dev?(target: NormalizedTarget, ctx: BuildContext): Promise<void>;
}

export declare function defineBuildConfig<T extends BuildConfig>(config: T): T;
export declare function loadConfig(rootDir: string, options?: { config?: string }): Promise<NormalizedConfig>;
export declare function normalizeConfig(
  raw: unknown,
  options?: { rootDir?: string; configPath?: string | null },
): NormalizedConfig;
export declare class ConfigError extends Error {
  exitCode: number;
}

export declare function registerRunner(plugin: RunnerPlugin): RunnerPlugin;
export declare function registerPlugins(plugins?: RunnerPlugin[]): void;
export declare function getRunner(id: string): RunnerPlugin;
export declare function listRunners(): string[];

export declare function runGates(
  target: NormalizedTarget,
  ctx: BuildContext,
  enabled?: string[],
): Promise<Array<{ id: string; ok: boolean; detail: string }>>;
export declare const GATES: Map<string, { id: string; check(target: NormalizedTarget, ctx: BuildContext): Promise<string> }>;
export declare const DEFAULT_GATES: string[];

export declare function runCli(argv: string[]): Promise<number>;
