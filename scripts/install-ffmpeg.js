// ─────────────────────────────────────────────
// Zenobyza · scripts/install-ffmpeg.js
// Makes ffmpeg/ffprobe available automatically after `npm install` / `npm start`
// and at every bot boot (start.js imports this), so a plain
// `git pull` → `bash zenobot.sh` / `npm start` just works — including
// Termux/Android where the static ffmpeg packages ship no build.
//
// Behaviour (idempotent, never throws):
//   1. ffmpeg already callable            → nothing to do
//   2. Termux / Android                    → `pkg install -y ffmpeg`
//      (Termux has NO separate ffprobe package — ffprobe ships inside ffmpeg;
//       asking for it makes apt fail the whole install)
//   3. Linux root with apt                 → `apt-get install -y ffmpeg`
//   4. otherwise (linux/macOS/win server)  → `npm i --no-save ffmpeg-static ffprobe-static`
// After a successful fresh install the process exits with code 23 so the
// launcher/PM2/worker respawns the bot and the new ffmpeg is picked up instantly.
// Manual run: node scripts/install-ffmpeg.js
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const say = (m) => console.log(`[install-ffmpeg] ${m}`);
const RESTART_CODE = 23;

function ffmpegWorks(bin = 'ffmpeg') {
  try {
    return spawnSync(bin, ['-version'], { timeout: 4000 }).status === 0;
  } catch { return false; }
}

/** Detects the Termux "installed but broken" state: `CANNOT LINK EXECUTABLE "ffmpeg": library "libssl.so.4" not found`. */
function missingSharedLib() {
  try {
    const r = spawnSync('ffmpeg', ['-version'], { timeout: 4000, encoding: 'utf8' });
    const out = `${r.stderr || ''}${r.stdout || ''}`;
    const m = /CANNOT LINK EXECUTABLE "ffmpeg": library "([^"]+)" not found/i.exec(out);
    return m ? m[1] : null;
  } catch { return null; }
}

const isTermux = (() => {
  if (String(process.env.PREFIX || process.env.SHELL || '').includes('com.termux')) return true;
  try { return process.platform === 'android' || fs.existsSync('/data/data/com.termux'); } catch { return false; }
})();

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', timeout: 15 * 60_000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' }, ...opts });
  return r.status === 0;
}

const CONF = '-o', CONFVAL = 'Dpkg::Options::=--force-confnew';   // never stop for conffile prompts (tmux has no tty)

function main() {
  if (process.env.ZENO_NO_FFINSTALL === '1') return say('disabled (ZENO_NO_FFINSTALL=1) — skipped.');
  if (ffmpegWorks()) return say('ffmpeg already installed — nothing to do.');
  say('ffmpeg not found — installing…');

  let ok = false;
  if (isTermux) {
    // ffmpeg present but its libs are stale (e.g. libssl.so.4 not found after partial
    // upgrades / mixed mirrors) → a full pkg upgrade fixes the dependency tree.
    const lib = missingSharedLib();
    if (lib && !process.env.ZENO_NO_PKGUPGRADE) {
      say(`ffmpeg exists but is broken (missing ${lib}) → repairing dpkg state and upgrading…`);
      if (!run('dpkg', ['--configure', '-a', '--force-confnew'])) say('dpkg --configure reported issues — continuing with the upgrade anyway…');
      ok = run('pkg', ['upgrade', '-y', CONF, CONFVAL]) && ffmpegWorks();
      if (!ok) return say(`⚠️ still broken after upgrade. Run in Termux: pkg upgrade -y  (then restart the bot). If it persists, remove the duplicated repo in /etc/apt/sources.list.d/ (hope2333-*.list).`);
      say('✅ ffmpeg fixed by pkg upgrade.');
      return finish();
    }
    say('Termux detected → pkg install -y ffmpeg (ffprobe ships inside it)');
    ok = run('pkg', ['install', '-y', 'ffmpeg', CONF, CONFVAL]) && ffmpegWorks();
    if (!ok) {
      const lib2 = missingSharedLib();
      if (lib2 && !process.env.ZENO_NO_PKGUPGRADE) {
        say(`installed, but missing ${lib2} → repairing dpkg state and upgrading…`);
        run('dpkg', ['--configure', '-a', '--force-confnew']);
        ok = run('pkg', ['upgrade', '-y', CONF, CONFVAL]) && ffmpegWorks();
      }
    }
  } else {
    if (process.platform === 'linux' && (typeof process.getuid !== 'function' || process.getuid() === 0)) {
      say('Linux root → apt-get install -y ffmpeg');
      ok = run('apt-get', ['update']) && run('apt-get', ['install', '-y', CONF, CONFVAL, 'ffmpeg']) && ffmpegWorks();
      if (!ok) say('apt install failed — trying the npm static build instead…');
    }
    if (!ok) {
      say('Server/other platform → npm i --no-save ffmpeg-static ffprobe-static');
      try {
        ok = run('npm', ['install', '--no-save', 'ffmpeg-static', 'ffprobe-static'], { cwd: ROOT }) && ffmpegWorks();
      } catch (e) { say('npm install failed:', e?.message); }
    }
  }

  if (!ok) {
    return say('⚠️ ffmpeg could not be installed automatically. Install it manually: `pkg upgrade -y -o Dpkg::Options::=--force-confnew` (Termux), then restart the bot — every boot retries automatically.');
  }

  return finish();
}

/** Fresh install (or repair) succeeded → exit so the launcher respawns the bot with ffmpeg. */
function finish() {
  say('✅ ffmpeg installed — restarting the bot so it is picked up…');
  setTimeout(() => process.exit(RESTART_CODE), 800);
}

main();
