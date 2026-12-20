// ─────────────────────────────────────────────
// ZenoBot · lib/optional-pkgs.js
// Optional feature packages ("install on demand") — keeps the bot light.
//
// Heavy, rarely used features (PowerPoint maker, movie catalogue, OCR, barcodes, text-effect logos) keep
// their CODE in the bot, but their npm PACKAGES are not installed with it. The first time someone uses such
// a command the bot answers "not installed — use .install <name>"; the owner installs it from chat.
//
//   • packages go to ./optional-packages/node_modules (own folder: a normal `npm install` never deletes them)
//   • nothing is loaded into RAM until the command is really used
//   • .uninstall <name> removes a package again (restart the bot to give the RAM back)
//   • the numbers below are rough estimates of the extra RAM while the feature runs
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { getPrefix } from '../core/settings.js';

export const OPTIONAL = {
  ppt: {
    title: 'PowerPoint maker', commands: ['.ppt'], ramMb: 60,
    packages: { pptxgenjs: '^3.12.0' },
  },
  movie: {
    title: 'Movie & series catalogue', commands: ['.movie', '.series'], ramMb: 90,
    packages: { 'moviebox-js-sdk': '^1.0.0', '@lzwme/m3u8-dl': '^1.10.0' },
  },
  ocr: {
    title: 'Offline text-from-image (OCR)', commands: ['.ocr', '.readtext'], ramMb: 250,
    packages: { 'tesseract.js': '^7.0.0' },
  },
  barcode: {
    title: 'Barcode maker', commands: ['.barcode'], ramMb: 25,
    packages: { 'bwip-js': '^4.11.4' },
  },
  textfx: {
    title: 'Text-effect logos (ephoto360)', commands: ['.textmaker', '.neon', '.glitch …'], ramMb: 40,
    packages: { mumaker: '^2.0.0' },
  },
};

const featureOf = (pkg) => Object.keys(OPTIONAL).find((k) => pkg in OPTIONAL[k].packages) || null;

const repoRoot = () => process.env.WRAITH_REPO_ROOT || process.cwd();
export const optionalDir = () => path.join(repoRoot(), 'optional-packages');

function prefix() { try { return getPrefix() || '.'; } catch { return '.'; } }

export class NotInstalledError extends Error {
  constructor(feature) {
    const f = OPTIONAL[feature];
    super(f
      ? `📦 *${f.title}* is not installed.\nUse \`${prefix()}install ${feature}\` to add it (uses about ${f.ramMb} MB of RAM while it runs).`
      : `📦 A required package is not installed. Use \`${prefix()}install\` to see what can be added.`);
    this.name = 'NotInstalledError';
    this.notInstalled = true;
    this.feature = feature;
  }
}

// ── finding a package ─────────────────────────────────────────────────────────────────────────
function pickExport(e) {
  if (typeof e === 'string') return e;
  if (Array.isArray(e)) { for (const x of e) { const r = pickExport(x); if (r) return r; } return null; }
  if (e && typeof e === 'object') {
    for (const k of ['import', 'node', 'default', 'require']) if (k in e) { const r = pickExport(e[k]); if (r) return r; }
  }
  return null;
}

function entryIn(nodeModules, pkg) {
  const dir = path.join(nodeModules, ...pkg.split('/'));
  let pj;
  try { pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return null; }
  let rel = pj.exports ? pickExport(pj.exports['.'] ?? pj.exports) : null;
  rel = rel || pj.module || pj.main || 'index.js';
  let file = path.resolve(dir, rel);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.js');
  if (!fs.existsSync(file) && fs.existsSync(`${file}.js`)) file = `${file}.js`;
  return fs.existsSync(file) ? file : null;
}

const optionalEntry = (pkg) => entryIn(path.join(optionalDir(), 'node_modules'), pkg);
const rootHas = (pkg) => fs.existsSync(path.join(repoRoot(), 'node_modules', ...pkg.split('/'), 'package.json'));

/** true when the package can be loaded (installed normally or into optional-packages/). */
export const isPkgInstalled = (pkg) => rootHas(pkg) || !!optionalEntry(pkg);
export const isInstalled = (feature) => !!OPTIONAL[feature] && Object.keys(OPTIONAL[feature].packages).every(isPkgInstalled);

/** Throws NotInstalledError (with the friendly text) unless the feature's main package is there. Cheap: loads nothing. */
export function assertInstalled(feature) {
  const f = OPTIONAL[feature];
  if (!f) return;
  const main = Object.keys(f.packages)[0];
  if (!isPkgInstalled(main)) throw new NotInstalledError(feature);
}

const cache = new Map();

/** Loads an optional package on first use. Returns the module namespace. */
export async function loadPackage(pkg, feature = featureOf(pkg)) {
  if (cache.has(pkg)) return cache.get(pkg);
  let mod;
  try {
    mod = await import(pkg);                                      // installed the normal way
  } catch (e) {
    const missing = (e?.code === 'ERR_MODULE_NOT_FOUND' || e?.code === 'MODULE_NOT_FOUND') && String(e?.message || '').includes(pkg);
    if (!missing) throw e;
    const entry = optionalEntry(pkg);
    if (!entry) throw new NotInstalledError(feature);
    mod = await import(pathToFileURL(entry).href);
  }
  cache.set(pkg, mod);
  return mod;
}

/** `import X from 'pkg'` semantics for modules that are CommonJS or ESM. */
export const pickDefault = (mod) => (mod && mod.default !== undefined ? mod.default : mod);

/** Same as loadPackage but returns null instead of throwing when the package is not there. */
export async function tryLoadPackage(pkg) {
  try { return await loadPackage(pkg); } catch (e) { if (e?.notInstalled) return null; throw e; }
}

// ── install / uninstall (npm, into optional-packages/) ───────────────────────────────────────
function runNpm(args, { timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const dir = optionalDir();
    fs.mkdirSync(dir, { recursive: true });
    const pj = path.join(dir, 'package.json');
    if (!fs.existsSync(pj)) fs.writeFileSync(pj, JSON.stringify({ name: 'zenobot-optional-packages', private: true, version: '1.0.0' }, null, 2));
    let out = '';
    const child = spawn('npm', args, {
      cwd: dir,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      // npm itself can use a lot of memory — cap it so it cannot push a small server out of RAM
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=160', npm_config_maxsockets: '2', npm_config_progress: 'false', npm_config_update_notifier: 'false' },
    });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} reject(new Error('npm timed out')); }, timeoutMs);
    const keep = (d) => { out = (out + d.toString()).slice(-4000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`npm is not available (${e.message})`)); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve(out) : reject(new Error(out.trim().split('\n').slice(-3).join(' ') || `npm exited ${code}`)); });
  });
}

let busy = false;
export const isBusy = () => busy;

export async function installFeature(feature) {
  const f = OPTIONAL[feature];
  if (!f) throw new Error('unknown feature');
  if (busy) throw new Error('another install is running — wait for it to finish');
  busy = true;
  try {
    const specs = Object.entries(f.packages).map(([n, v]) => `${n}@${v}`);
    await runNpm(['install', ...specs, '--no-audit', '--no-fund', '--no-package-lock', '--omit=dev', '--ignore-scripts', '--prefer-offline']);
    for (const p of Object.keys(f.packages)) cache.delete(p);
    if (!isInstalled(feature)) throw new Error('the packages were downloaded but cannot be found');
  } finally { busy = false; }
}

export async function uninstallFeature(feature) {
  const f = OPTIONAL[feature];
  if (!f) throw new Error('unknown feature');
  if (busy) throw new Error('another install is running — wait for it to finish');
  busy = true;
  try {
    await runNpm(['uninstall', ...Object.keys(f.packages), '--no-audit', '--no-fund', '--no-package-lock', '--ignore-scripts']);
    for (const p of Object.keys(f.packages)) cache.delete(p);
  } finally { busy = false; }
}
