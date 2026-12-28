import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.html', '.htm', '.css', '.json', '.txt', '.md', '.log',
  '.xml', '.svg', '.map',
]);

export async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

export async function removeDir(dir) {
  await fs.rm(dir, { recursive: true, force: true });
}

export async function walkFiles(dir, predicate = () => true) {
  const files = [];

  async function visit(current) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile() && predicate(full)) files.push(full);
    }
  }

  if (existsSync(dir)) await visit(dir);
  return files.sort();
}

export function isTextFile(file) {
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

export async function copyDir(from, to, skipAbs = null) {
  await ensureDir(to);
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (skipAbs && path.resolve(source) === path.resolve(skipAbs)) continue;
    if (entry.isDirectory()) await copyDir(source, target, skipAbs);
    else if (entry.isFile()) {
      await ensureDir(path.dirname(target));
      await fs.copyFile(source, target);
    }
  }
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
