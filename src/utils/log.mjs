const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

const wrap = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : String(text));

export const colors = {
  dim: wrap(2),
  bold: wrap(1),
  red: wrap(31),
  green: wrap(32),
  yellow: wrap(33),
  cyan: wrap(36),
};

export const log = {
  step(message) {
    console.log(colors.cyan(`▸ ${message}`));
  },
  info(message) {
    console.log(`  ${message}`);
  },
  success(message) {
    console.log(colors.green(`✓ ${message}`));
  },
  warn(message) {
    console.warn(colors.yellow(`! ${message}`));
  },
  error(message) {
    console.error(colors.red(`✗ ${message}`));
  },
  dim(message) {
    console.log(colors.dim(`  ${message}`));
  },
};

export function banner(title, subtitle) {
  console.log('');
  console.log(`${colors.bold(`珊瑚豆编译器 · ${title}`)}${subtitle ? colors.dim(`  ${subtitle}`) : ''}`);
  console.log('');
}
