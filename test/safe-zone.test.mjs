/**
 * 卡面右下安全区门禁（opencard-safe-zone）回归测试。
 * 规则：兴趣卡最右侧、中部以下不得有元素（会被宿主头像 / 点赞遮挡）；落地页不受限。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { opencardSafeZoneGate } from '../src/gates/platform.mjs';
import douyin from '../plugins/douyin/src/index.mjs';

function makeUnit(sourceText, extraFiles = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-safe-zone-'));
  const srcDir = path.join(rootDir, 'opencard', 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'index.tsx'), sourceText, 'utf-8');
  for (const [name, text] of Object.entries(extraFiles)) {
    const file = path.join(srcDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf-8');
  }
  return {
    id: 'douyin/opencard',
    endId: 'douyin',
    target: { dirAbs: rootDir, dir: 'clients/douyin' },
    surface: { id: 'opencard', label: '卡面（Lynx widget）' },
    outDirAbs: path.join(rootDir, 'dist/douyin/opencard'),
  };
}

async function run(sourceText, extraFiles) {
  const unit = makeUnit(sourceText, extraFiles);
  return { unit, check: opencardSafeZoneGate.check(unit) };
}

test('空白卡面 / 只在安全区外放元素：通过', async () => {
  const { check } = await run([
    'export default function Index() {',
    '  return <View className="card"><Text>杂鱼五子棋</Text></View>;',
    '}',
  ].join('\n'));
  assert.match(await check, /无元素/);
});

test('显式标记 data-safe-zone="right-bottom"：判违规', async () => {
  const { check } = await run([
    'export default function Index() {',
    '  return <View className="card"><View data-safe-zone="right-bottom">点赞数</View></View>;',
    '}',
  ].join('\n'));
  await assert.rejects(check, /right-bottom/);
});

test('CSS 绝对定位在右下（right + bottom）：判违规', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="badge">赞</View>; }',
    { 'index.css': '.badge { position: absolute; right: 12px; bottom: 20px; }' },
  );
  await assert.rejects(check, /右下覆盖区/);
});

test('CSS 绝对定位在右下（right + top:60%）：判违规', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="badge">赞</View>; }',
    { 'index.css': '.badge { position: absolute; right: 16px; top: 60%; }' },
  );
  await assert.rejects(check, /右下覆盖区/);
});

test('JSX 内联 style 落在右下：判违规', async () => {
  const { check } = await run([
    'export default function Index() {',
    '  return <View style={{ position: "absolute", right: 8, bottom: 8 }}>❤</View>;',
    '}',
  ].join('\n'));
  await assert.rejects(check, /右下覆盖区/);
});

test('绝对定位在左上（top + left）：通过', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="badge">题号</View>; }',
    { 'index.css': '.badge { position: absolute; left: 8px; top: 8px; }' },
  );
  assert.match(await check, /无元素/);
});

test('绝对定位在左下（left + bottom）在右半带之外：通过', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="badge">水印</View>; }',
    { 'index.css': '.badge { position: absolute; left: 12px; bottom: 12px; }' },
  );
  assert.match(await check, /无元素/);
});

test('普通文档流元素（非 absolute）：通过', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="footer"><Text>开始游戏</Text></View>; }',
    { 'index.css': '.footer { padding: 12px; }' },
  );
  assert.match(await check, /无元素/);
});

test('抖音端：卡面启用安全区门禁，落地页不启用', () => {
  const opencardGates = douyin.gatesFor({ id: 'opencard' });
  const landingGates = douyin.gatesFor({ id: 'landing' });
  assert.ok(opencardGates.includes('opencard-safe-zone'));
  assert.ok(!landingGates.includes('opencard-safe-zone'));
});

test('class 命名约定（safe-zone-right-bottom）：判违规', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="safe-zone-right-bottom"><Text>赞</Text></View>; }',
  );
  await assert.rejects(check, /命名约定/);
});

test('非定位属性 border-right / padding-bottom 不误报', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="box">x</View>; }',
    { 'index.css': '.box { border-right: 1px solid #000; padding-bottom: 12px; margin-left: 8px; }' },
  );
  assert.match(await check, /无元素/);
});

test('绝对定位 right: calc(...) 贴底：判违规', async () => {
  const { check } = await run(
    'export default function Index() { return <View className="badge">x</View>; }',
    { 'index.css': '.badge { position: absolute; right: calc(10px); bottom: 8px; }' },
  );
  await assert.rejects(check, /右下覆盖区/);
});

test('产物目录里的产物同样被扫（源码之外）', async () => {
  const { unit } = await run(
    'export default function Index() { return <View className="ok" />; }',
  );
  fs.mkdirSync(unit.outDirAbs, { recursive: true });
  fs.writeFileSync(path.join(unit.outDirAbs, 'index.css'), '.badge { position: absolute; right: 8px; bottom: 8px; }');
  await assert.rejects(opencardSafeZoneGate.check(unit), /右下覆盖区/);
});
