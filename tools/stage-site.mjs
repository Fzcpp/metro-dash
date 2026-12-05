import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Stage only the browser files into `site/`. Shared by local checks and the
 * lowpoly-game hub CI. Run `npm run build` first.
 */

const root = process.cwd();
const site = join(root, 'site');
const dist = join(root, 'dist');

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

copyFileSync(join(root, 'index.html'), join(site, 'index.html'));
copyFileSync(join(root, 'styles.css'), join(site, 'styles.css'));
copyFileSync(join(root, 'favicon.svg'), join(site, 'favicon.svg'));

const bundle = join(dist, 'game.js');
if (!existsSync(bundle)) throw new Error('dist/game.js missing; run npm run build first');
copyFileSync(bundle, join(site, 'game.js'));

const models = join(root, 'assets', 'models', 'generated');
if (!existsSync(models)) throw new Error('assets/models/generated missing; run npm run models first');
const glbs = readdirSync(models).filter(file => file.endsWith('.glb') && !file.startsWith('_'));
if (glbs.length < 6) throw new Error(`expected 6 model GLBs, found ${glbs.length}`);
const modelOut = join(site, 'assets', 'models', 'generated');
mkdirSync(modelOut, { recursive: true });
for (const file of glbs) copyFileSync(join(models, file), join(modelOut, file));

// GitHub Pages otherwise runs Jekyll and can drop unknown files.
writeFileSync(join(site, '.nojekyll'), '');

let bytes = ['index.html', 'styles.css', 'game.js', 'favicon.svg']
  .map(file => statSync(join(site, file)).size)
  .reduce((sum, size) => sum + size, 0);
for (const file of glbs) bytes += statSync(join(models, file)).size;

console.log(`site staged: ${(bytes / 1024 / 1024).toFixed(2)} MB (${bytes} bytes)`);
if (bytes > 8 * 1024 * 1024) throw new Error('staged site unexpectedly large');
