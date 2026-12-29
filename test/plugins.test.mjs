/**
 * 端插件与产物列表回归测试（node:test，零依赖）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  defineEndPlugin,
  getEndPlugin,
  listEndPluginIds,
  normalizeEndPlugin,
  registerEndPlugin,
  resetEndPlugins,
} from '../src/plugins.mjs';
import { resolveSurfaces } from '../src/units.mjs';
import { normalizeConfig } from '../src/config.mjs';
import { selectUnits, gatesForUnit } from '../src/actions.mjs';

function fixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coral-bean-plugins-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', version: '0.1.0' }));
  return root;
}

test('defineEndPlugin 恒等；normalizeEndPlugin 补全默认值', () => {
  const plugin = defineEndPlugin({ id: 'demo', surfaces: [{ id: 'a', label: 'A' }] });
  assert.equal(plugin.id, 'demo');
  const normalized = normalizeEndPlugin(plugin);
  assert.equal(normalized.label, 'demo');
  assert.deepEqual(normalized.surfaces, [{ id: 'a', label: 'A', runner: undefined, default: true }]);
  assert.deepEqual(normalized.gates, []);
});

test('非法端插件被拒绝：id 不合法 / 缺 check / surface 重复', () => {
  assert.throws(() => normalizeEndPlugin({ id: 'Demo' }), /缺少合法的 id/);
  assert.throws(
    () => normalizeEndPlugin({ id: 'demo', surfaces: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] }),
    /surface id 重复/,
  );
  assert.throws(
    () => normalizeEndPlugin({ id: 'demo', surfaces: [{ id: 'a', label: '' }] }),
    /缺少 label/,
  );
});

test('端插件注册表：注册 / 查询 / 冲突', () => {
  resetEndPlugins();
  registerEndPlugin({ id: 'demo', label: 'Demo', surfaces: [{ id: 'landing', label: '落地页' }] });
  assert.equal(getEndPlugin('demo').label, 'Demo');
  assert.deepEqual(listEndPluginIds(), ['demo']);
  assert.throws(() => registerEndPlugin({ id: 'demo' }), /id 冲突/);
  resetEndPlugins();
  assert.equal(getEndPlugin('demo'), null);
});

test('resolveSurfaces：未声明的端报错；声明不存在的产物报错', () => {
  resetEndPlugins();
  registerEndPlugin({ id: 'demo', surfaces: [{ id: 'landing', label: '落地页' }] });
  assert.throws(() => resolveSurfaces('nope', {}), /未知的端/);
  assert.throws(() => resolveSurfaces('demo', { surfaces: ['card'] }), /不在该端支持的列表里/);
  const resolved = resolveSurfaces('demo', {});
  assert.deepEqual(resolved.surfaces.map((s) => s.id), ['landing']);
  resetEndPlugins();
});

test('默认产物 = default !== false 的项；显式 surfaces 覆盖默认', () => {
  resetEndPlugins();
  registerEndPlugin({
    id: 'douyin',
    surfaces: [
      { id: 'opencard', label: '卡面', default: true },
      { id: 'landing', label: '落地页', default: false },
    ],
  });

  const defaultOnly = resolveSurfaces('douyin', {});
  assert.deepEqual(defaultOnly.surfaces.map((s) => s.id), ['opencard']);

  const both = resolveSurfaces('douyin', { surfaces: ['opencard', 'landing'] });
  assert.deepEqual(both.surfaces.map((s) => s.id), ['opencard', 'landing']);
  resetEndPlugins();
});

test('多产物端：单元 id = 端id/产物id，产物目录分两层', () => {
  resetEndPlugins();
  registerEndPlugin({
    id: 'douyin',
    surfaces: [
      { id: 'opencard', label: '卡面', default: true },
      { id: 'landing', label: '落地页', default: true },
    ],
  });
  const root = fixtureRoot();
  fs.mkdirSync(path.join(root, 'clients/douyin'), { recursive: true });

  const config = normalizeConfig({
    app: { name: 'zayu-games' },
    targets: { douyin: { dir: 'clients/douyin' } },
  }, { rootDir: root });

  const units = selectUnits(config, ['douyin'], null);
  assert.deepEqual(units.map((u) => u.id), ['douyin/opencard', 'douyin/landing']);
  assert.deepEqual(units.map((u) => u.outDir), ['dist/douyin/opencard', 'dist/douyin/landing']);
  resetEndPlugins();
});

test('单产物端：单元 id = 端 id，产物目录 dist/<端>', () => {
  resetEndPlugins();
  registerEndPlugin({ id: 'bilibili', surfaces: [{ id: 'landing', label: '落地页' }] });
  const root = fixtureRoot();
  fs.mkdirSync(path.join(root, 'clients/bilibili'), { recursive: true });

  const config = normalizeConfig({
    app: { name: 'zayu-games' },
    targets: { bilibili: { dir: 'clients/bilibili', base: './' } },
  }, { rootDir: root });

  const units = selectUnits(config, ['bilibili'], null);
  assert.deepEqual(units.map((u) => u.id), ['bilibili']);
  assert.equal(units[0].outDir, 'dist/bilibili');
  resetEndPlugins();
});

test('端插件 gatesFor(surface) 决定单元门禁；target.gates 优先', () => {
  resetEndPlugins();
  registerEndPlugin({
    id: 'douyin',
    surfaces: [
      { id: 'opencard', label: '卡面', default: true },
      { id: 'landing', label: '落地页', default: true },
    ],
    gatesFor: (surface) => (surface.id === 'opencard' ? ['opencard-no-scroll'] : ['bom']),
  });
  const root = fixtureRoot();
  fs.mkdirSync(path.join(root, 'clients/douyin'), { recursive: true });

  const config = normalizeConfig({
    app: { name: 'x' },
    targets: { douyin: { dir: 'clients/douyin' } },
  }, { rootDir: root });

  const units = selectUnits(config, ['douyin'], null);
  assert.deepEqual(gatesForUnit(config, units[0]), ['opencard-no-scroll']);
  assert.deepEqual(gatesForUnit(config, units[1]), ['bom']);
  resetEndPlugins();
});

test('未注册的端走内置 web 语义：默认落地页、vite runner', () => {
  resetEndPlugins();
  const root = fixtureRoot();
  fs.mkdirSync(path.join(root, 'clients/web'), { recursive: true });
  const config = normalizeConfig({
    app: { name: 'x' },
    targets: { web: { dir: 'clients/web', base: '/' } },
  }, { rootDir: root });
  const units = selectUnits(config, ['web'], null);
  assert.deepEqual(units.map((u) => u.id), ['web']);
  assert.equal(units[0].runner, 'vite');
  assert.equal(units[0].base, '/');
});
