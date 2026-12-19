// `npm run dev` : lance `astro dev` avec le bon thème (docs/themes.md, section Développement).
// Résolution du thème : 1) ALIRE_THEME si défini ; 2) la branche git `themes/<id>` si `src/themes/<id>/` existe ; 3) 00-base.
// Hôte : IP Tailscale (100.64.0.0/10) si présente, sinon localhost. Port : PORT ou 4400 (4321–4324 restent aux e2e, déplaçables par E2E_PORT).
// Les arguments après `--` sont passés à `astro dev`. Aucune dépendance.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_THEME = '00-base';
const THEME_ID_RE = /^\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Branche git courante, ou '' hors dépôt git. */
function currentBranch() {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** Première IPv4 d'une interface dans 100.64.0.0/10 (Tailscale), ou null. */
function tailscaleIp() {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      const [o1, o2] = a.address.split('.').map(Number);
      if (o1 === 100 && o2 >= 64 && o2 <= 127) return a.address;
    }
  }
  return null;
}

/** Thème choisi et sa source : 'ALIRE_THEME' | 'branche' | 'défaut'. */
function resolveTheme(env) {
  const explicit = env.ALIRE_THEME ?? '';
  if (explicit !== '') return { id: explicit, source: 'ALIRE_THEME' };
  const branch = currentBranch();
  const m = /^themes\/(.+)$/.exec(branch);
  if (m && THEME_ID_RE.test(m[1]) && existsSync(join(root, 'src', 'themes', m[1]))) {
    return { id: m[1], source: 'branche' };
  }
  return { id: DEFAULT_THEME, source: 'défaut' };
}

// Arguments : tout ce qui suit `--` (npm peut ou non le laisser passer).
let passthrough = process.argv.slice(2);
if (passthrough[0] === '--') passthrough = passthrough.slice(1);

const env = { ...process.env };
const { id, source } = resolveTheme(env);
env.ALIRE_THEME = id;
const demo = env.ALIRE_DEMO === '1';

const astroArgs = ['dev'];
const hasFlag = (name) => passthrough.some((a) => a === name || a.startsWith(`${name}=`));
const host = hasFlag('--host') ? null : (tailscaleIp() ?? 'localhost');
const port = env.PORT && env.PORT !== '' ? env.PORT : '4400';
if (host !== null) astroArgs.push('--host', host);
if (!hasFlag('--port')) astroArgs.push('--port', port);
astroArgs.push(...passthrough);

const shownHost = host ?? '(--host fourni)';
const shownPort = hasFlag('--port') ? '(--port fourni)' : port;
console.log(`[dev] thème ${id} (${source})${demo ? ' · démo' : ''} → http://${shownHost}:${shownPort}/`);
console.log('[dev] arrêter : npm run dev:stop · logs : npm run dev:logs');

const astroBin = join(root, 'node_modules', '.bin', 'astro');
const child = spawn(astroBin, astroArgs, { cwd: root, env, stdio: 'inherit' });

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
