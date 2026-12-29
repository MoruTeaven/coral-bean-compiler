/**
 * CLI 行为回归测试：退出码、filter、Vite 从用户项目解析（node:test，零依赖）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'coral-bean.mjs');

function tempProject(configSource, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coral-bean-cli-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }), 'utf-8');
  fs.writeFileSync(path.join(dir, 'build.config.mjs'), configSource, 'utf-8');
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf-8');
  }
  return dir;
}

function run(args, cwd) {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf-8' });
  return { code: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('static runner 构建成功返回 0；未装 vite 的 vite target 失败返回非 0', () => {
  const dir = tempProject(
    "export default { app: { name: 'x' }, targets: { s: { dir: 'clients/s', runner: 'static' }, v: { dir: 'clients/v' } } };",
    { 'clients/s/index.html': '<html></html>', 'clients/v/index.html': '<html></html>' },
  );
  try {
  const ok = run(['build', 's'], dir);
  assert.equal(ok.code, 0, ok.out);
  assert.ok(fs.existsSync(path.join(dir, 'dist', 's', 'index.html')));

  const fail = run(['build', 'v'], dir);
  assert.notEqual(fail.code, 0, fail.out);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'dist', 'build-manifest.json'), 'utf-8'));
  assert.equal(manifest.targets[0].ok, false);
  } finally {
    removeDir(dir);
  }
});

test('verify：通过返回 0；门禁失败返回 3；未构建返回 3', () => {
  const dir = tempProject(
    "export default { app: { name: 'x' }, targets: { s: { dir: 'clients/s', runner: 'static', gates: ['bom'] } } };",
    { 'clients/s/index.html': '<html></html>' },
  );
  try {
  assert.equal(run(['verify', 's'], dir).code, 3);
  assert.equal(run(['build', 's'], dir).code, 0);
  assert.equal(run(['verify', 's'], dir).code, 0);

  fs.writeFileSync(path.join(dir, 'dist', 's', 'a.js'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x')]));
  assert.equal(run(['verify', 's'], dir).code, 3);
  } finally {
    removeDir(dir);
  }
});

test('--filter 在 verify / clean 生效', () => {
  const dir = tempProject(
    "export default { app: { name: 'x' }, targets: { alpha: { dir: 'clients/a', runner: 'static' }, beta: { dir: 'clients/b', runner: 'static' } } };",
    { 'clients/a/index.html': '<html></html>', 'clients/b/index.html': '<html></html>' },
  );
  try {
  assert.equal(run(['build'], dir).code, 0);
  assert.ok(fs.existsSync(path.join(dir, 'dist', 'alpha', 'index.html')), 'alpha 应先构建成功');
  const verify = run(['verify', '--filter', 'alpha'], dir);
  assert.equal(verify.code, 0, verify.out);
  assert.match(verify.out, /alpha/);
  assert.doesNotMatch(verify.out, /beta/);

  const clean = run(['clean', '--filter', 'beta'], dir);
  assert.equal(clean.code, 0, clean.out);
  assert.ok(fs.existsSync(path.join(dir, 'dist', 'alpha', 'index.html')));
  assert.ok(!fs.existsSync(path.join(dir, 'dist', 'beta')));
  } finally {
    removeDir(dir);
  }
});

test('loadVite 从项目目录解析（编译器自身位置没有 vite）', async () => {
  const dir = tempProject("export default null;", {
    'node_modules/vite/package.json': JSON.stringify({ name: 'vite', type: 'module', exports: { '.': './index.js' } }),
    'node_modules/vite/index.js': 'export const version = "test-vite"; export async function build() { return { output: [] }; }\n',
  });
  const empty = tempProject('export default null;');
  try {
    const { loadVite } = await import('../src/runners/vite.mjs');
    const vite = await loadVite(dir);
    assert.equal(vite.version, 'test-vite');
    await assert.rejects(() => loadVite(empty), /找不到 vite/);
  } finally {
    removeDir(dir);
    removeDir(empty);
  }
});
