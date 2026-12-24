import assert from 'node:assert';
import { classifyCapture } from '../lib/capture.js';

const key = { id: 'X1', remoteJid: '628111@s.whatsapp.net', fromMe: false };

// view-once wrapper → captured
assert.strictEqual(classifyCapture({
  key, message: { viewOnceMessageV2: { message: { imageMessage: { mediaKey: 'k', url: 'u', viewOnce: true } } } },
})?.source, 'viewonce');

// direct viewOnce node → captured
assert.strictEqual(classifyCapture({ key, message: { imageMessage: { mediaKey: 'k', url: 'u', viewOnce: true } } })?.type, 'image');

// ptv (round video note) → captured as video
assert.strictEqual(classifyCapture({ key, message: { ptvMessage: { mediaKey: 'k', url: 'u' } } })?.type, 'video');

// view-once video wrapper → captured
assert.strictEqual(classifyCapture({
  key, message: { viewOnceMessageV2Extension: { message: { videoMessage: { mediaKey: 'k', url: 'u' } } } },
})?.type, 'video');

// ordinary photo → ignored
assert.strictEqual(classifyCapture({ key, message: { imageMessage: { mediaKey: 'k', url: 'u' } } }), null);

// ordinary video → ignored
assert.strictEqual(classifyCapture({ key, message: { videoMessage: { mediaKey: 'k', url: 'u' } } }), null);

// ordinary audio → ignored
assert.strictEqual(classifyCapture({ key, message: { audioMessage: { mediaKey: 'k', url: 'u' } } }), null);

// ordinary sticker → ignored
assert.strictEqual(classifyCapture({ key, message: { stickerMessage: { mediaKey: 'k', url: 'u' } } }), null);

// ephemeral (disappearing) photo, not flagged view-once → ignored
assert.strictEqual(classifyCapture({
  key, message: { ephemeralMessage: { message: { imageMessage: { mediaKey: 'k', url: 'u' } } } },
}), null);

// view-once audio → ignored (photo/video only)
assert.strictEqual(classifyCapture({
  key, message: { viewOnceMessageV2: { message: { audioMessage: { mediaKey: 'k', url: 'u', viewOnce: true } } } },
}), null);

// status view-once → ignored
assert.strictEqual(classifyCapture({
  key: { ...key, remoteJid: 'status@broadcast', participant: '628111@s.whatsapp.net' },
  message: { imageMessage: { mediaKey: 'k', url: 'u', viewOnce: true } },
}), null);

// own message → ignored
assert.strictEqual(classifyCapture({ key: { ...key, fromMe: true }, message: { imageMessage: { viewOnce: true, mediaKey: 'k', url: 'u' } } }), null);

// text → ignored
assert.strictEqual(classifyCapture({ key, message: { conversation: 'hi' } }), null);

console.log('classifyCapture ok');
