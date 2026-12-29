/**
 * 官方 CLI runner：把「外部命令」包成 runner。
 *
 * 抖音兴趣卡、哔哩哔哩 Toy 的构建/发布由官方 CLI 完成，内核不复制它们的逻辑，
 * 只负责按 runner 契约调用。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * 运行一个外部命令；失败时抛出带 stdout/stderr 的错误。
 */
export function runCommand(command, args, options = {}) {
  const { cwd, env = {}, label = command } = options;
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf-8',
    shell: process.platform === 'win32',
  });

  if (result.error) {
    throw new Error(`无法执行 ${label}：${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
    throw new Error(
      `${label} 失败（退出码 ${result.status}）${output ? `：\n${output}` : ''}`,
    );
  }
  return result;
}

/** 把 unit 的产物目录解析成绝对路径（兼容 unit 只有 target 的情况） */
export function unitOutDir(unit) {
  return unit.outDirAbs ?? unit.target?.outDirAbs ?? path.resolve(unit.target?.dirAbs ?? '.', 'dist');
}

export function unitDir(unit) {
  return unit.dirAbs ?? unit.target?.dirAbs ?? process.cwd();
}
