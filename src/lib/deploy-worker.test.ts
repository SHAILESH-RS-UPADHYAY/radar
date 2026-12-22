// The deploy's worker step, taken from the workflow and run in bash with a made-up pm2: the old radar-scout goes, one
// worker runs, and a rollback to a commit from before the rename gets radar-scout back.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8').replace(/\r/g, '');
const steps = /^ {12}restart_worker\(\) \{[\s\S]*?^ {12}\}\n[\s\S]*?^ {12}check_worker\(\) \{[\s\S]*?^ {12}\}\n/m.exec(
  workflow,
)![0];
const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' }).stdout?.trim() === 'ok';

/** Runs the step with these pm2 apps up, on a checkout whose ecosystem names `app` (null: its worker fails the check). */
function deploy(up: string[], app: string | null, fails = '') {
  const { stdout, stderr, status } = spawnSync('bash', ['-s'], {
    encoding: 'utf8',
    input: `set -euo pipefail
up=" ${up.join(' ')} "
saved=""
pm2() {
  case "$1" in
    describe) case "$up" in *" $2 "*) echo "status online" ;; *) return 1 ;; esac ;;
    delete) ${fails === 'delete' ? 'return 1' : ''}
      up="\${up/ $2 / }" ;;
    start) ${fails === 'start' ? 'return 1' : 'up="$up$4 "'} ;;
    save) saved="$up" ;;
  esac
}
node() { if [ "$1" = -p ]; then echo "${app}"; else ${app ? 'return 0' : 'return 1'}; fi; }
${steps}
restart_worker
check_worker
echo "saved:" $saved
`,
  });
  expect([status, stderr]).toEqual([0, '']);
  return stdout.trim().split('\n');
}

it.skipIf(!bash)('swaps radar-scout for radar-recon once, and restarts radar-recon after that', () => {
  const first = deploy(['radar', 'radar-scout'], 'radar-recon');
  expect(first).toEqual(['worker: radar-scout deleted', 'worker: radar-recon is online', 'saved: radar radar-recon']);
  const next = deploy(['radar', 'radar-recon'], 'radar-recon');
  expect(next).toEqual(['worker: radar-recon deleted', 'worker: radar-recon is online', 'saved: radar radar-recon']);
  expect(deploy(['radar'], 'radar-recon').at(-1)).toBe('saved: radar radar-recon');
});

it.skipIf(!bash)('brings radar-scout back when a rollback lands before the rename', () => {
  const out = deploy(['radar', 'radar-recon'], 'radar-scout');
  expect(out).toEqual(['worker: radar-recon deleted', 'worker: radar-scout is online', 'saved: radar radar-scout']);
});

it.skipIf(!bash)('warns, and lets the deploy go on, when the worker cannot run', () => {
  expect(deploy(['radar', 'radar-scout'], null).join('\n')).toMatch(/::warning::no worker started[\s\S]*saved: radar$/);
  expect(deploy(['radar'], 'radar-recon', 'start').join('\n')).toMatch(/did not start[\s\S]*is not online/);
});

it.skipIf(!bash)('starts no second worker beside one that could not be deleted', () => {
  const out = deploy(['radar', 'radar-scout'], 'radar-recon', 'delete').join('\n');
  expect(out).toMatch(/radar-scout could not be deleted[\s\S]*radar-recon is not online/);
});

it('uses the new name in the ecosystem file', () => {
  expect(readFileSync('ecosystem.config.js', 'utf8')).toContain("name: 'radar-recon'");
});
