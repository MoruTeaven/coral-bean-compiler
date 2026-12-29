/**
 * 平台门禁「真实产物」验证（可选集成测试）。
 *
 * 前面的门禁单测用的是手写的小产物，验证的是规则分支。这里换成真实 Vite 构建出的产物，
 * 确认规则在真实产物上同样成立——也就是「真实产物」和「手写产物」之间不会出现规则漂移。
 *
 * 依赖：本机装有 Vite（peerDependencies 是可选依赖，没装时整组跳过，不阻塞 `node --test`）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGates } from '../src/gates/index.mjs';
import { loadVite } from '../src/runners/vite.mjs';

// 从测试文件自身位置解析 Vite（而不是 cwd）：测试被从任意目录调用时都能找到项目依赖。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let vite = null;
try {
  vite = await loadVite(repoRoot);
} catch {
  vite = null;
}

// 没装 Vite（可选 peer）时整组跳过，不阻塞零依赖的 `node --test`。
const maybe = vite ? test : test.skip;

/** 真实 Vite 构建一个最小 SPA，返回产物目录 */
async function buildRealOutput(mainSource, { base = './', target = 'es2017' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coral-real-artifact-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'probe', version: '0.0.0', type: 'module' }), 'utf-8');
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><body><div id="app"></div><script type="module" src="./src/main.js"></script></body></html>', 'utf-8');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'main.js'), mainSource, 'utf-8');

  const outDirAbs = path.join(root, 'dist');
  await vite.build({
    root,
    base,
    configFile: false,
    publicDir: path.join(root, 'public'),
    build: { outDir: outDirAbs, emptyOutDir: false, target },
    logLevel: 'silent',
  });
  return { root, outDirAbs };
}

function unitFor(endId, outDirAbs, extra = {}) {
  return {
    id: endId,
    endId,
    target: { dirAbs: path.dirname(outDirAbs), dir: `clients/${endId}`, base: './', build: { target: 'es2017' }, ...extra },
    surface: { id: 'landing', label: '落地页' },
    outDirAbs,
    base: './',
    ...extra,
  };
}

maybe('真实 Vite 产物：base ./ 产出相对路径，toy 全部门禁通过', async () => {
  const { root, outDirAbs } = await buildRealOutput('document.getElementById("app").textContent = "hi";');
  try {
    const unit = unitFor('bilibili', outDirAbs);
    for (const id of ['toy-entry-html', 'toy-file-count', 'toy-allowed-files', 'toy-relative-base']) {
      const r = await runGates(unit, { config: {} }, [id]);
      assert.equal(r[0].ok, true, `${id}: ${r[0].detail}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

maybe('真实 Vite 产物：ES2017 目标真的降级（?? / ?. 被转译），xhs-es2017 通过', async () => {
  const { root, outDirAbs } = await buildRealOutput(
    'const x = window.foo ?? "fallback"; const y = x?.bar; console.log(x, y);',
    { target: 'es2017' },
  );
  try {
    const unit = unitFor('xhs', outDirAbs, { target: { dirAbs: path.dirname(outDirAbs), dir: 'clients/xhs', base: './', build: { target: 'es2017' } } });
    const r = await runGates(unit, { config: {} }, ['xhs-es2017']);
    assert.equal(r[0].ok, true, r[0].detail);

    // 真实降级：ES2017 产物里不应残留 ES2020 的 ?? / ?.
    const jsFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.js$/i.test(entry.name)) jsFiles.push(full);
      }
    };
    walk(outDirAbs);
    const code = jsFiles.map((f) => fs.readFileSync(f, 'utf-8')).join('\n');
    assert.ok(!/\?\?/.test(code), '产物仍含 ??（es2017 未生效）');
    assert.ok(!/\?\./.test(code), '产物仍含 ?.（es2017 未生效）');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

maybe('真实 Vite 产物：xhs 全部门禁通过（白名单 / 包体 / 无内联脚本 / es2017）', async () => {
  const { root, outDirAbs } = await buildRealOutput('document.getElementById("app").textContent = "hi";');
  try {
    const unit = unitFor('xhs', outDirAbs);
    for (const id of ['xhs-allowed-files', 'xhs-bundle', 'xhs-no-inline-script', 'xhs-es2017']) {
      const r = await runGates(unit, { config: {} }, [id]);
      assert.equal(r[0].ok, true, `${id}: ${r[0].detail}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

maybe('真实 Vite 产物：抖音卡面三道门禁通过（no-scroll / components / safe-zone）', async () => {
  const { root, outDirAbs } = await buildRealOutput('document.getElementById("app").textContent = "hi";');
  try {
    const unit = unitFor('douyin', outDirAbs, {
      surface: { id: 'opencard', label: '卡面（Lynx widget）' },
    });
    for (const id of ['opencard-no-scroll', 'opencard-components', 'opencard-safe-zone']) {
      const r = await runGates(unit, { config: {} }, [id]);
      assert.equal(r[0].ok, true, `${id}: ${r[0].detail}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

maybe('真实 Vite 产物：base ./ 与 base / 的产物路径差异能被 toy-relative-base 识别', async () => {
  const rel = await buildRealOutput('console.log(1);', { base: './' });
  const abs = await buildRealOutput('console.log(1);', { base: '/' });
  try {
    const relHtml = fs.readFileSync(path.join(rel.outDirAbs, 'index.html'), 'utf-8');
    const absHtml = fs.readFileSync(path.join(abs.outDirAbs, 'index.html'), 'utf-8');
    assert.match(relHtml, /src="\.\/assets\//);
    assert.match(absHtml, /src="\/assets\//);

    const relUnit = unitFor('bilibili', rel.outDirAbs);
    const absUnit = unitFor('bilibili', abs.outDirAbs);
    const ok = await runGates(relUnit, { config: {} }, ['toy-relative-base']);
    const bad = await runGates(absUnit, { config: {} }, ['toy-relative-base']);
    assert.equal(ok[0].ok, true, ok[0].detail);
    assert.equal(bad[0].ok, false, bad[0].detail);
  } finally {
    fs.rmSync(rel.root, { recursive: true, force: true });
    fs.rmSync(abs.root, { recursive: true, force: true });
  }
});
