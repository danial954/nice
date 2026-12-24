// Restores pwa/lips/vendor/ : MediaPipe tasks-vision 1.5.0 (Apache-2.0) from npm and the Vazirmatn font (OFL) from this repository.
// Usage:  node tools/lab/lip_lens/fetch_vendor.mjs
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), to = path.join(root, 'pwa/lips/vendor');
const tmp = mkdtempSync(path.join(tmpdir(), 'lips-vendor-'));
execSync('npm pack @mediapipe/tasks-vision@1.5.0 --silent', { cwd: tmp, stdio: 'inherit' });
execSync('tar -xzf mediapipe-tasks-vision-1.5.0.tgz', { cwd: tmp });
mkdirSync(to, { recursive: true });
for (const f of ['vision_bundle.mjs', 'wasm/vision_wasm_module_internal.js', 'wasm/vision_wasm_module_internal.wasm', 'LICENSE', 'NOTICE']) copyFileSync(path.join(tmp, 'package', f), path.join(to, path.basename(f)));
for (const w of ['regular', 'medium', 'bold']) copyFileSync(path.join(root, `core/designsystem/src/main/res/font/vazirmatn_${w}.ttf`), path.join(to, `vazirmatn_${w}.ttf`));
copyFileSync(path.join(root, 'core/designsystem/licenses/Vazirmatn-OFL.txt'), path.join(to, 'Vazirmatn-OFL.txt'));
rmSync(tmp, { recursive: true });
console.log('vendor files in', path.relative(root, to));
