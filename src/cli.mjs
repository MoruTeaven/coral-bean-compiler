import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import {
  buildAction,
  cleanAction,
  devAction,
  doctorAction,
  graphAction,
  verifyAction,
} from './actions.mjs';
import { ConfigError } from './config.mjs';
import { log } from './utils/log.mjs';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

const HELP = `珊瑚豆编译器（Coral Bean Compiler） v${pkg.version}
面向 Web 的多端构建器：一个 core、多个 client、一条命令构建。

用法：
  coral-bean <command> [targets...] [options]

命令：
  build [targets...]     构建指定端（省略 = 全部），产物在 dist/<端>
  verify [targets...]    只跑产物契约门禁，不重新构建
  clean [targets...]     清理产物
  dev [targets...]       启动开发态（vite）
  doctor                 环境与依赖自检
  graph                  打印 target → 步骤

选项：
  --cwd <dir>            项目根目录（默认当前目录）
  --config <file>        指定配置文件
  --env <env>            构建环境：dev | prod（默认 prod）
  -f, --filter <keyword> 只处理 id 匹配的 target
  --no-gates             跳过产物门禁
  --json                 额外输出机器可读结果
  -v, --version          显示版本
  -h, --help             显示帮助
`;

export async function runCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        cwd: { type: 'string' },
        config: { type: 'string' },
        env: { type: 'string' },
        filter: { type: 'string', short: 'f' },
        'no-gates': { type: 'boolean' },
        json: { type: 'boolean' },
        version: { type: 'boolean', short: 'v' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    log.error(error.message);
    return 2;
  }

  const { values, positionals } = parsed;
  if (values.version) {
    console.log(pkg.version);
    return 0;
  }

  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }

  const targets = positionals.slice(1);
  const options = {
    cwd: values.cwd,
    config: values.config,
    env: values.env ?? (command === 'dev' ? 'dev' : 'prod'),
    filter: values.filter,
    json: values.json === true,
    gates: values['no-gates'] !== true,
  };

  try {
    switch (command) {
      case 'build':
        return await buildAction(targets, options);
      case 'verify':
        return await verifyAction(targets, options);
      case 'clean':
        return await cleanAction(targets, options);
      case 'dev':
        return await devAction(targets, options);
      case 'doctor':
        return await doctorAction(options);
      case 'graph':
        return await graphAction(options);
      default:
        log.error(`未知命令：${command}`);
        console.log(HELP);
        return 2;
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      log.error(error.message);
      return 2;
    }
    log.error(error.stack ?? error.message);
    return 1;
  }
}
