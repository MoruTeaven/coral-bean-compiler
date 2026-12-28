/**
 * 产物门禁回归测试（node:test，零依赖）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runGates } from '../src/gates/index.mjs';

function tempDist(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coral-bean-dist-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return dir;
}

const ctx = { config: { core: { alias: '@moruteaven/zayu-core' } } };

test('干净产物：全部门禁通过', async () => {
  const outDirAbs = tempDist({ 'index.html': '<html></html>', 'assets/app.js': 'console.log(1)' });
  const results = await runGates({ outDirAbs, id: 'web' }, ctx, ['no-core-leak', 'env-leak', 'bom']);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
});

test('bom：文本产物带 UTF-8 BOM 时失败', async () => {
  const outDirAbs = tempDist({ 'app.js': Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x')]) });
  const results = await runGates({ outDirAbs, id: 'web' }, ctx, ['bom']);
  assert.equal(results[0].ok, false);
  assert.match(results[0].detail, /BOM/);
});

test('env-leak：敏感环境变量的值出现在产物里时失败', async () => {
  const secretValue = 'super-secret-value-xyz-890';
  process.env.CORAL_TEST_SECRET_KEY = secretValue;
  try {
    const outDirAbs = tempDist({ 'app.js': `const k = "${secretValue}";` });
    const results = await runGates({ outDirAbs, id: 'web' }, ctx, ['env-leak']);
    assert.equal(results[0].ok, false);
    assert.match(results[0].detail, /环境变量泄漏/);
  } finally {
    delete process.env.CORAL_TEST_SECRET_KEY;
  }
});

test('no-core-leak：未解析的 core alias 出现在产物里时失败', async () => {
  const outDirAbs = tempDist({ 'app.js': "import '@moruteaven/zayu-core';" });
  const results = await runGates({ outDirAbs, id: 'web' }, ctx, ['no-core-leak']);
  assert.equal(results[0].ok, false);
  assert.match(results[0].detail, /core 源码泄漏/);
});

test('未知门禁：明确失败并列出可用门禁', async () => {
  const outDirAbs = tempDist({ 'a.js': '' });
  const results = await runGates({ outDirAbs, id: 'web' }, ctx, ['nope']);
  assert.equal(results[0].ok, false);
  assert.match(results[0].detail, /未知门禁：nope/);
  assert.match(results[0].detail, /no-core-leak/);
});

test('target.gates 覆盖全局门禁', async () => {
  const outDirAbs = tempDist({ 'a.js': '' });
  const results = await runGates({ outDirAbs, id: 'web', gates: ['bom'] }, ctx, ['no-core-leak', 'env-leak', 'bom']);
  assert.deepEqual(results.map((r) => r.id), ['bom']);
});
