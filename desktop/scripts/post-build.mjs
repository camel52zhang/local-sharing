// CI/本地共用：构建后把 Tauri NSIS 产物重命名为外部显示版命名
// local-sharing_vYY.MM.DD_x64-setup.exe（北京时间补零，与 set-version.mjs 同源）。
// exe 内部是 Cargo semver（26.9.7），产物名用显示版（v26.09.07），二者同源恒等映射。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '..'); // desktop/

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const [y, m, d] = parts.split('-');
const display = `v${y.slice(2)}.${m}.${d}`;

const nsisDir = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
if (!fs.existsSync(nsisDir)) {
  console.error('[post-build] nsis 目录不存在：', nsisDir);
  process.exit(1);
}

// 按 package.json 的内部 semver（set-version.mjs 在本次构建开头写入）精确匹配产物。
// 不做 find-first 扫描：本地 target 目录可能有历史残留（如 0.1.3 旧模板产物），
// 按目录序 find-first 会抓到陈旧二进制冒充新版本。
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
const built = `local-sharing_${pkg.version}_x64-setup.exe`;
const builtPath = path.join(nsisDir, built);
if (!fs.existsSync(builtPath)) {
  console.error(
    `[post-build] 未找到本次构建的 NSIS 产物 ${built}\n` +
      `（应与 package.json version=${pkg.version} 严格一致；若不存在请确认 set-version.mjs 与 tauri build 使用了同一份版本号）`,
  );
  process.exit(1);
}

function renameOverStale(fromName, toName) {
  const from = path.join(nsisDir, fromName);
  const to = path.join(nsisDir, toName);
  // 目标名已被旧产物占用（如上一次同日构建的残留）时先删除，避免 rename 失败/覆盖歧义
  if (fs.existsSync(to)) {
    fs.rmSync(to);
    console.log(`[post-build] 已删除占位旧目标 ${toName}`);
  }
  fs.renameSync(from, to);
}

const newName = `local-sharing_${display}_x64-setup.exe`;
renameOverStale(built, newName);
console.log(`[post-build] ${built} -> ${newName}（size=${fs.statSync(path.join(nsisDir, newName)).size} 字节，内部 ${pkg.version} 同源映射）`);

// updater 签名文件（createUpdaterArtifacts=true + TAURI_SIGNING_PRIVATE_KEY 时由 tauri build 生成）
// 与 exe 同步重命名；本地无签名 key 的构建没有 .sig，警告但不失败
const builtSig = `${built}.sig`;
if (fs.existsSync(path.join(nsisDir, builtSig))) {
  const newSigName = `${newName}.sig`;
  renameOverStale(builtSig, newSigName);
  console.log(`[post-build] ${builtSig} -> ${newSigName}（size=${fs.statSync(path.join(nsisDir, newSigName)).size} 字节）`);
} else {
  console.warn(`[post-build] 警告: 未找到 ${builtSig}（本地无签名 key 的构建场景，跳过重命名）`);
}
