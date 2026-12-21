// test/esm-commands.test.js
import assert from 'node:assert';
import { test } from 'node:test';
import { getEsmApiKey, fetchEsmApi } from '../lib/esm.js';
import { esmCommand, esmvideoCommand, esmsearchCommand, esmimageCommand, esmaiCommand, esmapkCommand } from '../modules/esm-commands.js';

test('ESM API helper module', async () => {
  const key = getEsmApiKey();
  assert.strictEqual(typeof key, 'string');
  assert.ok(key.length > 0);
});

test('ESM commands module exports', () => {
  assert.strictEqual(typeof esmCommand, 'function');
  assert.strictEqual(typeof esmvideoCommand, 'function');
  assert.strictEqual(typeof esmsearchCommand, 'function');
  assert.strictEqual(typeof esmimageCommand, 'function');
  assert.strictEqual(typeof esmaiCommand, 'function');
  assert.strictEqual(typeof esmapkCommand, 'function');
});

test('ESM commands usage responses without args', async () => {
  const sent = [];
  const mockSock = {
    sendMessage: async (chat, content) => {
      sent.push({ chat, content });
      return { key: { id: 'mock123' } };
    }
  };
  const msg = { key: { remoteJid: '12345@s.whatsapp.net' } };

  await esmCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[0].content.text.includes('Usage: `.esm'));

  await esmvideoCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[1].content.text.includes('Usage: `.esmvideo'));

  await esmsearchCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[2].content.text.includes('Usage: `.esmsearch'));

  await esmimageCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[3].content.text.includes('Usage: `.esmimage'));

  await esmaiCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[4].content.text.includes('Usage: `.esmai'));

  await esmapkCommand(mockSock, '12345@s.whatsapp.net', msg, []);
  assert.ok(sent[5].content.text.includes('Usage: `.esmapk'));
});

test('tovid command exports and router routing', async () => {
  const stickers = await import('../modules/stickers.js');
  assert.strictEqual(typeof stickers.tovidCommand, 'function');
  assert.strictEqual(typeof stickers.toimgCommand, 'function');
});
