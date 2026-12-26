// ─────────────────────────────────────────────
// Zenobyza · scripts/install-ffmpeg.js
// Makes ffmpeg/ffprobe available automatically after `npm install` / `npm start`
// (wired via the postinstall + prestart hooks), so a plain `git pull` → `npm start`
// on a fresh device just works — including Termux/Android where the static
// ffmpeg packages ship no build.
//
// Behaviour (idempotent, never throws):
//   1. ffmpeg already callable            → nothing to do
//   2. Termux / Android                    → `pkg install -y ffmpeg ffprobe`
//   3. Linux root with apt                 → `apt-get install -y ffmpeg`
//   4. otherwise (linux/macOS/win server)  → `npm i --no-save ffmpeg-static ffprobe-static`
// Manual run: node scripts/install-ffmpeg.js
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const say = (m) => console.log(`[install-ffmpeg] ${m}`);

function ffmpegWorks(bin = 'ffmpeg') {
  try {
    return spawnSync(bin, ['-version'], { timeout: 4000 }).status === 0;
  } catch { return false; }
}

const isTermux = (() => {
  if (String(process.env.PREFIX || process.env.SHELL || '').includes('com.termux')) return true;
  try { return process.platform === 'android' || fs.existsSync('/data/data/com.termux'); } catch { return false; }
})();

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', timeout: 10 * 60_000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' }, ...opts });
  return r.status === 0;
}

function main() {
  if (ffmpegWorks()) return say('ffmpeg already installed — nothing to do.');
  try { say('ffmpeg not found — installing…'); } catch {}

  if (isTermux) {
    say('Termux detected → pkg install -y ffmpeg ffprobe');
    if (run('pkg', ['install', '-y', 'ffmpeg', 'ffprobe']) && ffmpegWorks()) return say('✅ ffmpeg installed via pkg.');
    return say('⚠️ Could not install automatically. Run manually: `pkg install ffmpeg -y` then restart the bot.');
  }

  if (process.platform === 'linux' && (typeof process.getuid !== 'function' || process.getuid() === 0)) {
    say('Linux root → apt-get install -y ffmpeg');
    if (run('apt-get', ['update']) && run('apt-get', ['install', '-y', 'ffmpeg']) && ffmpegWorks()) return say('✅ ffmpeg installed via apt.');
    say('apt install failed — trying the npm static build instead…');
  }

  say('Server/other platform → npm i --no-save ffmpeg-static ffprobe-static');
  try {
    if (run('npm', ['install', '--no-save', 'ffmpeg-static', 'ffprobe-static'], { cwd: ROOT }) && ffmpegWorks()) {
      return say('✅ ffmpeg available through the npm static build.');
    }
  } catch (e) { say('npm install failed:', e?.message); }
  return say('⚠️ ffmpeg could not be installed automatically. Install it manually, then restart the bot (npm start auto-retries).');
}

main();
