import { copyDir, ensureDir, removeDir } from '../utils/fs.mjs';

/** 静态端：直接把客户端目录原样拷进产物目录（无打包，适合纯静态落地页） */
export default {
  id: 'static',

  async build(target) {
    await removeDir(target.outDirAbs);
    await ensureDir(target.outDirAbs);
    const sourceDir = target.dirAbs ?? target.target?.dirAbs;
    if (!sourceDir) throw new Error(`static runner 缺少源目录（${target.id}）`);
    await copyDir(sourceDir, target.outDirAbs, target.outDirAbs);
    return { outDir: target.outDirAbs, runner: 'static' };
  },
};
