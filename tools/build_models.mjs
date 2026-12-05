import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Rebuild the committed GLBs from the forma sources. This is intentionally
 * separate from `npm run build`: CI and normal game builds use the committed
 * GLBs and do not need the global forma tool.
 */

const ROOT = process.cwd();
const SRC = join(ROOT, 'assets', 'models', 'src');
const OUT = join(ROOT, 'assets', 'models', 'generated');
const FORMA = process.platform === 'win32' ? 'forma.cmd' : 'forma';

const models = [
  ['metro_runner.forma', 'metro_runner.glb'],
  ['metro_barrier.forma', 'metro_barrier.glb'],
  ['metro_overhead.forma', 'metro_overhead.glb'],
  ['metro_train.forma', 'metro_train.glb'],
  ['metro_train_ramp.forma', 'metro_train_ramp.glb'],
  ['metro_coin.forma', 'metro_coin.glb'],
  ['metro_powerups.forma', 'metro_powerups.glb'],
];

mkdirSync(OUT, { recursive: true });

for (const [source, output] of models) {
  const src = join(SRC, source);
  if (!existsSync(src)) throw new Error(`missing forma source: ${source}`);
  console.log(`\n▶ ${source} → ${output}`);
  const result = spawnSync(FORMA, ['eval', '--scene', '--strict', '--out', join(OUT, output), src], {
    stdio: 'inherit',
    cwd: ROOT,
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`forma failed for ${source} (exit ${result.status})`);
}

console.log('\n✓ model GLBs rebuilt');
