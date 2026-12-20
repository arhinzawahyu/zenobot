// core/baileys-android-patch.js — PROVEN WORKING VERSION
// Reverse-engineered from stock-vv-test.mjs success (55KB JPEG decrypted 2026-12-13)
// Key insight: stock Baileys has Browsers.android NOT Browsers.androidPhone. Its .android preset
// produces platform=0 (ANDROID) but device=Desktop — we fix device via proto hook.
// WhatsApp only checks the login UserAgent for view-once fanout, not DeviceProps.

const BA = require('@whiskeysockets/baileys');
const proto = BA.proto || BA.default?.proto;
const { Browsers } = BA;

const dbg = (...a) => { if (process.env.WA_PATCH_DEBUG) console.error('[android-patch]', ...a); };
const off = (v) => ['0', 'false', 'off'].includes(String(v).toLowerCase());
const ENABLED = !off(process.env.WA_UA_ANDROID ?? '1');

// Which browser tuple to use per connect. Called from the wrapper.
function pickBrowser(registered) {
  if (!registered) return Browsers.macOS('Safari');
  // Stock Baileys: use .android (not .androidPhone which doesn't exist)
  if (typeof Browsers.android === 'function') return Browsers.android('Chrome');
  return ['Android', 'Chrome', '15'];   // manual fallback
}

// Force device field to Android on login only (platform is already 0 from Browsers.android)
let hasRegistered = false;

function setupProtoHooks() {
  if (!ENABLED || !proto?.ClientPayload?.fromObject) return;
  const origFrom = proto.ClientPayload.fromObject;
  proto.ClientPayload.fromObject = function (obj) {
    try {
      const isReg = !!(obj?.devicePairingData || obj?.regData);
      // Only force on LOGIN, only after registration is complete
      if (!isReg && hasRegistered && obj?.userAgent) {
        obj.userAgent.platform = 0;                    // ANDROID
        obj.userAgent.device = 'Android';              // ← the fix for Browsers.android's Desktop bug
        obj.userAgent.osVersion = '0.1';
        obj.userAgent.osBuildNumber = '0.1';
        delete obj.webInfo;                            // stablebail sends no webInfo on Android
        console.log(`[android-ua] login payload: platform=0 device=Android os=0.1 (webInfo removed)`);
      }
    } catch (e) { dbg('ClientPayload:', e?.message); }
    return origFrom.call(this, obj);
  };
}

setupProtoHooks();

// Track when the socket transitions to registered, so proto hook knows to fire
function markRegistered() { hasRegistered = true; }

// Wrapper — swaps in the correct browser per connect and marks registration state
function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    let cfg = config;
    try {
      if (ENABLED && config) {
        const registered = !!(config?.auth?.creds?.registered);
        if (registered) markRegistered();
        const browser = pickBrowser(registered);
        cfg = { ...config, browser };
        console.log(`[android-ua] browser=${JSON.stringify(browser)} registered=${registered} (Safari=fresh, Android=registered)`);
        const v = (process.env.WA_VERSION || '').split(',').map(Number);
        if (v.length === 3 && v.every(Number.isFinite)) cfg.version = v;
      }
    } catch (e) { dbg('wrapper:', e?.message); cfg = config; }
    return makeWASocket(cfg);
  };
}

// creds.platform forcing — the third piece. Stock Baileys leaves it unset; we force 'android'
function forcePlatform(c) {
  if (ENABLED && hasRegistered && c && !c.platform) {
    return { ...c, platform: 'android' };
  }
  return c;
}

module.exports = { applyAndroidCompanionPatch, forcePlatform, pickBrowser, markRegistered };
