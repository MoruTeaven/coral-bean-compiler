/**
 * 抖音兴趣卡 runner：调用官方 `interest-card-cli`（@open-dy/interest-card-cli）。
 *
 * 官方 Skill 约定：含 `.dycard/project.json` 的工程，构建/校验一律走 CLI，
 * 不在本机直接跑项目级 taro build。这里只做薄封装，不复制官方构建逻辑。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { runCommand, unitOutDir } from './command.mjs';
import { log } from '../utils/log.mjs';

const CLI = 'interest-card-cli';

export default {
  id: 'interest-card-cli',

  async preflight(unit) {
    const root = unit.target?.dirAbs ?? process.cwd();
    if (!existsSync(path.join(root, '.dycard', 'project.json'))) {
      throw new Error(
        `${unit.id}：目录 ${unit.target?.dir ?? root} 下找不到 .dycard/project.json。` +
          '请先用 interest-card-cli pull <id> 拉取兴趣卡工程',
      );
    }
  },

  async build(unit) {
    const root = unit.target?.dirAbs ?? process.cwd();
    log.step(`${CLI} push（官方工具链）`);
    runCommand(CLI, ['push', '--message', `coral-bean build ${unit.id}`, '--json'], {
      cwd: root,
      label: `${CLI} push`,
    });
    log.step(`${CLI} verify`);
    runCommand(CLI, ['verify', '--json'], { cwd: root, label: `${CLI} verify` });
    return { outDir: unitOutDir(unit), runner: 'interest-card-cli' };
  },
};
