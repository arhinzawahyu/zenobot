// ─────────────────────────────────────────────
// Zenobyza · modules/media-tools.js
// Media utilities: exifwipe/sanitize, trim, tomp3, vn, compress, extracompress
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { ffmpegPath } from '../lib/ffmpeg-resolver.js';

const TMP_DIR = () => {
  const dir = path.resolve(process.env.ZENO_DATA_DIR || process.cwd(), 'data', 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`FFmpeg error: ${err.message}`));
      resolve({ stdout, stderr });
    });
  });
}

// ── finding the media in a message ──────────────────────────────────────────────────────────
// Works for photos/videos/audio sent normally AND for anything sent "as a file" (document): big videos,
// .mkv/.mov/.webm, .mp3/.m4a/.wav … are recognised by mimetype or file extension. Also looks through
// ephemeral / view-once / document-with-caption wrappers, and in the replied-to message.
const VIDEO_EXT = new Set(['.mp4', '.mkv', '.mov', '.webm', '.avi', '.3gp', '.m4v', '.flv', '.wmv', '.ts', '.mpg', '.mpeg']);
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus', '.oga', '.flac', '.amr', '.wma']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic']);

function unwrapMsg(m) {
  let x = m;
  for (let i = 0; i < 6 && x; i++) {
    const n = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message
      || x.viewOnceMessageV2Extension?.message || x.documentWithCaptionMessage?.message || x.editedMessage?.message;
    if (!n) break;
    x = n;
  }
  return x;
}

function pickNode(m) {
  const x = unwrapMsg(m) || {};
  if (x.imageMessage) return { node: x.imageMessage, downloadKind: 'image' };
  if (x.videoMessage) return { node: x.videoMessage, downloadKind: 'video' };
  if (x.ptvMessage) return { node: x.ptvMessage, downloadKind: 'video' };
  if (x.audioMessage) return { node: x.audioMessage, downloadKind: 'audio' };
  if (x.documentMessage) return { node: x.documentMessage, downloadKind: 'document' };
  return null;
}

function effectiveKind(downloadKind, node) {
  if (downloadKind !== 'document') return downloadKind;
  const mime = String(node.mimetype || '').toLowerCase();
  const ext = path.extname(String(node.fileName || '')).toLowerCase();
  if (mime.startsWith('video/') || VIDEO_EXT.has(ext)) return 'video';
  if (mime.startsWith('audio/') || AUDIO_EXT.has(ext)) return 'audio';
  if (mime.startsWith('image/') || IMAGE_EXT.has(ext)) return 'image';
  return 'document';
}

/** Describes the media of a message (or of the message it replies to) WITHOUT downloading it. */
export function resolveMedia(msg) {
  let hit = pickNode(msg.message);
  if (!hit) {
    const x = unwrapMsg(msg.message) || {};
    const ctx = Object.values(x).map((v) => v?.contextInfo).find((c) => c?.quotedMessage);
    if (ctx) hit = pickNode(ctx.quotedMessage);
  }
  if (!hit) return null;
  const { node, downloadKind } = hit;
  const kind = effectiveKind(downloadKind, node);
  const mimetype = node.mimetype || (kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream');
  const fileName = node.fileName || `file_${Date.now()}`;
  return { node, downloadKind, kind, mimetype, fileName, ext: path.extname(String(node.fileName || '')).toLowerCase(), size: Number(node.fileLength) || 0, isDocument: downloadKind === 'document' };
}

/** Streams the media to `dest` on disk (no big buffers in RAM — big videos are fine). */
export async function downloadMediaTo(media, dest) {
  const stream = await downloadContentFromMessage(media.node, media.downloadKind);
  await pipeline(stream, fs.createWriteStream(dest));
  return dest;
}

/**
 * Extract media buffer/mimetype from direct message or quoted message (kept for the commands that need a buffer).
 */
export async function getMediaFromMsg(msg) {
  const media = resolveMedia(msg);
  if (!media) return null;
  const stream = await downloadContentFromMessage(media.node, media.downloadKind);
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return { buffer: Buffer.concat(chunks), kind: media.kind, mimetype: media.mimetype, fileName: media.fileName };
}

const rm = (f) => { try { if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch {} };

// ── .exifwipe / .sanitize ───────────────────────────────────────────────────
export async function exifwipeCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media) {
      return sock.sendMessage(chat, { text: '❌ Send or reply to an image/video/document with `.sanitize` or `.exifwipe`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `wipe_in_${Date.now()}`);
    const ext = media.mimetype.includes('png') ? '.png' : media.mimetype.includes('jpeg') || media.mimetype.includes('jpg') ? '.jpg' : media.mimetype.includes('mp4') ? '.mp4' : media.mimetype.includes('webp') ? '.webp' : '.bin';
    const tmpOut = path.join(TMP_DIR(), `wipe_out_${Date.now()}${ext}`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      if (media.kind === 'image') {
        await runFfmpeg(['-y', '-i', tmpIn, '-map_metadata', '-1', '-c:v', 'copy', tmpOut]);
      } else {
        await runFfmpeg(['-y', '-i', tmpIn, '-map_metadata', '-1', '-c', 'copy', tmpOut]);
      }

      const outBuf = fs.readFileSync(tmpOut);
      if (media.kind === 'image') {
        await sock.sendMessage(chat, { image: outBuf, caption: '🧹 *EXIF Metadata Stripped*\n\nProvided by Zenobyza' }, { quoted: msg });
      } else if (media.kind === 'video') {
        await sock.sendMessage(chat, { video: outBuf, caption: '🧹 *EXIF Metadata Stripped*\n\nProvided by Zenobyza' }, { quoted: msg });
      } else {
        await sock.sendMessage(chat, { document: outBuf, mimetype: media.mimetype, fileName: `sanitized_${media.fileName}`, caption: '🧹 *EXIF Metadata Stripped*\n\nProvided by Zenobyza' }, { quoted: msg });
      }
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ sanitize failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .trim [start] [end] ─────────────────────────────────────────────────────
export async function trimCommand(sock, chat, msg, args) {
  const files = [];
  try {
    const start = args[0];
    const end = args[1];
    if (!start || !end) {
      return sock.sendMessage(chat, { text: '✂️ *trim*\n\nUsage: `.trim 00:05 00:20` or `.trim 5 20`\nReply to a video or audio — also works on big videos sent as a file.' }, { quoted: msg });
    }

    const timeRegex = /^(?:(?:\d+:)?\d+:)?\d+(?:\.\d+)?$/;
    if (!timeRegex.test(start) || !timeRegex.test(end)) {
      return sock.sendMessage(chat, { text: '❌ Invalid time format. Examples: `00:05`, `01:30`, `5`' }, { quoted: msg });
    }

    const media = resolveMedia(msg);
    if (!media || (media.kind !== 'video' && media.kind !== 'audio')) {
      return sock.sendMessage(chat, { text: '❌ Please reply to a video or audio (or a video/audio file) with `.trim <start> <end>`.' }, { quoted: msg });
    }

    // keep the original container so "-c copy" always works (mkv stays mkv, m4a stays m4a …)
    const known = media.kind === 'video' ? VIDEO_EXT : AUDIO_EXT;
    const ext = known.has(media.ext) ? media.ext : (media.kind === 'video' ? '.mp4' : '.mp3');
    const stamp = Date.now();
    const tmpIn = path.join(TMP_DIR(), `trim_in_${stamp}${ext}`);
    const tmpOut = path.join(TMP_DIR(), `trim_out_${stamp}${ext}`);
    files.push(tmpIn, tmpOut);

    await downloadMediaTo(media, tmpIn);
    await runFfmpeg(['-y', '-ss', start, '-to', end, '-i', tmpIn, '-c', 'copy', '-avoid_negative_ts', 'make_zero', tmpOut], 600000);
    const outSize = fs.statSync(tmpOut).size;
    if (!outSize) throw new Error('nothing was cut — check the start/end times');

    const caption = `✂️ *Trimmed* (${start} → ${end})\n\nProvided by Zenobyza`;
    const asVideo = media.kind === 'video' && ['.mp4', '.mov', '.3gp', '.m4v'].includes(ext) && outSize <= 60 * 1024 * 1024;
    const asAudio = media.kind === 'audio' && ['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav'].includes(ext) && outSize <= 60 * 1024 * 1024;
    if (asVideo) await sock.sendMessage(chat, { video: { url: tmpOut }, caption }, { quoted: msg });
    else if (asAudio) await sock.sendMessage(chat, { audio: { url: tmpOut }, mimetype: ext === '.mp3' ? 'audio/mpeg' : ext === '.m4a' || ext === '.aac' ? 'audio/mp4' : ext === '.wav' ? 'audio/wav' : 'audio/ogg; codecs=opus', ptt: false }, { quoted: msg });
    else await sock.sendMessage(chat, { document: { url: tmpOut }, mimetype: media.mimetype, fileName: `trimmed_${media.fileName.replace(/[\\/]/g, '_')}`.slice(0, 120), caption }, { quoted: msg });   // big or non-WhatsApp formats go back as a file
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ trim failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  } finally {
    for (const f of files) rm(f);
  }
}

// ── .tomp3 ──────────────────────────────────────────────────────────────────
export async function tomp3Command(sock, chat, msg) {
  try {
    const media = resolveMedia(msg);
    if (!media || (media.kind !== 'video' && media.kind !== 'audio')) {
      return sock.sendMessage(chat, { text: '❌ Reply to a video, an audio file (also as a document), or a voice note with `.tomp3`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `tomp3_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `tomp3_out_${Date.now()}.mp3`);

    await downloadMediaTo(media, tmpIn);

    try {
      await runFfmpeg(['-y', '-i', tmpIn, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', tmpOut], 600000);
      await sock.sendMessage(chat, { audio: { url: tmpOut }, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ tomp3 failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .vn ─────────────────────────────────────────────────────────────────────
export async function vnCommand(sock, chat, msg) {
  try {
    const media = resolveMedia(msg);
    if (!media || (media.kind !== 'video' && media.kind !== 'audio')) {
      return sock.sendMessage(chat, { text: '❌ Reply to a video or audio file (also as a document) with `.vn` to convert to a WhatsApp voice note.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `vn_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `vn_out_${Date.now()}.opus`);

    await downloadMediaTo(media, tmpIn);

    try {
      await runFfmpeg(['-y', '-i', tmpIn, '-vn', '-c:a', 'libopus', '-b:a', '64k', tmpOut], 600000);
      await sock.sendMessage(chat, { audio: { url: tmpOut }, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ vn failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .compress / .extracompress ──────────────────────────────────────────────
export async function compressCommand(sock, chat, msg, args, isExtra = false) {
  try {
    const media = resolveMedia(msg);
    if (!media) {
      return sock.sendMessage(chat, { text: '❌ Send or reply to a video or image (also as a file) with `.compress` or `.extracompress`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `cmp_in_${Date.now()}`);
    await downloadMediaTo(media, tmpIn);

    if (media.kind === 'video') {
      const tmpOut = path.join(TMP_DIR(), `cmp_out_${Date.now()}.mp4`);
      try {
        await runFfmpeg(['-y', '-i', tmpIn, '-vf', 'scale=-2:480', '-c:v', 'libx264', '-crf', '28', '-preset', 'faster', '-c:a', 'aac', '-b:a', '96k', tmpOut], 900000);
        const outLen = fs.statSync(tmpOut).size;
        await sock.sendMessage(chat, { video: { url: tmpOut }, caption: `📉 *Video Compressed* (${(outLen / (1024 * 1024)).toFixed(2)} MB)\n\nProvided by Zenobyza` }, { quoted: msg });
      } finally {
        try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
        try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
      }
    } else if (media.kind === 'image') {
      const targetKb = isExtra ? 200 : 400;
      const tmpOut = path.join(TMP_DIR(), `cmp_out_${Date.now()}.jpg`);
      try {
        // Try compression with quality scaling
        let quality = isExtra ? 30 : 50;
        await runFfmpeg(['-y', '-i', tmpIn, '-vf', 'scale=1080:-2', '-q:v', String(quality), tmpOut]);
        let outBuf = fs.readFileSync(tmpOut);

        if (outBuf.length > targetKb * 1024) {
          // Downscale further if still above target
          await runFfmpeg(['-y', '-i', tmpIn, '-vf', 'scale=720:-2', '-q:v', '20', tmpOut]);
          outBuf = fs.readFileSync(tmpOut);
        }

        await sock.sendMessage(chat, { image: outBuf, caption: `📉 *Image Compressed* (${(outBuf.length / 1024).toFixed(1)} KB)\n\nProvided by Zenobyza` }, { quoted: msg });
      } finally {
        try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
        try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
      }
    } else {
      await sock.sendMessage(chat, { text: '❌ Compression only supports video and image files.' }, { quoted: msg });
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ compress failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .waveform ───────────────────────────────────────────────────────────────
export async function waveformCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) {
      return sock.sendMessage(chat, { text: '❌ Reply to an audio file or voice note with `.waveform`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `wave_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `wave_out_${Date.now()}.png`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-filter_complex', 'showwavespic=s=600x200:colors=white',
        '-vframes', '1',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { image: outBuf, caption: '🌊 *Audio Waveform*\n\nProvided by Zenobyza' }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ waveform failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .8d (8D Spatial Audio) ──────────────────────────────────────────────────
export async function audio8dCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) {
      return sock.sendMessage(chat, { text: '❌ Reply to an audio file or voice note with `.8d`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `audio8d_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `audio8d_out_${Date.now()}.mp3`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-af', 'apulsator=hz=0.125',
        '-c:a', 'libmp3lame', '-q:a', '2',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { audio: outBuf, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ 8d failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .bassboost [level] (1 to 10) ───────────────────────────────────────────
export async function bassboostCommand(sock, chat, msg, args) {
  try {
    let level = parseInt(args?.[0] || '5', 10);
    if (isNaN(level) || level < 1) level = 1;
    if (level > 10) level = 10;

    const gain = level * 2; // Linear boost from 2dB to 20dB

    const media = await getMediaFromMsg(msg);
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) {
      return sock.sendMessage(chat, { text: '❌ Reply to an audio file or voice note with `.bassboost [level 1-10]`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `bass_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `bass_out_${Date.now()}.mp3`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-af', `equalizer=f=60:width_type=h:width=50:g=${gain}`,
        '-c:a', 'libmp3lame', '-q:a', '2',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { audio: outBuf, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ bassboost failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .robot / .vocal ─────────────────────────────────────────────────────────
export async function robotCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) {
      return sock.sendMessage(chat, { text: '❌ Reply to an audio file or voice note with `.robot`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `robot_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `robot_out_${Date.now()}.mp3`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-af', 'flanger=delay=20:depth=10:regen=50',
        '-c:a', 'libmp3lame', '-q:a', '2',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { audio: outBuf, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ robot failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

export async function vocalCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) {
      return sock.sendMessage(chat, { text: '❌ Reply to an audio file or voice note with `.vocal`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `vocal_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `vocal_out_${Date.now()}.mp3`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-af', 'equalizer=f=1000:width_type=h:width=200:g=6,equalizer=f=3000:width_type=h:width=500:g=4',
        '-c:a', 'libmp3lame', '-q:a', '2',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { audio: outBuf, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ vocal failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}

// ── .hd / .enhance ──────────────────────────────────────────────────────────
export async function enhanceCommand(sock, chat, msg) {
  try {
    const media = await getMediaFromMsg(msg);
    if (!media || media.kind !== 'image') {
      return sock.sendMessage(chat, { text: '❌ Reply to or send an image with `.hd` or `.enhance`.' }, { quoted: msg });
    }

    const tmpIn = path.join(TMP_DIR(), `hd_in_${Date.now()}`);
    const tmpOut = path.join(TMP_DIR(), `hd_out_${Date.now()}.jpg`);

    fs.writeFileSync(tmpIn, media.buffer);

    try {
      await runFfmpeg([
        '-y', '-i', tmpIn,
        '-vf', 'unsharp=5:5:1.0:5:5:0.0,eq=contrast=1.15:brightness=0.02',
        tmpOut
      ]);
      const outBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(chat, { image: outBuf, caption: '✨ *Image Enhanced & Sharpened*\n\nProvided by Zenobyza' }, { quoted: msg });
    } finally {
      try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    }
  } catch (e) {
    await sock.sendMessage(chat, { text: `⚠️ enhance failed: ${e.message}` }, { quoted: msg }).catch(() => {});
  }
}
