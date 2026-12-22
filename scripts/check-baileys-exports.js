// ─────────────────────────────────────────────
// Zenobyza · scripts/check-baileys-exports.js
// Run after changing the Baileys version:   npm run check:baileys
// Imports the installed @whiskeysockets/baileys and verifies every export the bot uses still exists,
// plus prints which of the bot's patches are relevant. Exit code 1 if something is missing.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(ROOT, 'node_modules', '@whiskeysockets', 'baileys', 'package.json');
if (!fs.existsSync(pkgPath)) { console.log('Baileys is not installed — run: npm install'); process.exit(1); }
const version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;

const B = await import('@whiskeysockets/baileys');
const NEEDED = [
  'default', 'useMultiFileAuthState', 'makeCacheableSignalKeyStore', 'fetchLatestBaileysVersion',
  'DisconnectReason', 'Browsers', 'BufferJSON', 'delay', 'jidNormalizedUser',
  'downloadContentFromMessage', 'downloadMediaMessage', 'generateWAMessageFromContent',
  'prepareWAMessageMedia', 'decryptPollVote', 'WAMessageStubType', 'proto',
];

const missing = NEEDED.filter((k) => B[k] === undefined);
console.log(`Baileys ${version}`);
for (const k of NEEDED) console.log(`  ${B[k] === undefined ? '✖ MISSING' : '✔'} ${k}`);

const checks = [
  ['proto.DeviceProps.encode (android runtime patch)', typeof B.proto?.DeviceProps?.encode === 'function'],
  ['proto.ClientPayload.fromObject (android runtime patch)', typeof B.proto?.ClientPayload?.fromObject === 'function'],
  ['proto.WebMessageInfo.StubType', !!B.proto?.WebMessageInfo?.StubType],
];
for (const [name, ok] of checks) console.log(`  ${ok ? '✔' : '• not available'} ${name}`);

const sock = path.join(ROOT, 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Socket', 'socket.js');
if (fs.existsSync(sock)) {
  const src = fs.readFileSync(sock, 'utf8');
  console.log(`  ${/customPairingCode/.test(src) ? '✔' : '• not available'} custom pairing code support (requestPairingCode(number, code))`);
}

if (missing.length) { console.log(`\n${missing.length} export(s) missing: ${missing.join(', ')}`); process.exit(1); }
console.log('\nAll required exports present.');
