export interface TargetConfig {
  /** runner：内置 vite / static，或插件注册的 id。默认 vite */
  runner?: string;
  /** 客户端目录（相对项目根） */
  dir: string;
  /** 产物目录，默认 dist/<target id>，必须位于 outDir 之内 */
  outDir?: string;
  /**
   * 产物列表：本端要编哪些产物（如 ['opencard', 'landing']）。
   * 省略时用端插件声明的默认产物；单产物端的产物目录是 dist/<端>，多产物端是 dist/<端>/<产物>。
   */
  surfaces?: string[];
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
  /** 构建选项：target 为 Vite build.target（如 'es2017'），平台门禁读取同一字段 */
  build?: { target?: string };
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
  /** 端插件（每个端一个插件包；写包名或插件对象） */
  endPlugins?: Array<string | EndPlugin>;
  gates?: {
    enabled?: string[];
    options?: Record<string, unknown>;
  };
  /** runner 插件（需提供 id 与 build()） */
  plugins?: RunnerPlugin[];
}

export interface EndSurface {
  /** 产物 id：如 landing（落地页）、opencard（卡面） */
  id: string;
  /** 产物显示名 */
  label: string;
  /** 该产物使用的 runner（省略用端级 runner） */
  runner?: string;
  /** 是否默认产物（省略 = 是）；false 表示需显式声明才会编 */
  default?: boolean;
  /** 产物级 base / entry 覆盖 */
  base?: string;
  entry?: string;
}

export interface EndPlugin {
  /** 端 id（小写连字符） */
  id: string;
  label?: string;
  /** 端级默认 runner */
  runner?: string;
  /** 该端支持的产物列表 */
  surfaces?: EndSurface[];
  /** 该端启用的门禁 id（省略用全局默认） */
  gates?: string[];
  /** 按产物决定门禁（如卡面启用 Lynx 限制，落地页不启用） */
  gatesFor?(surface: EndSurface): string[] | undefined;
  /** 端级默认 env */
  env?: Record<string, string>;
}

export interface BuildUnit {
  /** 单元 id：单产物端 = 端 id；多产物端 = `${端id}/${产物id}` */
  id: string;
  endId: string;
  target: NormalizedTarget;
  surface: EndSurface;
  runner: string;
  outDir: string;
  outDirAbs: string;
  base: string;
  entry?: string;
  unavailable: string | null;
}

export declare function defineEndPlugin<T extends EndPlugin>(plugin: T): T;
export declare function registerEndPlugin(plugin: EndPlugin, options?: { replace?: boolean }): EndPlugin;
export declare function registerEndPluginSpecs(specs?: Array<string | EndPlugin>): Promise<void>;
export declare function getEndPlugin(id: string): EndPlugin | null;
export declare function hasEndPlugin(id: string): boolean;
export declare function listEndPluginIds(): string[];
export declare function listEndPlugins(): EndPlugin[];
export declare function resetEndPlugins(): void;
export declare function describeEnd(id: string): EndPlugin | null;
export declare function resolveSurfaces(
  endId: string,
  target: { surfaces?: string[] },
): { end: EndPlugin; surfaces: EndSurface[]; unitIds: string[] };

export interface NormalizedTarget extends Required<Omit<TargetConfig, 'entry' | 'port' | 'gates' | 'build'>> {
  id: string;
  dirAbs: string;
  outDirAbs: string;
  entry?: string;
  port?: number;
  gates?: string[];
  build: { target?: string };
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
