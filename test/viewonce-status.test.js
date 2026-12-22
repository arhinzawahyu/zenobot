import assert from 'node:assert';
import { findStatusViewOnceMedia } from '../lib/viewonce.js';

console.log('Testing findStatusViewOnceMedia...');

const image = { mediaKey: 'k', url: 'https://example.test/i', viewOnce: true };

// 1. Direct media node with viewOnce:true (current WhatsApp wire format)
{
  const out = findStatusViewOnceMedia({
    key: { remoteJid: 'status@broadcast', id: 'S1', participant: '628111@s.whatsapp.net' },
    message: { imageMessage: image },
  });
  assert.strictEqual(out?.type, 'image');
  assert.strictEqual(out?.contentKey, 'imageMessage');
  assert.strictEqual(out?.node.viewOnce, true);
}

// 2. ephemeralMessage -> viewOnceMessageV2 -> image
{
  const out = findStatusViewOnceMedia({
    message: {
      ephemeralMessage: {
        message: {
          viewOnceMessageV2: {
            message: { imageMessage: image },
          },
        },
      },
    },
  });
  assert.strictEqual(out?.type, 'image');
  assert.strictEqual(out?.node, image);
  assert.strictEqual(out?.viewOnce, true);
}

// 3. viewOnceMessageV2Extension -> video
{
  const video = { mediaKey: 'k', url: 'https://example.test/v' };
  const out = findStatusViewOnceMedia({
    message: {
      viewOnceMessageV2Extension: {
        message: { videoMessage: video },
      },
    },
  });
  assert.strictEqual(out?.type, 'video');
  assert.strictEqual(out?.node, video);
}

// 4. Plain status media (not view-once) must be ignored
{
  const out = findStatusViewOnceMedia({
    message: { imageMessage: { mediaKey: 'k', url: 'https://example.test/plain' } },
  });
  assert.strictEqual(out, null);
}

// 5. View-once flag only on the key
{
  const plain = { mediaKey: 'k', url: 'https://example.test/plain' };
  const out = findStatusViewOnceMedia({
    key: { remoteJid: 'status@broadcast', id: 'S2', isViewOnce: true },
    message: { imageMessage: plain },
  });
  assert.strictEqual(out?.type, 'image');
  assert.strictEqual(out?.node, plain);
}

// 6. Round video note (ptvMessage) inside a status
{
  const ptv = { mediaKey: 'k', url: 'https://example.test/ptv' };
  const out = findStatusViewOnceMedia({
    message: { ptvMessage: ptv },
  });
  assert.strictEqual(out?.type, 'video');
  assert.strictEqual(out?.node, ptv);
}

console.log('All findStatusViewOnceMedia tests passed successfully!');
