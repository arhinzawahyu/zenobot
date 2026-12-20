// core/wa-identity.js
import fs from 'node:fs';
import path from 'node:path';
import { sessionPath } from './paths.js';

export const DEVICE_OS = process.env.WA_DEVICE_OS || 'Android';
export const DEVICE_VERSION = process.env.WA_DEVICE_VERSION || '14.0.0';

// This tuple is what appears under "Linked Devices". The actual trust level
// is granted by the runtime patch (baileys-android-patch.js), not by this string.
export const DEVICE_BROWSER = [DEVICE_OS, 'Chrome', DEVICE_VERSION];

// Toggle for WhatsApp Business accounts. Set WA_BUSINESS_ACCOUNT=1 in .env
// if the linked account is a Business account (primary shows <platform name="smbi">).
export const IS_BUSINESS_ACCOUNT =
  process.env.WA_BUSINESS_ACCOUNT === '1' || process.env.WA_BUSINESS_ACCOUNT === 'true';

function markerFile() {
  try {
    return path.join(sessionPath(), 'device-identity.json');
  } catch {
    return null;
  }
}

export function checkIdentityDrift(log = console.log) {
  const file = markerFile();
  const current = {
    os: DEVICE_OS,
    browser: DEVICE_BROWSER[1],
    version: DEVICE_VERSION,
    business: IS_BUSINESS_ACCOUNT,
    stampedAt: Date.now(),
  };
  if (!file) return { changed: false, previous: null };

  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* first run */
  }

  if (!previous) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(current, null, 2));
    } catch {}
    return { changed: false, previous: null };
  }

  const changed =
    previous.os !== current.os ||
    previous.browser !== current.browser ||
    previous.business !== current.business;

  if (changed) {
    log(
      `⚠ device identity changed in code (was "${previous.os}/${previous.browser}", now "${current.os}/${current.browser}") ` +
        `but this session was linked under the OLD identity — WhatsApp still treats it that way. ` +
        `Delete this session's auth folder and re-pair for the new identity to take effect.`
    );
  } else {
    try {
      fs.writeFileSync(
        file,
        JSON.stringify(
          { ...previous, version: current.version, business: current.business, stampedAt: current.stampedAt },
          null,
          2
        )
      );
    } catch {}
  }
  return { changed, previous };
}
