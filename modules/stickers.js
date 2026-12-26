// ─────────────────────────────────────────────
// Zenobyza · modules/stickers.js
//   .sticker (.s)  image / video / GIF  →  WhatsApp sticker (static or animated WebP)
//                  no text           → plain sticker
//                  `<teks bawah>|<teks atas>` → meme sticker (text burned bottom and/or top)
//                  legacy `<text> [atas|bawah]` → single edge
//                  a video WITH sound becomes ONE native sound sticker (lib/sound-sticker.js); if that fails, or with
//                  `split`, it is the sticker + its audio. `mute` drops the audio. Replying to a sound sticker re-sends it.
//   .toimg         sticker              →  image (JPEG; first frame if animated)
//   .tovid         sticker              →  video (MP4; animated stickers keep their animation)
//
// Animated WebP cannot be decoded by FFmpeg, so .toimg/.tovid use lib/webp-anim.js
// (pure JS container parser + compositor, no extra dependency).
// Every command is wrapped so a failure is reported in chat and never crashes the bot.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import PQueue from 'p-queue';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { ffmpegPath } from '../lib/ffmpeg-resolver.js';
import { getTmpDir, cleanFile } from '../lib/ytdlp.js';
import { inspectWebp, webpToMp4, webpToJpg } from '../lib/webp-anim.js';
import { soundStickersEnabled, sendSoundSticker, resendSoundSticker, findSoundSticker } from '../lib/sound-sticker.js';
import { ffmpegHasFilter } from '../lib/x.js';
import { fileURLToPath } from 'node:url';

const BRAND = 'Provided by Zenobyza';
const MAX_INPUT_BYTES = 25 * 1024 * 1024;       // stickers never need more (rule: stay far below 100 MB)
const STATIC_LIMIT = 95 * 1024;                 // WhatsApp: static sticker ≤ 100 KB
const ANIMATED_LIMIT = 480 * 1024;              // WhatsApp: animated sticker ≤ 500 KB

// At most 2 conversions at once → bounded CPU / RAM on small servers.
const queue = new PQueue({ concurrency: 2 });

// ── helpers ──────────────────────────────────────────────────────────────
const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

function fail(message, userMessage) {
  const e = new Error(message);
  e.userMessage = userMessage;
  return e;
}

/** Runs ffmpeg with a hard timeout; the error carries a short, safe reason for the chat. */
function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(fail('ffmpeg timed out', 'the conversion took too long'));
    }, timeoutMs);
    child.stderr.on('data', (d) => { err = (err + d.toString()).slice(-600); });
    child.on('error', (e) => { clearTimeout(timer); reject(fail(e.message, 'FFmpeg is not available on this server')); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const why = /Unknown encoder|Encoder .* not found/i.test(err)
        ? 'this server\'s FFmpeg has no WebP encoder'
        : 'the media is unsupported or corrupt';
      reject(fail(`ffmpeg exited ${code}: ${err.trim().split('\n').pop()}`, why));
    });
  });
}

/**
 * { audio, duration } for a media file. `audio` is true when ffmpeg can really decode an audio track
 * (a second probe maps the track, so it does not depend on parsing ffmpeg's banner text);
 * `duration` is in seconds (or null). Never throws.
 */
function probeMedia(inputPath) {
  const run = (args, keepErr) => new Promise((resolve) => {
    let err = '';
    let child;
    try { child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch { return resolve({ code: -1, err: '' }); }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve({ code: -1, err }); }, 15000);
    child.stderr.on('data', (d) => { if (keepErr) err = (err + d.toString()).slice(-20000); });
    child.on('error', () => { clearTimeout(timer); resolve({ code: -1, err }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, err }); });
  });
  return (async () => {
    const info = await run(['-hide_banner', '-i', inputPath], true);
    const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(info.err);
    const duration = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : null;
    let audio = /Stream #\d+:\d+.*: Audio:/.test(info.err);
    if (!audio) audio = (await run(['-v', 'error', '-i', inputPath, '-map', '0:a:0', '-t', '0.3', '-f', 'null', '-'], false)).code === 0;
    return { audio, duration };
  })();
}

/**
 * Soundtrack as Ogg/Opus for a native sound sticker. Two passes (stereo 64k, then mono 32k @ 48 kHz):
 * a single direct pass can give "Couldn't play sticker sound" on phones.
 */
async function extractOpus(inputPath, outputPath, seconds) {
  const mid = `${outputPath}.p1.ogg`;
  try {
    await runFfmpeg(['-y', '-v', 'error', ...(seconds ? ['-t', String(seconds)] : []), '-i', inputPath,
      '-vn', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '2', '-f', 'ogg', mid], 60000);
    await runFfmpeg(['-y', '-v', 'error', '-i', mid,
      '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', '-f', 'ogg', outputPath], 60000);
  } finally { cleanFile(mid); }
}

/** 96×96 PNG of the first frame — WhatsApp paints the sound-sticker bubble with it. */
async function makeThumb(inputPath, outputPath) {
  await runFfmpeg(['-y', '-v', 'error', '-i', inputPath, '-frames:v', '1',
    '-vf', 'scale=96:96:force_original_aspect_ratio=increase,crop=96:96', '-c:v', 'png', '-f', 'image2', outputPath], 30000);
  return fs.readFileSync(outputPath);
}

async function extractAudio(inputPath, outputPath, seconds) {
  await runFfmpeg(['-y', '-v', 'error', ...(seconds ? ['-t', String(seconds)] : []), '-i', inputPath,
    '-vn', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', outputPath], 60000);
}

function unwrap(x) {
  return x?.audioStickerMessage?.message || x?.ephemeralMessage?.message?.audioStickerMessage?.message
    || x?.ephemeralMessage?.message || x?.viewOnceMessage?.message || x?.viewOnceMessageV2?.message
    || x?.documentWithCaptionMessage?.message || x;
}

function classify(x) {
  if (!x) return null;
  if (x.imageMessage) {
    const n = x.imageMessage;
    return { node: n, kind: 'image', animated: /gif/i.test(n.mimetype || '') };
  }
  if (x.videoMessage) return { node: x.videoMessage, kind: 'video', animated: true };      // includes WhatsApp "GIFs"
  if (x.documentMessage) {
    const n = x.documentMessage;
    const mime = n.mimetype || '';
    if (mime.startsWith('video/') || /gif/i.test(mime)) return { node: n, kind: 'document', animated: true };
    if (mime.startsWith('image/')) return { node: n, kind: 'document', animated: false };
  }
  return null;
}

function contextOf(m) {
  return m?.extendedTextMessage?.contextInfo || m?.imageMessage?.contextInfo || m?.videoMessage?.contextInfo
    || m?.documentMessage?.contextInfo || m?.documentWithCaptionMessage?.message?.documentMessage?.contextInfo
    || m?.stickerMessage?.contextInfo;
}

async function downloadToFile(node, kind, filePath) {
  try {
    const stream = await downloadContentFromMessage(node, kind);
    await pipeline(stream, fs.createWriteStream(filePath));
  } catch (e) {
    throw fail(`download failed: ${e?.message || e}`, 'the media could not be downloaded');
  }
}

async function downloadToBuffer(node, kind) {
  const stream = await downloadContentFromMessage(node, kind);
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

function findQuotedOrOwnSticker(msg) {
  const m = unwrap(msg.message) || {};
  const quoted = unwrap(contextOf(m)?.quotedMessage);
  return quoted?.stickerMessage || m.stickerMessage || null;
}

const sizeOf = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };

// ── .sticker ─────────────────────────────────────────────────────────────
// WhatsApp sticker canvas: 512x512, transparent padding (or `crop` to fill the square).
function stickerFilter(crop) {
  return crop
    ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba'
    : 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
}

/** ffmpeg is required for every conversion; on Termux it must come from `pkg install ffmpeg`. */
function ffmpegGuard(reply) {
  if (ffmpegPath) return false;
  reply('⚠️ ffmpeg is not installed on this device.\nRun `pkg install ffmpeg` (Termux) or `apt install ffmpeg` (server), then restart the bot.'.replace(/\n/g, '\n'));
  return true;
}

const STATIC_TRIES = [80, 60, 40, 25];
const ANIMATED_TRIES = [
  { fps: 12, quality: 50, seconds: 8 },
  { fps: 10, quality: 35, seconds: 7 },
  { fps: 8,  quality: 25, seconds: 6 },
  { fps: 8,  quality: 15, seconds: 5 },
];

async function encodeSticker(inputPath, outputPath, { animated, crop, extraVf = null }) {
  const base = stickerFilter(crop);
  const vf = extraVf ? `${base},${extraVf}` : base;
  if (!animated) {
    for (const q of STATIC_TRIES) {
      await runFfmpeg(['-y', '-v', 'error', '-i', inputPath, '-vf', vf,
        '-c:v', 'libwebp', '-quality', String(q), '-frames:v', '1', '-an', outputPath]);
      if (sizeOf(outputPath) <= STATIC_LIMIT) return null;
    }
    throw fail('static sticker still too large', 'the result is too large for a sticker');
  }
  for (const t of ANIMATED_TRIES) {
    await runFfmpeg(['-y', '-v', 'error', '-t', String(t.seconds), '-i', inputPath,
      '-vf', `fps=${t.fps},${vf}`,
      '-c:v', 'libwebp', '-loop', '0', '-preset', 'default', '-compression_level', '4',
      '-quality', String(t.quality), '-an', outputPath], 90000);
    if (sizeOf(outputPath) <= ANIMATED_LIMIT) return t.seconds;   // length the sticker was cut to
  }
  throw fail('animated sticker still too large', 'the animation is too large for a sticker — try a shorter clip');
}

export async function stickerCommand(sock, chat, msg, args = []) {
  const reply = (text) => sock.sendMessage(chat, { text }, { quoted: msg }).catch(() => {});
  const files = [];
  try {
    const m = unwrap(msg.message) || {};

    // Replying to a sound sticker someone sent → send it back (same WebP + Opus binaries).
    const rawQuoted = contextOf(m)?.quotedMessage;
    if (findSoundSticker(rawQuoted)) {
      try { await resendSoundSticker(sock, chat, rawQuoted); }
      catch (e) { console.error('[sticker:resend]', e?.message || e); await reply('⚠️ That sound sticker could not be sent again.'); }
      return;
    }

    const quoted = unwrap(rawQuoted);
    const media = classify(quoted) || classify(m);

    if (!media) {
      return await reply('🎨 *sticker*\n\n❗ No image/video detected. Send the photo/video together with the caption `.sticker ...`, or reply to one with `.sticker`.\n\nTips: `"teks kamu"` = satu teks rapat (spasi aman). Video with sound → one sound sticker (`split` = sticker + audio, `mute` = no audio).');
    }
    const declared = Number(media.node.fileLength || 0);
    if (declared > MAX_INPUT_BYTES) {
      return await reply('⚠️ That file is too large for a sticker (max 25 MB).');
    }
    if (ffmpegGuard(reply)) return;
    const userCrop = args.some((a) => /^(crop|fill|full)$/i.test(a));
    const fit = args.some((a) => /^(fit|pad)$/i.test(a));
    const mute = args.some((a) => /^(mute|muted|noaudio|nosound|silent)$/i.test(a));
    const split = args.some((a) => /^split$/i.test(a));

    await queue.add(async () => {
      const id = uid();
      const inputPath = path.join(getTmpDir(), `stk_in_${id}.bin`);
      const outputPath = path.join(getTmpDir(), `stk_out_${id}.webp`);
      files.push(inputPath, outputPath);

      await downloadToFile(media.node, media.kind, inputPath);

      // Sound first: a sound sticker must fill the whole 512×512 square (padded ones show small, with borders).
      let info = { audio: false, duration: null };
      if (media.animated && !mute) info = await probeMedia(inputPath);
      const withAudio = info.audio;
      console.log('[sticker] audio track:', withAudio ? `yes (${info.duration ? info.duration.toFixed(1) + 's' : 'length unknown'})` : 'no');
      const crop = userCrop || (withAudio && !fit && !split);

      const seconds = await encodeSticker(inputPath, outputPath, { animated: media.animated, crop });
      const sendPlain = () => sock.sendMessage(chat, {
        sticker: { url: outputPath },
        ...(media.animated ? { isAnimated: true } : {}),
      }, { quoted: msg });
      if (!withAudio) { await sendPlain(); return; }

      // the audio must be exactly as long as the sticker (and never longer than the video)
      const audioSeconds = info.duration ? Math.max(1, Math.min(seconds || Infinity, Math.ceil(info.duration))) : seconds;

      // 1) ONE native sound sticker
      if (!split && soundStickersEnabled()) {
        const opusPath = path.join(getTmpDir(), `stk_aud_${id}.ogg`);
        const thumbPath = path.join(getTmpDir(), `stk_th_${id}.png`);
        files.push(opusPath, thumbPath);
        try {
          await extractOpus(inputPath, opusPath, audioSeconds);
          let thumbnail; try { thumbnail = await makeThumb(inputPath, thumbPath); } catch (e) { console.error('[sticker:thumb]', e?.message || e); }
          await sendSoundSticker(sock, chat, { stickerPath: outputPath, audioPath: opusPath, seconds: audioSeconds, isAnimated: true, thumbnail });
          console.log('[sticker] sound sticker sent');
          return;
        } catch (e) {
          console.error('[sticker:sound]', e?.userMessage || e?.message || e);
          await reply(`⚠️ Native sound sticker failed (${e?.userMessage || e?.message || 'unknown reason'}) — sending the sticker and its audio separately.`);
        }
      }

      // 2) fallback / `split`: the sticker, then its sound as an audio message (always reported if it fails)
      await sendPlain();
      const audioPath = path.join(getTmpDir(), `stk_aud_${id}.m4a`);
      files.push(audioPath);
      try {
        await extractAudio(inputPath, audioPath, audioSeconds);
        if (sizeOf(audioPath) <= 0) throw fail('empty audio file', 'no sound could be extracted');
        await sock.sendMessage(chat, { audio: { url: audioPath }, mimetype: 'audio/mp4', ptt: false, ...(audioSeconds ? { seconds: audioSeconds } : {}) }, { quoted: msg });
      } catch (e) {
        console.error('[sticker:audio]', e?.userMessage || e?.message || e);
        await reply(`⚠️ The sticker was sent, but its sound could not be attached: ${e?.userMessage || 'audio conversion failed'}.`);
      }
    });
  } catch (e) {
    console.error('[sticker]', e?.message || e);
    await reply(`⚠️ Sticker creation failed: ${e?.userMessage || e?.message || 'the media could not be converted'}.`);
  } finally {
    for (const f of files) cleanFile(f);
  }
}

// ── .sticker <caption> (meme: top | bottom caption burned into the sticker) ──
const CAPTION_FONT_CANDIDATES = [
  process.env.ATTP_FONT,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/system/fonts/Roboto-Bold.ttf', '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  'C:/Windows/Fonts/arialbd.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
];

function captionFont() {
  const local = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'DejaVuSans-Bold.ttf');
  return [...CAPTION_FONT_CANDIDATES, local].filter(Boolean)
    .find((f) => { try { return fs.existsSync(f); } catch { return false; } }) || null;
}

const ffPath = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:');

/** One drawtext filter: `text` burned at the given edge, outline + shadow, meme style. */
function drawCaption(text, pos, txtPath, font) {
  const safeText = text.replace(/\r/g, '').replace(/[^\S\n]+/g, ' ').replace(/%/g, '%%');
  fs.writeFileSync(txtPath, safeText, 'utf8');
  const longest = Math.max(...safeText.split('\n').map((l) => l.length), 1);
  const lines = safeText.split('\n').length;
  const fontSize = Math.max(18, Math.min(64, Math.floor(Math.min(470 / (longest * 0.62), 190 / Math.max(1, lines * 1.15)))));
  const y = pos === 'top' ? '26' : 'h-text_h-26';
  return `drawtext=fontfile='${ffPath(font)}':textfile='${ffPath(txtPath)}':fontcolor=white:fontsize=${fontSize}` +
    `:line_spacing=6:x=(w-text_w)/2:y=${y}:borderw=5:bordercolor=black@0.92:shadowx=2:shadowy=2:shadowcolor=black@0.5`;
}

/** Caption positions per old single-text mode: `atas`/`top` = top, anything else = bottom. */
function captionPosition(args) {
  for (const a of String(args.join(' ')).toLowerCase().split(/[|\s]+/).filter(Boolean)) {
    if (/^(atas|top|up)$/.test(a)) return 'top';
    if (/^(bawah|bottom|down)$/.test(a)) return 'bottom';
  }
  return 'bottom';
}

/**
 * Parse the caption into { bottom, top }:
 *   meme  — `.sticker <teks bawah>|<teks atas>`  (pipe = both edges; empty side skipped)
 *   quote — `.sticker "teks bawah" "teks atas"`  (quoted phrase = ONE text, spaces kept)
 *   legacy— `.sticker <text> [atas|bawah]`       (single edge, chosen by keyword)
 * Returns null when there is no text (plain sticker mode).
 */
function parseCaptions(args) {
  const raw = args.join(' ').trim();
  if (!raw) return null;

  // "..." keeps a phrase as one piece: spaces stay, and words inside the quotes
  // ("atas", "crop", "split", …) are literal text, never keywords or flags.
  const quoted = [];
  const unquoted = raw.replace(/"([^"]*)"|\u201c([^\u201d]*)\u201d/g, (_, a, b) => {
    const t = (a ?? b).trim();
    if (t) quoted.push(t);
    return ' ';
  });

  if (quoted.length) {
    if (quoted.length >= 2) return { bottom: quoted[0].slice(0, 240), top: quoted[1].slice(0, 240) };
    const tail = unquoted.replace(/\s+/g, ' ').trim();
    const t = quoted[0].slice(0, 240);
    return /(atas|top|up)\b/i.test(tail) && !/(bawah|bottom|down)\b/i.test(tail)
      ? { bottom: '', top: t }
      : { bottom: t, top: '' };
  }

  if (raw.includes('|')) {
    const [bottom = '', top = ''] = raw.split('|').map((s) => s.trim()).map((s) => s.slice(0, 240));
    return (bottom || top) ? { bottom, top } : null;
  }
  const text = args.filter((a) => !/^(bawah|atas|top|bottom|up|down)$/i.test(a)).join(' ').trim().slice(0, 240);
  if (!text) return null;
  return captionPosition(args) === 'top' ? { bottom: '', top: text } : { bottom: text, top: '' };
}

/**
 * `.sticker <teks bawah>|<teks atas>` — meme sticker, text burned on the bottom and/or top edge.
 * Works for media sent together with the command AND media being replied to.
 * No text → plain sticker (stickerCommand).
 */
export async function stickerWithCaption(sock, chat, msg, args = []) {
  const reply = (text) => sock.sendMessage(chat, { text }, { quoted: msg }).catch(() => {});
  const files = [];
  try {
    const m = unwrap(msg.message) || {};
    const media = classify(unwrap(contextOf(m)?.quotedMessage)) || classify(m);
    const captions = parseCaptions(args);
    if (!media || !captions) return await stickerCommand(sock, chat, msg, args);

    const declared = Number(media.node.fileLength || 0);
    if (declared > MAX_INPUT_BYTES) return await reply('⚠️ That file is too large for a sticker (max 25 MB).');
    if (ffmpegGuard(reply)) return;
    const font = captionFont();
    let hasDraw = false;
    try { hasDraw = await ffmpegHasFilter('drawtext'); } catch {}
    if (!font || !hasDraw) {
      return await reply(`⚠️ Cannot burn text on stickers: ${!font ? 'no font found (set `ATTP_FONT=/path/to/font.ttf`)' : 'ffmpeg has no drawtext filter (run `pkg install ffmpeg` on Termux)'}.`);
    }
    const userCrop = args.some((a) => /^(crop|fill|full)$/i.test(a));
    const mute = args.some((a) => /^(mute|muted|noaudio|nosound|silent)$/i.test(a));

    await queue.add(async () => {
      const id = uid();
      const inputPath = path.join(getTmpDir(), `meme_in_${id}.bin`);
      const outputPath = path.join(getTmpDir(), `meme_out_${id}.webp`);
      files.push(inputPath, outputPath);

      const draws = [];
      if (captions.bottom) {
        const txtPath = path.join(getTmpDir(), `meme_txt_b_${id}.txt`);
        files.push(txtPath);
        draws.push(drawCaption(captions.bottom, 'bottom', txtPath, font));
      }
      if (captions.top) {
        const txtPath = path.join(getTmpDir(), `meme_txt_t_${id}.txt`);
        files.push(txtPath);
        draws.push(drawCaption(captions.top, 'top', txtPath, font));
      }
      const extraVf = draws.join(',');           // first drawtext = bottom, second = top

      await downloadToFile(media.node, media.kind, inputPath);
      let info = { audio: false, duration: null };
      if (media.animated && !mute) info = await probeMedia(inputPath);
      const withAudio = info.audio;
      const crop = userCrop || (withAudio && !args.some((a) => /^split$/i.test(a)));

      const seconds = await encodeSticker(inputPath, outputPath, { animated: media.animated, crop, extraVf });
      const audioSeconds = info.duration && seconds ? Math.max(1, Math.min(seconds, Math.ceil(info.duration))) : seconds;
      await sock.sendMessage(chat, { sticker: { url: outputPath }, ...(media.animated ? { isAnimated: true } : {}) }, { quoted: msg });

      if (withAudio) {
        const audioPath = path.join(getTmpDir(), `meme_aud_${id}.m4a`);
        files.push(audioPath);
        try {
          await extractAudio(inputPath, audioPath, audioSeconds);
          if (sizeOf(audioPath) > 0) {
            await sock.sendMessage(chat, { audio: { url: audioPath }, mimetype: 'audio/mp4', ptt: false, ...(audioSeconds ? { seconds: audioSeconds } : {}) }, { quoted: msg });
          }
        } catch (e) { console.error('[sticker:caption-audio]', e?.message || e); }
      }
    });
  } catch (e) {
    console.error('[sticker:caption]', e?.message || e);
    await reply(`⚠️ Caption sticker failed: ${e?.userMessage || e?.message || 'the media could not be converted'}.`);
  } finally {
    for (const f of files) cleanFile(f);
  }
}

// ── .toimg / .tovid ──────────────────────────────────────────────────────
async function convertSticker(sock, chat, msg, args, wantVideo) {
  const reply = (text) => sock.sendMessage(chat, { text }, { quoted: msg }).catch(() => {});
  const files = [];
  const cmd = wantVideo ? 'tovid' : 'toimg';
  try {
    const node = findQuotedOrOwnSticker(msg);
    if (!node) {
      return await reply(`🖼️ *${cmd}*\n\nReply to a sticker with \`.${cmd}\`.${wantVideo ? '\nAnimated stickers become a video; add `black` for a black background (default white).' : '\nAnimated stickers give their first frame — use `.tovid` for the full video.'}`);
    }
    if (Number(node.fileLength || 0) > MAX_INPUT_BYTES) {
      return await reply('⚠️ That sticker is too large to convert.');
    }
    const background = args.some((a) => /^black$/i.test(a)) ? 'black' : 'white';

    await queue.add(async () => {
      const webp = await downloadToBuffer(node, 'sticker');
      const id = uid();
      const outputPath = path.join(getTmpDir(), `stk_out_${id}.${wantVideo ? 'mp4' : 'jpg'}`);
      files.push(outputPath);

      try { inspectWebp(webp); } catch (e) { throw fail(e.message, 'this is not a valid WebP sticker'); }

      if (wantVideo) {
        await webpToMp4(webp, outputPath, ffmpegPath, { background });
        await sock.sendMessage(chat, { video: { url: outputPath }, mimetype: 'video/mp4', caption: BRAND }, { quoted: msg });
      } else {
        await webpToJpg(webp, outputPath, ffmpegPath, { background });
        await sock.sendMessage(chat, { image: { url: outputPath }, caption: BRAND }, { quoted: msg });
      }
    });
  } catch (e) {
    console.error(`[${cmd}]`, e?.message || e);
    await reply(`⚠️ Conversion failed: ${e?.userMessage || 'the sticker could not be converted'}.`);
  } finally {
    for (const f of files) cleanFile(f);
  }
}

export const toimgCommand = (sock, chat, msg, args = []) => convertSticker(sock, chat, msg, args, false);
export const tovidCommand = (sock, chat, msg, args = []) => convertSticker(sock, chat, msg, args, true);
