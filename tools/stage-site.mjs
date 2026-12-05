import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 只把浏览器运行时文件放进 site/。总站 CI 和本地预览共用这份脚本。
 * 运行前先执行 `npm run build` 生成 dist/game.js。
 */

const root = process.cwd();
const site = join(root, 'site');
const dist = join(root, 'dist');

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

copyFileSync(join(root, 'index.html'), join(site, 'index.html'));
copyFileSync(join(root, 'styles.css'), join(site, 'styles.css'));

const bundle = join(dist, 'game.js');
if (!existsSync(bundle)) throw new Error('dist/game.js missing; run npm run build first');
copyFileSync(bundle, join(site, 'game.js'));

// GitHub Pages 会跑 Jekyll，加个标记跳过。
writeFileSync(join(site, '.nojekyll'), '');

const bytes = ['index.html', 'styles.css', 'game.js']
  .map((file) => statSync(join(site, file)).size)
  .reduce((sum, size) => sum + size, 0);

console.log(`site staged: ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`);
if (bytes > 8 * 1024 * 1024) throw new Error('staged site unexpectedly large');
