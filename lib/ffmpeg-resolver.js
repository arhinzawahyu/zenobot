// ─────────────────────────────────────────────
// Zenobyza · lib/ffmpeg-resolver.js
// Finds ffmpeg/ffprobe: built into the system first, static package as fallback.
// The static packages are optional because they ship no Android (Termux) build —
// there the system binary from `pkg install ffmpeg` is always used.
// ─────────────────────────────────────────────

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function works(bin) {
  if (!bin) return false;
  try {
    const r = spawnSync(bin, ['-version'], { timeout: 4000 });
    return r.status === 0;
  } catch { return false; }
}

// Turn a bare command name ("ffmpeg") into an absolute path so it can be
// symlinked into data/bin and handed to yt-dlp via --ffmpeg-location.
function whichAbs(name) {
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const r = spawnSync(cmd, [name], { timeout: 3000, encoding: 'utf8' });
    if (r.status === 0) {
      const first = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0];
      if (first && fs.existsSync(first)) return fs.realpathSync(first);
    }
  } catch {}
  // `which` is unreliable from Node on Termux (its own shebang/script wrapper), so
  // probe the well-known bin directories directly — the ffmpeg ELF spawns fine there.
  const dirs = [
    process.env.PREFIX && path.join(process.env.PREFIX, 'bin'),
    '/data/data/com.termux/files/usr/bin',
    '/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', '/opt/local/bin',
  ].filter(Boolean);
  for (const d of dirs) {
    try {
      const candidate = path.join(d, name);
      if (fs.existsSync(candidate) && works(candidate)) return fs.realpathSync(candidate);
    } catch {}
  }
  return null;
}

// Optional packages: missing or broken ones must never stop the bot.
async function loadStatic(name) {
  try {
    const mod = await import(name);
    const value = mod?.default ?? mod;
    const candidate = typeof value === 'string' ? value : value?.path;
    return typeof candidate === 'string' ? candidate : null;
  } catch {
    return null;
  }
}

async function resolveBin(name) {
  const sys = whichAbs(name);
  if (sys && works(sys)) return sys;

  const staticPath = await loadStatic(`${name}-static`);
  if (staticPath && fs.existsSync(staticPath) && works(staticPath)) return staticPath;

  console.error(
    `[ffmpeg-resolver] ${name} NOT FOUND. Install the system package (pkg install ffmpeg / apt install ffmpeg) or run: npm install ${name}-static`
  );
  return staticPath || null;
}

export const ffmpegPath = await resolveBin('ffmpeg');
export const ffprobePath = await resolveBin('ffprobe');

function prepareFfmpegDir() {
  const DATA_ROOT = process.env.ZENO_DATA_DIR || process.cwd();
  const binDir = path.resolve(DATA_ROOT, 'data', 'bin');

  const setupBinary = (targetPath, destPath) => {
    if (!targetPath || !path.isAbsolute(targetPath)) return;
    try {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.rmSync(destPath, { force: true });
      try {
        fs.symlinkSync(targetPath, destPath);
      } catch {
        fs.copyFileSync(targetPath, destPath);
        fs.chmodSync(destPath, 0o755);
      }
    } catch {}
  };

  setupBinary(ffmpegPath, path.join(binDir, 'ffmpeg'));
  setupBinary(ffprobePath, path.join(binDir, 'ffprobe'));

  // Prepend binDir to PATH environment variable if not already present
  if (process.env.PATH) {
    if (!process.env.PATH.includes(binDir)) {
      process.env.PATH = `${binDir}${path.delimiter}${process.env.PATH}`;
    }
  } else {
    process.env.PATH = binDir;
  }

  return binDir;
}

export const ffmpegDir = prepareFfmpegDir();
