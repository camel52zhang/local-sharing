// CI 专用：生成 tauri-plugin-updater 清单 latest.json（在 post-build 重命名产物之后、gh-release 之前调用）。
// 用法：node scripts/gen-latest-json.mjs --exe <重命名后的 exe 路径> [--sig <同名 .sig 路径>] --tag <显示版 tag 如 v26.12.24> --out <输出路径>
// 校验：src/version.ts 的 APP_VERSION（显示版 v26.09.07）与 package.json 的 version（内部 semver 26.9.7）
// 必须同源（同日恒等映射，set-version.mjs 同一次运行写入）；不一致直接报错退出
// ——历史上版本错配会导致 updater 的 semver 比较永不提示新版本。
// 私钥/签名相关：本脚本只消费 tauri build 生成的 .sig 文件（单行 base64），不接触私钥。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..'); // desktop/

// ---- 参数解析 ----
const args = process.argv.slice(2);
function argOf(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
const exePath = argOf('--exe');
let sigPath = argOf('--sig');
const tag = argOf('--tag');
const outPath = argOf('--out');

// 防御：拒绝静默取第一个/写错文件，以下情况直接报错退出：
// 1) 参数含未展开的 '*' / '?'（CI bash glob 无匹配时按字面传入）
// 2) --exe/--sig 重复出现
// 3) 出现未知或多余的裸位置参数（glob 展开出多个匹配时，--exe 后会跟多个路径）
const FLAGS = ['--exe', '--sig', '--tag', '--out'];
if (args.filter((a) => a === '--exe').length > 1 || args.filter((a) => a === '--sig').length > 1) {
  console.error('[gen-latest-json] --exe/--sig 参数重复出现，拒绝处理（可能 glob 展开出多个匹配）');
  process.exit(1);
}
for (let i = 0; i < args.length; i++) {
  if (FLAGS.includes(args[i])) { i++; continue; } // 跳过 flag 值
  console.error(`[gen-latest-json] 出现无法识别的多余参数「${args[i]}」，拒绝处理（--exe 应为 shell 展开后的唯一文件路径）`);
  process.exit(1);
}
for (const [name, v] of [['--exe', exePath], ['--sig', sigPath]]) {
  if (v && (v.includes('*') || v.includes('?'))) {
    console.error(`[gen-latest-json] ${name} 参数含未展开的通配符「${v}」，拒绝处理（glob 应由调用方 shell 展开为唯一文件）`);
    process.exit(1);
  }
}

for (const [name, v] of [['--exe', exePath], ['--tag', tag], ['--out', outPath]]) {
  if (!v) {
    console.error(`[gen-latest-json] 缺少必需参数 ${name}`);
    process.exit(1);
  }
}
if (!sigPath) sigPath = `${exePath}.sig`; // 默认同名 .sig

// ---- 同源校验：显示版（version.ts）↔ 内部 semver（package.json）----
const versionTs = fs.readFileSync(path.join(root, 'src', 'version.ts'), 'utf-8');
const m = versionTs.match(/APP_VERSION\s*=\s*'([^']+)'/);
if (!m) {
  console.error('[gen-latest-json] src/version.ts 中未找到 APP_VERSION（应由 set-version.mjs 在构建时写入）');
  process.exit(1);
}
const display = m[1]; // v26.09.07
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
const semver = pkg.version; // 26.9.7

const displayNums = display.replace(/^v/, '').split('.').map((n) => parseInt(n, 10));
const semverNums = semver.split('.').map((n) => parseInt(n, 10));
const sameSource =
  displayNums.length === semverNums.length &&
  displayNums.every((n, i) => n === semverNums[i]);
if (!sameSource) {
  console.error(
    `[gen-latest-json] 版本不同源，拒绝生成清单：version.ts=${display} <-> package.json=${semver}\n` +
      '（两者必须由同一次 set-version.mjs 写入，错配会导致 updater 永不提示新版本）',
  );
  process.exit(1);
}
if (tag !== display) {
  console.warn(`[gen-latest-json] 警告：--tag=${tag} 与 version.ts 显示版 ${display} 不一致，请确认 tag 无误`);
}

// ---- 产物与签名 ----
if (!fs.existsSync(exePath)) {
  console.error('[gen-latest-json] exe 不存在：', exePath);
  process.exit(1);
}
if (!fs.existsSync(sigPath)) {
  console.error('[gen-latest-json] .sig 不存在：', sigPath, '（需 createUpdaterArtifacts=true 且构建时提供 TAURI_SIGNING_PRIVATE_KEY）');
  process.exit(1);
}
const signature = fs.readFileSync(sigPath, 'utf-8').trim();
if (!signature || signature.includes('\n')) {
  console.error('[gen-latest-json] .sig 内容异常（应为单行 base64）：', sigPath);
  process.exit(1);
}

// ---- 生成 latest.json ----
const manifest = {
  version: semver,
  notes: `Release ${tag}`,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/camel52zhang/local-sharing/releases/download/${tag}/${path.basename(exePath)}`,
    },
  },
};
fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(path.resolve(outPath), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
console.log(`[gen-latest-json] 已生成 ${path.resolve(outPath)}（version=${semver}, tag=${tag}, exe=${path.basename(exePath)}）`);
