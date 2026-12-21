// core/baileys-android-patch.js
// ================================================================================================
// Makes WhatsApp treat the bot as an ANDROID companion after pairing, so it fans out REAL view-once
// media instead of an empty "view_once_unavailable" stub. Pure runtime code: nothing is written into
// node_modules and no npm install script is needed, so it behaves the same on a VPS, a panel
// (Pterodactyl and other hosting panels), Docker, Termux or Windows.
//
// Credit: Qadeer Bhai (@qadeer-xtech/stablebail) — his working setup is the reference for this.
//
// The three pieces (same as stablebail):
//   1. browser tuple  : Safari while pairing (Android at pairing → 516), Android once registered.
//   2. login payload  : userAgent.platform=ANDROID(0), device='Android', no webInfo — LOGIN ONLY.
//   3. creds.platform : forced to 'android' (see forceAndroidPlatform, called from start.js).
//
// Why piece 2 hooks THREE places: different Baileys builds build the ClientPayload with
// fromObject() or create(), but every build serialises it with encode(). The encode() hook is the
// last stop before the bytes leave, so it works whichever of the other two the build uses.
// All hooks are idempotent (safe to load twice, e.g. main + lite in one process).
// ================================================================================================

import * as BA from '@whiskeysockets/baileys';

const proto = BA.proto || BA.default?.proto;
const Browsers = BA.Browsers || BA.default?.Browsers;

const off = (v) => ['0', 'false', 'off'].includes(String(v).toLowerCase());
const ENABLED = !off(process.env.WA_UA_ANDROID ?? '1');
const FLAG = Symbol.for('zenobot.android-ua.hooked');

const stats = { hooks: [], loginPatched: 0, lastLogin: null };

/** Rewrite a LOGIN ClientPayload in place. Registration payloads (devicePairingData) are never touched. */
function toAndroidLogin(obj) {
  if (!ENABLED || !obj || typeof obj !== 'object') return false;
  const isReg = !!(obj.devicePairingData || obj.regData);
  const isLogin = !isReg && !!(obj.passive || obj.username || obj.device !== undefined);
  if (!isLogin || !obj.userAgent) return false;
  const ua = obj.userAgent;
  ua.platform = 0;               // ANDROID
  ua.device = 'Android';         // Browsers.android() leaves 'Desktop' here
  ua.osVersion = '0.1';
  ua.osBuildNumber = '0.1';
  try { delete obj.webInfo; } catch { obj.webInfo = undefined; }
  return true;
}

function hook(target, name) {
  const orig = target?.[name];
  if (typeof orig !== 'function' || orig[FLAG]) return orig?.[FLAG] ? true : false;
  const wrapped = function (...args) {
    try {
      if (toAndroidLogin(args[0]) && name === 'encode') {
        stats.loginPatched++;
        stats.lastLogin = Date.now();
        console.log('[android-ua] login payload sent as ANDROID (device=Android, webInfo removed)');
      }
    } catch (e) { console.log(`[android-ua] ${name} hook error:`, e?.message); }
    return orig.apply(this, args);
  };
  wrapped[FLAG] = true;
  try { target[name] = wrapped; return true; } catch { return false; }
}

function installHooks() {
  const CP = proto?.ClientPayload;
  if (!CP) { console.log('[android-ua] proto.ClientPayload missing — identity hook NOT installed'); return; }
  for (const n of ['fromObject', 'create', 'encode']) if (hook(CP, n)) stats.hooks.push(n);
  console.log(
    `[android-ua] ready — hooks=[${stats.hooks.join(',')}] ` +
    `android=${typeof Browsers?.android} androidPhone=${typeof Browsers?.androidPhone} enabled=${ENABLED}`
  );
  if (!stats.hooks.includes('encode')) console.log('[android-ua] WARNING: encode hook missing — relying on fromObject/create only');
}
installHooks();

// ── Browser tuple per connect ────────────────────────────────────────────────────────────────────
function pickBrowser(registered) {
  if (!registered) {
    if (typeof Browsers?.macOS === 'function') return Browsers.macOS('Safari');
    return ['Safari', 'Mac OS', '10.15.7'];
  }
  if (typeof Browsers?.androidPhone === 'function') return Browsers.androidPhone('Chrome'); // stablebail
  if (typeof Browsers?.android === 'function') return Browsers.android('Chrome');           // stock 7.x
  return ['Chrome', 'Android', '15'];
}

function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    let cfg = config;
    try {
      if (ENABLED && config) {
        const registered = !!config?.auth?.creds?.registered;
        cfg = { ...config, browser: pickBrowser(registered) };
        const v = (process.env.WA_VERSION || '').split(',').map(Number);
        if (v.length === 3 && v.every(Number.isFinite)) cfg.version = v;
        console.log(`[android-ua] browser=${JSON.stringify(cfg.browser)} registered=${registered}`);
      }
    } catch (e) {
      console.log('[android-ua] wrapper error:', e?.message);
      cfg = config;
    }
    return makeWASocket(cfg);
  };
}

/**
 * Piece 3. Baileys' saveCreds() writes state.creds and ignores its argument, so the value has to be
 * set on the LIVE creds object. Returns true when it changed something (caller should saveCreds()).
 */
function forceAndroidPlatform(creds) {
  try {
    if (!ENABLED || !creds?.registered || !creds?.account || creds.platform === 'android') return false;
    creds.platform = 'android';
    return true;
  } catch { return false; }
}

/** { hooks, loginPatched, lastLogin } — start.js prints this once the connection is open. */
function identityStatus() { return { ...stats, hooks: [...stats.hooks], enabled: ENABLED }; }

export { applyAndroidCompanionPatch, pickBrowser, forceAndroidPlatform, identityStatus };
export default applyAndroidCompanionPatch;
