// ─────────────────────────────────────────────
// Zenobyza · lib/m3u8.js
// Dedicated HLS downloader wrapper (@lzwme/m3u8-dl)
// ─────────────────────────────────────────────

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tryLoadPackage } from './optional-pkgs.js';   // @lzwme/m3u8-dl is optional (.install movie) — ffmpeg does the job without it
import { ffmpegPath } from './ffmpeg-resolver.js';
import { getMaxDownloadBytes, fmtMB } from '../core/limits.js';

const TMP_M3U8_DIR = path.join(process.cwd(), 'vault', 'tmp', 'm3u8');

/**
 * Closes the background worker pool if active to prevent idle worker handles.
 */
let dlMod = null;   // the optional multi-thread downloader, once loaded
export function closeM3u8Pool() {
  try {
    const pool = dlMod?.workPollPublic;
    if (pool && typeof pool.close === 'function') pool.close();
  } catch {}
}

/** Light fallback: ffmpeg reads the playlist itself (handles AES-128) and copies the streams into an MP4. */
function downloadWithFfmpeg(url, targetPath, { headers = {}, maxBytes }) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('ffmpeg binary missing'));
    const hdr = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    const args = ['-y', '-hide_banner', '-loglevel', 'error', ...(hdr ? ['-headers', hdr] : []),
      '-protocol_whitelist', 'file,http,https,tcp,tls,crypto', '-i', url,
      '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-fs', String(maxBytes), targetPath];
    let err = '';
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} reject(new Error('HLS download timed out')); }, 30 * 60_000);
    child.stderr.on('data', (d) => { err = (err + d.toString()).slice(-600); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 || fs.existsSync(targetPath)) return resolve();
      reject(new Error(err.trim().split('\n').pop() || `ffmpeg exited ${code}`));
    });
  });
}

/**
 * Downloads an HLS .m3u8 stream to a local MP4 file.
 * Automatically handles AES-128 decryption, multi-threaded segment downloading,
 * and muxing via FFmpeg.
 *
 * @param {string} url - .m3u8 stream URL
 * @param {object} [opts] - Optional options (headers, filename, outputDir)
 * @returns {Promise<string>} Output file path
 */
export async function downloadHlsStream(url, opts = {}) {
  fs.mkdirSync(TMP_M3U8_DIR, { recursive: true });
  const maxBytes = getMaxDownloadBytes();
  const filename = opts.filename || `hls_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const targetPath = path.join(TMP_M3U8_DIR, `${filename}.mp4`);

  let aborted = false;

  dlMod = dlMod || await tryLoadPackage('@lzwme/m3u8-dl');
  if (!dlMod) {
    try {
      await downloadWithFfmpeg(url, targetPath, { headers: opts.headers || {}, maxBytes });
      const size = fs.existsSync(targetPath) ? fs.statSync(targetPath).size : 0;
      if (!size) throw new Error('HLS download failed to produce output file');
      if (size >= maxBytes) throw new Error(`File size exceeds limit (${fmtMB(maxBytes)} MB)`);
      return targetPath;
    } catch (err) {
      try { fs.unlinkSync(targetPath); } catch {}
      throw err;
    }
  }
  const { m3u8Download, m3u8DLStop } = dlMod;

  const dlOptions = {
    url,
    saveDir: TMP_M3U8_DIR,
    filename,
    ffmpegPath,
    delCache: true,
    showProgress: false,
    headers: opts.headers || {},
    onProgress: (_finished, _total, _info, stats) => {
      if (stats?.downloadedSize && stats.downloadedSize > maxBytes) {
        aborted = true;
        m3u8DLStop(url);
      }
      if (typeof opts.onProgress === 'function') {
        opts.onProgress(stats);
      }
    },
  };

  try {
    const res = await m3u8Download(url, dlOptions);

    if (aborted) {
      throw new Error(`Download exceeded maximum allowed limit (${fmtMB(maxBytes)} MB)`);
    }

    const finalPath = res?.filepath || targetPath;
    if (!fs.existsSync(finalPath)) {
      throw new Error(res?.errmsg || 'HLS download failed to produce output file');
    }

    const stat = fs.statSync(finalPath);
    if (stat.size > maxBytes) {
      try { fs.unlinkSync(finalPath); } catch {}
      throw new Error(`File size (${fmtMB(stat.size)} MB) exceeds limit (${fmtMB(maxBytes)} MB)`);
    }

    return finalPath;
  } catch (err) {
    m3u8DLStop(url);
    if (fs.existsSync(targetPath)) {
      try { fs.unlinkSync(targetPath); } catch {}
    }
    throw err;
  } finally {
    closeM3u8Pool();
  }
}
