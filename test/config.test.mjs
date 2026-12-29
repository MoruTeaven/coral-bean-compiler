/**
 * 配置加载 / 规范化回归测试（node:test，零依赖）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigError, defineBuildConfig, loadConfig, normalizeConfig } from '../src/config.mjs';

function tempProject(configFile = 'build.config.mjs', configSource = 'export default null;') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coral-bean-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.2.3' }), 'utf-8');
  fs.mkdirSync(path.join(root, 'clients/web'), { recursive: true });
  fs.mkdirSync(path.join(root, 'core/src'), { recursive: true });
  fs.writeFileSync(path.join(root, configFile), configSource, 'utf-8');
  return root;
}

test('defineBuildConfig 恒等返回', () => {
  const raw = { app: { name: 'x' }, targets: {} };
  assert.equal(defineBuildConfig(raw), raw);
});

test('默认值：runner=vite、outDir=dist/<id>、base=./、自动识别 core/src', () => {
  const root = tempProject();
  const config = normalizeConfig({
    app: { name: 'zayu-games' },
    targets: { web: { dir: 'clients/web' } },
  }, { rootDir: root });

  assert.equal(config.version, '1.2.3');
  assert.equal(config.outDir, 'dist');
  assert.deepEqual(config.targets.web.runner, 'vite');
  assert.equal(config.targets.web.outDir, 'dist/web');
  assert.equal(config.targets.web.base, './');
  assert.equal(config.targets.web.unavailable, null);
  assert.deepEqual(config.targets.web.env, {});
  assert.deepEqual(config.targets.web.define, {});
  assert.equal(config.targets.web.optional, false);
  assert.equal(config.core.alias, '@moruteaven/zayu-core');
  assert.equal(config.core.rootAbs, path.resolve(root, 'core/src'));
  assert.deepEqual(config.gates.enabled, []);
});

test('四个 target 各自独立配置与端口', () => {
  const root = tempProject();
  const config = normalizeConfig({
    app: { name: 'zayu-games' },
    targets: {
      web: { dir: 'clients/web', base: '/', port: 5180, define: { __PLATFORM__: 'web' } },
      douyin: { dir: 'clients/douyin', port: 5181, env: { VITE_PLATFORM: 'douyin' } },
      bilibili: { dir: 'clients/bilibili', port: 5182 },
      xhs: { dir: 'clients/xhs', port: 5183 },
    },
  }, { rootDir: root });

  assert.deepEqual(Object.keys(config.targets), ['web', 'douyin', 'bilibili', 'xhs']);
  assert.equal(config.targets.web.base, '/');
  assert.deepEqual(config.targets.web.define, { __PLATFORM__: 'web' });
  assert.deepEqual(config.targets.douyin.env, { VITE_PLATFORM: 'douyin' });
  assert.equal(config.targets.douyin.unavailable, '目录不存在：clients/douyin');
  assert.equal(config.targets.xhs.port, 5183);
});

test('未知 runner 报错并提示可用 runner', () => {
  const root = tempProject();
  assert.throws(() => normalizeConfig({
    app: { name: 'x' },
    targets: { web: { dir: 'clients/web', runner: 'tauri' } },
  }, { rootDir: root }), (error) => {
    assert.ok(error instanceof ConfigError);
    assert.match(error.message, /未知 runner：tauri/);
    assert.match(error.message, /vite \/ static/);
    return true;
  });
});

test('outDir 必须位于 dist 之内', () => {
  const root = tempProject();
  assert.throws(() => normalizeConfig({
    app: { name: 'x' },
    targets: { web: { dir: 'clients/web', outDir: '../outside' } },
  }, { rootDir: root }), /必须位于 dist\/ 之内/);
});

test('两个 target 不能产出到同一目录', () => {
  const root = tempProject();
  assert.throws(() => normalizeConfig({
    app: { name: 'x' },
    targets: {
      web: { dir: 'clients/web', outDir: 'dist/same' },
      douyin: { dir: 'clients/douyin', outDir: 'dist/same' },
    },
  }, { rootDir: root }), /产出到同一目录/);
});

test('非法 target id / 缺少 dir / 空 targets 报错', () => {
  const root = tempProject();
  assert.throws(() => normalizeConfig({ app: { name: 'x' }, targets: {} }, { rootDir: root }), /至少需要一个端/);
  assert.throws(() => normalizeConfig({ app: { name: 'x' }, targets: { Web: { dir: 'a' } } }, { rootDir: root }), /不合法/);
  assert.throws(() => normalizeConfig({ app: { name: 'x' }, targets: { web: {} } }, { rootDir: root }), /缺少 dir/);
  assert.throws(() => normalizeConfig({ app: {}, targets: { web: { dir: 'a' } } }, { rootDir: root }), /app\.name 必填/);
});

test('loadConfig 读取 build.config.mjs', async () => {
  const root = tempProject('build.config.mjs', [
    'export default {',
    "  app: { name: 'zayu-games', displayName: '杂鱼游戏' },",
    "  targets: { web: { dir: 'clients/web', port: 5180 } },",
    '};',
  ].join('\n'));
  const config = await loadConfig(root);
  assert.equal(config.app.displayName, '杂鱼游戏');
  assert.equal(config.targets.web.port, 5180);
  assert.equal(config.configPath, path.join(root, 'build.config.mjs'));
});

test('loadConfig 直接读取 build.config.ts（Node 原生类型剥离）', async () => {
  const root = tempProject('build.config.ts', [
    "import type { BuildConfig } from '../index.d.ts';",
    'const config: BuildConfig = {',
    "  app: { name: 'zayu-games' },",
    "  targets: { web: { dir: 'clients/web' } },",
    '};',
    'export default config;',
  ].join('\n'));
  const config = await loadConfig(root);
  assert.equal(config.app.name, 'zayu-games');
});

test('loadConfig 找不到配置时报 ConfigError', async () => {
  const root = tempProject('nope.mjs', '');
  fs.rmSync(path.join(root, 'nope.mjs'));
  await assert.rejects(() => loadConfig(root), (error) => error instanceof ConfigError && /找不到构建配置/.test(error.message));
});

test('target.build 透传：xhs-es2017 门禁读到 es2017', async () => {
  const root = tempProject();
  const config = normalizeConfig({
    app: { name: 'x' },
    targets: { xhs: { dir: 'clients/web', build: { target: 'es2017' } } },
  }, { rootDir: root });
  assert.deepEqual(config.targets.xhs.build, { target: 'es2017' });
  const { xhsEs2017Gate } = await import('../src/gates/platform.mjs');
  const detail = await xhsEs2017Gate.check({ target: config.targets.xhs });
  assert.match(detail, /es2017/);
});

test('target.build 非对象时报 ConfigError', () => {
  const root = tempProject();
  assert.throws(() => normalizeConfig({
    app: { name: 'x' },
    targets: { web: { dir: 'clients/web', build: 'es2017' } },
  }, { rootDir: root }), /build 必须是对象/);
});

test('xhs-es2017：未设置 build.target 时明确失败', async () => {
  const root = tempProject();
  const config = normalizeConfig({ app: { name: 'x' }, targets: { xhs: { dir: 'clients/web' } } }, { rootDir: root });
  const { xhsEs2017Gate } = await import('../src/gates/platform.mjs');
  await assert.rejects(() => xhsEs2017Gate.check({ target: config.targets.xhs }), /ES2017/);
});
