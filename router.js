// router.js — Zenobyza full router (lazy cold commands)
import { remember, revealDelete, revealEdit, revealSecretEdit, ghostCommand, classifyMessage, getLedgerEntry } from './modules/ghost.js';
import { logMessageHistory } from './modules/logger.js';
import { peekCommand, autoPeek, watchQuotedViewOnce, sendViewOnceStubPlaceholder } from './modules/peek.js';
import { isViewOnceStub, requestViewOnceResend } from './lib/viewonce.js';
import { lurkCommand, lurkTick } from './modules/lurk.js';
import { offinCommand } from './modules/offin.js';
import { captureStatusStory } from './core/status-store.js';
import { gate as limiterGate } from './core/limiter.js';
import { adminAction, toggleProtection, handleProtection } from './modules/admin.js';
import { presenceCommand, shouldReadReceipts, applyAutoPresence } from './modules/presence.js';
import { activityCommand, trackActivity } from './modules/activity.js';
import { scheduleCommand } from './modules/schedule.js';
const nscheduleCommand = (...a) => import('./modules/native.js').then(m => m.nscheduleCommand(...a));
const stickerpackCommand = (...a) => import('./modules/native.js').then(m => m.stickerpackCommand(...a));
const usernameCommand = (...a) => import('./modules/native.js').then(m => m.usernameCommand(...a));
import { cacheChannelFromMessage } from './core/jid-resolver.js';
import { getPrefix, getPrefixes, getReplyMode, setReplyMode } from './core/settings.js';
import { isOwner, primeSenderIdentity } from './core/identity.js';
import { CONFIG } from './config.js';
import { perSession, getSession } from './core/context.js';
import { reqlocationCommand, handleIncomingLocation } from './modules/location.js';
import { WAMessageStubType } from '@whiskeysockets/baileys';
import { extractInteractiveResponse, matchChoice, matchQuotedCta, ctaReplyText, ctaFromInteractiveResponse } from './lib/buttons.js';
import { EMOJIS, getCommandCategoryEmoji, reactMsg } from './lib/reaction-helper.js';
// extras pack (modules/x-*.js)
import { onMessage as xOnMessage, resolveAlias as xResolveAlias } from './modules/x-hooks.js';
import { commandInput } from './lib/i18n.js';
import { hasExtra as xHasExtra, runExtra as xRunExtra } from './modules/x-registry.js';

// ─────────────────────────────────────────────
//  Lazy loader for cold command handlers
// ─────────────────────────────────────────────
function lazy(modPath, fnName) {
    let cached = null;
    return async function (...args) {
        if (!cached) {
            const mod = await import(modPath);
            const fn = mod[fnName];
            if (typeof fn !== 'function') {
                throw new Error(`[router] ${modPath} has no export ${fnName}`);
            }
            cached = fn;
        }
        return cached.apply(this, args);
    };
}

// ── Cold handlers (only loaded when the command is invoked) ──
const pingCommand     = lazy('./modules/ping.js', 'pingCommand');
const aliveCommand    = lazy('./modules/ping.js', 'aliveCommand');
const uptimeCommand   = lazy('./modules/ping.js', 'uptimeCommand');
const restartCommand  = lazy('./modules/ping.js', 'restartCommand');
const helpCommand     = lazy('./modules/help.js', 'helpCommand');
const getppCommand    = lazy('./modules/profile.js', 'getppCommand');
const getjidCommand   = lazy('./modules/jid.js', 'getjidCommand');
const updateCommand   = lazy('./modules/update.js', 'updateCommand');
const prefixCommand   = lazy('./modules/prefix.js', 'prefixCommand');
const dlCommand       = lazy('./modules/download.js', 'ytdlCommand');
const mp3Command      = lazy('./modules/download.js', 'mp3Command');
const pdlCommand      = lazy('./modules/download.js', 'pdlCommand');
const pdlzipCommand   = lazy('./modules/download.js', 'pdlzipCommand');
const twitterCommand  = lazy('./modules/download.js', 'twitterCommand');
const pinterestCommand= lazy('./modules/download.js', 'pinterestCommand');
const threadsCommand  = lazy('./modules/download.js', 'threadsCommand');
const redditCommand   = lazy('./modules/download.js', 'redditCommand');
const youtubeCommand  = lazy('./modules/download.js', 'youtubeCommand');
const urlCommand      = lazy('./modules/url.js', 'urlCommand');
const usermanualCommand = lazy('./modules/usermanual.js', 'usermanualCommand');
const detailsCommand    = lazy('./modules/details.js', 'detailsCommand');
const settingsCommand   = lazy('./modules/settings-cmd.js', 'settingsCommand');
const forwardCommand    = lazy('./modules/forward.js', 'forwardCommand');
const ytcookiesCommand  = lazy('./modules/ytcookies.js', 'ytcookiesCommand');
const fetchCommand      = lazy('./modules/fetch.js', 'fetchCommand');
const dpFromMessage     = lazy('./dp.mjs', 'dpFromMessage');

const exifwipeCommand    = lazy('./modules/media-tools.js', 'exifwipeCommand');
const trimCommand        = lazy('./modules/media-tools.js', 'trimCommand');
const tomp3Command       = lazy('./modules/media-tools.js', 'tomp3Command');
const vnCommand          = lazy('./modules/media-tools.js', 'vnCommand');
const compressCommand    = lazy('./modules/media-tools.js', 'compressCommand');

const ocrCommand         = lazy('./modules/tools.js', 'ocrCommand');
const barcodeCommand     = lazy('./modules/tools.js', 'barcodeCommand');
const vcardCommand       = lazy('./modules/tools.js', 'vcardCommand');
const ttsCommand         = lazy('./modules/tools.js', 'ttsCommand');

const speedtestCommand   = lazy('./modules/network-tools.js', 'speedtestCommand');
const npmCommand         = lazy('./modules/network-tools.js', 'npmCommand');
const unrollCommand      = lazy('./modules/network-tools.js', 'unrollCommand');
const web2imgCommand     = lazy('./modules/network-tools.js', 'web2imgCommand');
const tempmailCommand    = lazy('./modules/network-tools.js', 'tempmailCommand');
const readmailCommand    = lazy('./modules/network-tools.js', 'readmailCommand');
const whatanimeCommand   = lazy('./modules/network-tools.js', 'whatanimeCommand');
const githubdiffCommand  = lazy('./modules/network-tools.js', 'githubdiffCommand');
const urbanCommand       = lazy('./modules/network-tools.js', 'urbanCommand');

const waveformCommand    = lazy('./modules/media-tools.js', 'waveformCommand');
const audio8dCommand     = lazy('./modules/media-tools.js', 'audio8dCommand');
const bassboostCommand   = lazy('./modules/media-tools.js', 'bassboostCommand');
const robotCommand       = lazy('./modules/media-tools.js', 'robotCommand');
const vocalCommand       = lazy('./modules/media-tools.js', 'vocalCommand');
const enhanceCommand     = lazy('./modules/media-tools.js', 'enhanceCommand');

const channelinfoCommand = lazy('./modules/utility.js', 'channelinfoCommand');
const unitCommand        = lazy('./modules/utility.js', 'unitCommand');
const commandcountCommand = lazy('./modules/utility.js', 'commandcountCommand');

const memeCommand        = lazy('./modules/media.js', 'memeCommand');

const gcloneCommand      = lazy('./modules/group.js', 'gcloneCommand');
const revokeCommand      = lazy('./modules/group.js', 'revokeCommand');
const gshieldCommand     = lazy('./modules/group.js', 'gshieldCommand');
const fakereplyCommand   = lazy('./modules/group.js', 'fakereplyCommand');
const antipromoteCommand = lazy('./modules/group.js', 'antipromoteCommand');
const antidemoteCommand  = lazy('./modules/group.js', 'antidemoteCommand');
const purgeCommand       = lazy('./modules/group.js', 'purgeCommand');
const antibotCommand     = lazy('./modules/group.js', 'antibotCommand');
const warnCommand        = lazy('./modules/group.js', 'warnCommand');
const warnsCommand       = lazy('./modules/group.js', 'warnsCommand');
const resetwarnsCommand  = lazy('./modules/group.js', 'resetwarnsCommand');

const privacyCommand     = lazy('./modules/owner.js', 'privacyCommand');
const stealfullCommand   = lazy('./modules/owner.js', 'stealfullCommand');

const currencyCommand = lazy('./modules/utility.js', 'currencyCommand');
const qrCommand       = lazy('./modules/utility.js', 'qrCommand');
const defineCommand   = lazy('./modules/utility.js', 'defineCommand');
const weatherCommand  = lazy('./modules/utility.js', 'weatherCommand');
const pwnedCommand    = lazy('./modules/utility.js', 'pwnedCommand');
const ownerCommand    = lazy('./modules/utility.js', 'ownerCommand');
const scriptCommand   = lazy('./modules/utility.js', 'scriptCommand');
const modeCommand     = lazy('./modules/utility.js', 'modeCommand');
const shortenCommand  = lazy('./modules/utility.js', 'shortenCommand');
const newsCommand     = lazy('./modules/utility.js', 'newsCommand');
const hackernewsCommand = lazy('./modules/utility.js', 'hackernewsCommand');
const wikiCommand     = lazy('./modules/utility.js', 'wikiCommand');
const jokeCommand     = lazy('./modules/utility.js', 'jokeCommand');
const adviceCommand   = lazy('./modules/utility.js', 'adviceCommand');
const factCommand     = lazy('./modules/utility.js', 'factCommand');

const bookCommand     = lazy('./modules/media.js', 'bookCommand');
const imageCommand    = lazy('./modules/media.js', 'imageCommand');
const movieCommand    = lazy('./modules/media.js', 'movieCommand');
const songInfoCommand = lazy('./modules/media.js', 'songCommand');
const lyricsCommand   = lazy('./modules/media.js', 'lyricsCommand');
const coupleppCommand = lazy('./modules/media.js', 'coupleppCommand');
const pptCommand      = lazy('./modules/ppt.js', 'pptCommand');

const welcomeCommand    = lazy('./modules/group.js', 'welcomeCommand');
const goodbyeCommand    = lazy('./modules/group.js', 'goodbyeCommand');
const kickallCommand    = lazy('./modules/group.js', 'kickallCommand');
const kickccCommand     = lazy('./modules/group.js', 'kickccCommand');
const setgdescCommand   = lazy('./modules/group.js', 'setdescCommand');
const setgppCommand     = lazy('./modules/group.js', 'setgppCommand');
const approveallCommand = lazy('./modules/group.js', 'approveallCommand');
const declineallCommand = lazy('./modules/group.js', 'declineallCommand');
const leaveCommand      = lazy('./modules/group.js', 'leaveCommand');
const joinCommand       = lazy('./modules/group.js', 'joinCommand');
const openCommand       = lazy('./modules/group.js', 'openCommand');
const closeCommand      = lazy('./modules/group.js', 'closeCommand');
const tagallCommand     = lazy('./modules/group.js', 'tagallCommand');
const hidetagCommand    = lazy('./modules/group.js', 'hidetagCommand');
const muteCommand       = lazy('./modules/group.js', 'muteCommand');
const unmuteCommand     = lazy('./modules/group.js', 'unmuteCommand');
const archiveCommand    = lazy('./modules/group.js', 'archiveCommand');
const unarchiveCommand  = lazy('./modules/group.js', 'unarchiveCommand');
const clearchatCommand  = lazy('./modules/group.js', 'clearchatCommand');
const rejectcallsCommand= lazy('./modules/group.js', 'rejectcallsCommand');
const pddCommand        = lazy('./modules/group.js', 'pddCommand');

const setppCommand      = lazy('./modules/owner.js', 'setppCommand');
const setaboutCommand   = lazy('./modules/owner.js', 'setaboutCommand');
const chatstatsCommand  = lazy('./modules/owner.js', 'chatstatsCommand');
const blockCommand      = lazy('./modules/owner.js', 'blockCommand');
const unblockCommand    = lazy('./modules/owner.js', 'unblockCommand');
const blocklistCommand  = lazy('./modules/owner.js', 'blocklistCommand');
const unblockallCommand = lazy('./modules/owner.js', 'unblockallCommand');
const setstatusCommand  = lazy('./modules/owner.js', 'setstatusCommand');
const getstatusCommand  = lazy('./modules/owner.js', 'getstatusCommand');
const getpairCommand    = lazy('./modules/owner.js', 'getpairCommand');
const setsessionCommand = lazy('./modules/owner.js', 'setsessionCommand');
const addsessionCommand = lazy('./modules/owner.js', 'addsessionCommand');
const installCommand = lazy('./modules/install.js', 'installCommand');
const uninstallCommand = lazy('./modules/install.js', 'uninstallCommand');
const delsessionCommand = lazy('./modules/owner.js', 'delsessionCommand');
const setvarCommand     = lazy('./modules/owner.js', 'setvarCommand');
const getvarCommand     = lazy('./modules/owner.js', 'getvarCommand');
const delvarCommand     = lazy('./modules/owner.js', 'delvarCommand');
const addownerCommand   = lazy('./modules/owner.js', 'addownerCommand');
const delownerCommand   = lazy('./modules/owner.js', 'delownerCommand');
const ownerlistCommand  = lazy('./modules/owner.js', 'ownerlistCommand');
const setownerCommand   = lazy('./modules/owner.js', 'setownerCommand');
const dlcapCommand      = lazy('./modules/dlcap.js', 'dlcapCommand');
const diskCommand       = lazy('./modules/disk.js', 'diskCommand');
const cpulimitCommand   = lazy('./modules/limits.js', 'cpulimitCommand');
const ramlimitCommand   = lazy('./modules/limits.js', 'ramlimitCommand');
const cpuCommand        = lazy('./modules/ping.js', 'cpuCommand');
const gpuCommand        = lazy('./modules/ping.js', 'gpuCommand');
const ramCommand        = lazy('./modules/ping.js', 'ramCommand');
const romCommand        = lazy('./modules/ping.js', 'romCommand');
const imenuCommand      = lazy('./modules/help.js', 'imenuCommand');

const gitdlCommand = lazy('./modules/downloader.js', 'gitdlCommand');
const mfdlCommand  = lazy('./modules/downloader.js', 'mfdlCommand');
const igCommand    = lazy('./modules/social.js', 'igCommand');
const tiktokCommand= lazy('./modules/social.js', 'tiktokCommand');
const fbCommand    = lazy('./modules/fb.js', 'fbCommand');
const stalkCommand = lazy('./modules/presence-track.js', 'stalkCommand');
const noactionCommand = lazy('./modules/noaction.js', 'noactionCommand');
const statusalertCommand = lazy('./modules/spy.js', 'statusalertCommand');
const watchCommand = lazy('./modules/spy.js', 'watchCommand');
const ginfoCommand = lazy('./modules/spy.js', 'ginfoCommand');
const stickerCommand = lazy('./modules/stickers.js', 'stickerCommand');
const toimgCommand = lazy('./modules/stickers.js', 'toimgCommand');
const tovidCommand = lazy('./modules/stickers.js', 'tovidCommand');
const fancyCommand = lazy('./modules/fun.js', 'fancyCommand');
const diceCommand = lazy('./modules/fun.js', 'diceCommand');
const coinCommand = lazy('./modules/fun.js', 'coinCommand');
const textmakerCommand = lazy('./modules/textmaker.js', 'textmakerCommand');
const handleTextmakerCommand = lazy('./modules/textmaker.js', 'handleTextmakerCommand');
const geminiCommand = lazy('./modules/gemini.js', 'geminiCommand');
const scholarCommand = lazy('./modules/gemini.js', 'scholarCommand');
const photoCommand  = lazy('./modules/gemini.js', 'photoCommand');
const pinchatCommand   = lazy('./modules/pin.js', 'pinchatCommand');
const unpinchatCommand = lazy('./modules/pin.js', 'unpinchatCommand');
const disappearingCommand = lazy('./modules/disappearing.js', 'disappearingCommand');
const playCommand   = lazy('./modules/ytdlp-commands.js', 'playCommand');
const ytvCommand    = lazy('./modules/ytdlp-commands.js', 'ytvCommand');
const videoCommand  = lazy('./modules/ytdlp-commands.js', 'videoCommand');
const ytdlCommand   = lazy('./modules/ytdlp-commands.js', 'ytdlCommand');
const ytaCommand    = lazy('./modules/ytdlp-commands.js', 'ytaCommand');
const gdCommand     = lazy('./modules/gdrive.js', 'gdCommand');
const uploadCommand = lazy('./modules/upload.js', 'uploadCommand');
const wpCommand     = lazy('./modules/theme.js', 'wpCommand');
const dpCommand     = lazy('./modules/theme.js', 'dpCommand');

// ── v1.4 additions ──
const tagallnoadminCommand  = lazy('./modules/group.js', 'tagallnoadminCommand');
const hidetagnoadminCommand = lazy('./modules/group.js', 'hidetagnoadminCommand');
const apkCommand      = lazy('./modules/apk.js', 'apkCommand');
const betaApkCommand  = lazy('./modules/apk.js', 'betaApkCommand');
const mobileinfoCommand = lazy('./modules/devices.js', 'mobileinfoCommand');
const laptopinfoCommand = lazy('./modules/devices.js', 'laptopinfoCommand');
const igzipCommand     = lazy('./modules/igplus.js', 'igzipCommand');
const igstoryCommand   = lazy('./modules/igplus.js', 'igstoryCommand');
const igsearchCommand  = lazy('./modules/igplus.js', 'igsearchCommand');
const igprofileCommand = lazy('./modules/igplus.js', 'igprofileCommand');
const aiCommand       = lazy('./modules/ai-chat.js', 'aiCommand');
const aiImageCommand = lazy('./modules/ai-chat.js', 'aiImageCommand');
const gptCommand       = lazy('./modules/ai-chat.js', 'gptCommand');
const claudeCommand    = lazy('./modules/ai-chat.js', 'claudeCommand');
const grokCommand      = lazy('./modules/ai-chat.js', 'grokCommand');
const deepseekCommand  = lazy('./modules/ai-chat.js', 'deepseekCommand');
const kimiCommand      = lazy('./modules/ai-chat.js', 'kimiCommand');

const esmCommand       = lazy('./modules/esm-commands.js', 'esmCommand');
const esmvideoCommand    = lazy('./modules/esm-commands.js', 'esmvideoCommand');
const esmsearchCommand = lazy('./modules/esm-commands.js', 'esmsearchCommand');
const esmimageCommand    = lazy('./modules/esm-commands.js', 'esmimageCommand');
const esmaiCommand       = lazy('./modules/esm-commands.js', 'esmaiCommand');
const esmapkCommand      = lazy('./modules/esm-commands.js', 'esmapkCommand');

const prayertimesCommand = lazy('./modules/islamic.js', 'prayertimesCommand');
const quranCommand       = lazy('./modules/islamic.js', 'quranCommand');
const soraCommand        = lazy('./modules/islamic.js', 'soraCommand');
const paraCommand        = lazy('./modules/islamic.js', 'paraCommand');
const muslimCommand      = lazy('./modules/islamic.js', 'muslimCommand');
const bukhariCommand     = lazy('./modules/islamic.js', 'bukhariCommand');
const searchQuranCommand = lazy('./modules/islamic.js', 'searchQuranCommand');
const quransearchCommand = lazy('./modules/islamic.js', 'quransearchCommand');
const hadeessearchCommand = lazy('./modules/islamic.js', 'hadeessearchCommand');
const islamsearchCommand = lazy('./modules/islamic.js', 'islamsearchCommand');

// getMode + EPHOTO list, resolved lazily via cached promises
let _getModePromise = null;
function getModeLazy() {
    if (!_getModePromise) {
        _getModePromise = import('./modules/utility.js').then(m => m.getMode);
    }
    return _getModePromise.then(fn => fn());
}

let _ephotoListPromise = null;
function getEphotoList() {
    if (!_ephotoListPromise) {
        _ephotoListPromise = import('./lib/ephoto360.js').then(m => [...Object.keys(m.EPHOTO_EFFECTS), 'textmaker']);
    }
    return _ephotoListPromise;
}

// ─────────────────────────────────────────────
const CRITICAL_COMMANDS = new Set([
  'ghost', 'peek', 'lurk', 'offin', 'schedule', 'nschedule', 'username', 'stickerpack', 'disappearing', 'hddp', 'fulldp',
  'vv', 'viewonce',
  'kick', 'add', 'promote', 'demote',
  'antilink', 'antispam', 'antisticker',
  'presence', 'activity',
  'stalk', 'mode', 'prefix', 'update',
  'kickall', 'kickcc', 'setdesc', 'setgpp',
  'approveall', 'declineall', 'leave', 'join',
  'mute', 'unmute', 'archive', 'unarchive', 'clearchat',
  'rejectcalls', 'setpp', 'setabout', 'chatstats', 'setsession',
  'addsession', 'delsession', 'replymode', 'install', 'uninstall',
  'setvar', 'getvar', 'delvar',
  'addowner', 'delowner', 'ownerlist', 'setowner', 'dlcap', 'disk',
  'cpulimit', 'ramlimit', 'cpu', 'gpu', 'ram', 'rom', 'imenu',
  'gitdl', 'mfdl', 'url', 'pdl', 'pdlzip', 'restart', 'pinchat', 'unpinchat', 'pdd', 'tag',
  'ytcookies', 'igzip', 'igstory', 'igsearch', 'igprofile',
]);

// commands that must answer instantly even while the bot is being throttled
const LIMITER_EXEMPT = new Set(['cpulimit', 'ramlimit', 'cpu', 'gpu', 'ram', 'rom', 'ping', 'alive', 'uptime', 'restart', 'replymode', 'imenu']);

// Zenobyza minimal: semua menu/command dihapus kecuali kontrol fitur offin.
const ALLOWED_COMMANDS = new Set(['offin']);

const attachedSockets = new WeakSet();

async function attachBackground(sock) {
  if (!sock || attachedSockets.has(sock)) return;
  attachedSockets.add(sock);
  try {
    const m = await import('./modules/presence-track.js');
    if (m?.attachPresenceTracker) m.attachPresenceTracker(sock);
  } catch (e) { console.error('[router] attachPresenceTracker', e.message); }
  try {
    const m = await import('./modules/group.js');
    if (m?.attachCallRejector) m.attachCallRejector(sock);
  } catch (e) { console.error('[router] attachCallRejector', e.message); }
}

function extractQuotedText(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (!ctx?.quotedMessage) return '';
  const qm = ctx.quotedMessage;
  return (
    qm.conversation ||
    qm.extendedTextMessage?.text ||
    qm.interactiveMessage?.body?.text ||
    qm.viewOnceMessage?.message?.interactiveMessage?.body?.text ||
    qm.imageMessage?.caption ||
    qm.videoMessage?.caption ||
    ''
  ).trim();
}

function plainText(msg) {
  const direct = (
    msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    msg.message?.imageMessage?.caption ||
    msg.message?.videoMessage?.caption ||
    ''
  ).trim();

  const prefix = getPrefix();
  const activePrefixes = getPrefixes();

  if (direct) {
    if (activePrefixes.some((p) => direct.startsWith(p))) return direct;

    const quotedText = extractQuotedText(msg);
    if (quotedText) {
      const lowerQ = quotedText.toLowerCase();
      const lowerD = direct.toLowerCase().trim();

      if (lowerQ.includes('ghost')) {
        if (lowerD === 'on' || lowerD === 'off') return `${prefix}ghost ${lowerD}`;
        if (lowerD === 'edit on' || lowerD === 'edit off') return `${prefix}ghost ${lowerD}`;
        if (lowerD === '1') return `${prefix}ghost toggle1`;
        if (lowerD === '2') return `${prefix}ghost toggle2`;
      }
      if (lowerQ.includes('lurk')) {
        if (lowerD === 'on' || lowerD === 'off') return `${prefix}lurk ${lowerD}`;
        if (lowerD === '1') return `${prefix}lurk toggle1`;
        if (lowerD === '2') return `${prefix}lurk toggle2`;
        if (lowerD === '3') return `${prefix}lurk toggle3`;
        if (lowerD.startsWith('react ') || lowerD.startsWith('download ') || lowerD.startsWith('emoji ')) {
          return `${prefix}lurk ${lowerD}`;
        }
      }
      if (lowerQ.includes('peek')) {
        if (lowerD === 'on' || lowerD === 'off') return `${prefix}peek auto ${lowerD}`;
        if (lowerD === '1') return `${prefix}peek toggle1`;
        if (lowerD === '2') return `${prefix}peek toggle2`;
        if (lowerD === '3') return `${prefix}peek toggle3`;
        if (lowerD.startsWith('auto ') || lowerD.startsWith('watch ') || lowerD.startsWith('dest ')) {
          return `${prefix}peek ${lowerD}`;
        }
      }
      if (lowerQ.includes('offin')) {
        if (lowerD === 'on' || lowerD === 'off') return `${prefix}offin ${lowerD}`;
        if (lowerD === '1') return `${prefix}offin toggle1`;
        if (lowerD === '2') return `${prefix}offin toggle2`;
        if (lowerD.startsWith('status ') || lowerD.startsWith('dm ')) {
          return `${prefix}offin ${lowerD}`;
        }
      }
      if (lowerQ.includes('books') || lowerQ.includes('book')) {
        const match = lowerD.match(/^(?:dl\s*)?(\d+)$/i);
        if (match) return `${prefix}book dl ${match[1]}`;
      }
    }
    return direct;
  }

  const interactiveId = extractInteractiveResponse(msg);
  if (interactiveId) {
    if (interactiveId.startsWith('book_dl_')) return `${prefix}book dl ${interactiveId.replace('book_dl_', '')}`;
    if (interactiveId.startsWith('menu_')) return `${prefix}help ${interactiveId.replace('menu_', '')}`;
    if (activePrefixes.some((p) => interactiveId.startsWith(p))) return interactiveId;
    if (!interactiveId.startsWith(prefix)) return `${prefix}${interactiveId}`;
    return interactiveId;
  }

  return '';
}

const processedCommands = perSession(() => new Set());
function markCommandProcessed(msgId) {
  if (!msgId) return false;
  if (processedCommands.has(msgId)) return true;
  processedCommands.add(msgId);
  if (processedCommands.size > 1000) processedCommands.delete(processedCommands.values().next().value);
  return false;
}

const voDelivered = new Set();

export async function dispatch(sock, update, sessionId = 'main') {
  if (update.type && update.type !== 'notify' && update.type !== 'append') return;

  for (const msg of update.messages || []) {
    if (!msg?.message) {
      try {
        if (isViewOnceStub(msg)) {
          const sid = msg.key?.id;
          requestViewOnceResend(sock, msg.key, (m) => console.log(`[view-once] ${m}`));
          setTimeout(() => {
            if (sid && voDelivered.has(sid)) return;
            sendViewOnceStubPlaceholder(sock, msg).catch(() => {});
          }, 12000).unref?.();
        }
      } catch (e) { console.error('[router] view-once stub', e.message); }
      continue;
    }
    try { if (msg.key?.id) { voDelivered.add(msg.key.id); if (voDelivered.size > 1000) voDelivered.delete(voDelivered.values().next().value); } } catch {}
    try {
      const chat = msg.key.remoteJid;
      if (!chat) continue;

      await primeSenderIdentity(sock, msg);

      try { trackActivity(chat, msg, plainText(msg)); } catch (e) { console.error('[router] trackActivity', e.message); }
      try { cacheChannelFromMessage(msg); } catch (e) { console.error('[router] cacheChannelFromMessage', e.message); }

      // Read receipts deliberately disabled — bot never marks other chats as read.

      const kind = classifyMessage(msg);
      const isProtoEdit = msg.message?.protocolMessage?.type === 14;

      if (kind === 'revoke') { await revealDelete(sock, msg); continue; }
      if (kind === 'edit' || isProtoEdit) {
        const protoKey = msg.message?.protocolMessage?.key;
        if (protoKey?.id && (!msg.key.id || msg.key.id === '')) {
          msg.key = { ...msg.key, id: protoKey.id };
        }
        await revealEdit(sock, msg);
        continue;
      }
      if (kind === 'secret_edit') { await revealSecretEdit(sock, msg); continue; }

      try { await remember(sock, msg); } catch (e) { console.error('[router] remember', e.message); }
      // Auto view-once capture: run for every incoming message, before command filtering.
      try { await autoPeek(sock, msg); } catch (e) { console.error('[router] autoPeek', e.message); }
      try { await watchQuotedViewOnce(sock, msg); } catch (e) { console.error('[router] watchQuotedViewOnce', e.message); }

      try {
        const msgId = msg.key?.id;
        const ledgerRec = getLedgerEntry(msgId);
        const sender = msg.key.participant || msg.key.remoteJid || 'N/A';
        const direction = msg.key.fromMe ? 'OUTGOING' : 'INCOMING';
        const text = plainText(msg) || ledgerRec?.text || '';
        const mediaType = ledgerRec?.media || (
          msg.message?.imageMessage ? 'image' :
          msg.message?.videoMessage ? 'video' :
          msg.message?.audioMessage ? 'audio' :
          msg.message?.stickerMessage ? 'sticker' :
          msg.message?.documentMessage ? 'document' : null
        );
        const mediaPath = ledgerRec?.file || null;
        const timestamp = msg.messageTimestamp ? (Number(msg.messageTimestamp) * 1000) : Date.now();
        logMessageHistory({ sessionId, direction, chatJid: chat, senderJid: sender, messageText: text, mediaType, mediaPath, timestamp, msgId, sock });
      } catch (e) { console.error('[router] logMessageHistory', e.message); }

      if (chat === 'status@broadcast') continue;

      // Minimal mode: no auto-presence, no protections, no extras/AI auto-reply, no location replies.

      const prefix = getPrefix();
      const activePrefixes = getPrefixes();
      const startsWithCommandPrefix = (t) => activePrefixes.some((p) => typeof t === 'string' && t.startsWith(p));
      let text = plainText(msg);

      const msgSender = msg.key.participant || msg.key.remoteJid;
      const senderIsOwner = msg.key.fromMe || isOwner(msgSender);

      try {
        const tapped = ctaFromInteractiveResponse(msg);
        if (tapped) { await sock.sendMessage(chat, { text: ctaReplyText(tapped) }, { quoted: msg }); continue; }
      } catch (e) { console.error('[router] cta tap', e.message); }

      if (text && !startsWithCommandPrefix(text)) {
        const ctxInfo = msg.message?.extendedTextMessage?.contextInfo || msg.message?.interactiveResponseMessage?.contextInfo || null;
        const chosenId = matchChoice(chat, msgSender, text, ctxInfo?.stanzaId || null, ctxInfo?.quotedMessage || null);
        if (chosenId) text = chosenId.startsWith(prefix) ? chosenId : `${prefix}${chosenId}`;
        else {
          try {
            const cta = matchQuotedCta(ctxInfo?.quotedMessage || null, text, ctxInfo?.stanzaId || null);
            if (cta) { await sock.sendMessage(chat, { text: ctaReplyText(cta) }, { quoted: msg }); continue; }
          } catch (e) { console.error('[router] cta reply', e.message); }
        }
      }

      if (!startsWithCommandPrefix(text)) continue;
      const activePrefix = activePrefixes.find((p) => text.startsWith(p));
      const withoutPrefix = text.slice(activePrefix.length);
      if (!withoutPrefix.trim()) continue;
      if (msg.key?.id && markCommandProcessed(msg.key.id)) continue;

      // commands typed in the chosen language → English (user aliases keep priority)
      let commandLine = withoutPrefix;
      if (!xResolveAlias(withoutPrefix.split(/\s+/)[0].toLowerCase(), [])) commandLine = await commandInput(withoutPrefix);

      const firstSpace = commandLine.indexOf(' ');
      let verb = (firstSpace === -1 ? commandLine : commandLine.slice(0, firstSpace)).toLowerCase();
      let rest = firstSpace === -1 ? [] : commandLine.slice(firstSpace + 1).trim().split(/\s+/);
      try {
        const al = xResolveAlias(verb, rest);
        if (al) { verb = al.verb; rest = al.args; }
      } catch {}

      // Hanya fitur yang diizinkan; semua command/menu lain diabaikan total.
      if (!ALLOWED_COMMANDS.has(verb)) continue;

      let mode = 'public';
      try { mode = await getModeLazy(); } catch { mode = 'public'; }
      if (!senderIsOwner) {
        if (mode === 'private') continue;
        if (CRITICAL_COMMANDS.has(verb)) {
          try { await sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg }); } catch {}
          continue;
        }
      }

      let EPHOTO_LIST = [];
      try { EPHOTO_LIST = await getEphotoList(); } catch { EPHOTO_LIST = ['textmaker']; }

      const KNOWN = new Set([...CRITICAL_COMMANDS, ...EPHOTO_LIST,
        'dl', 'download', 'mp3', 'songinfo', 'help', 'menu', 'fitur', 'features', 'ping', 'usermanual',
        'currency', 'qr', 'define', 'weather', 'pwned', 'owner', 'script', 'repo',
        'book', 'books', 'img', 'image', 'movie', 'lyrics', 'ppt', 'couplepp',
        'welcome', 'goodbye', 'getpp', 'ig', 'insta', 'instagram', 'tiktok', 'fb',
        'igpost', 'tiktokpost', 'fbpost', 'pdl', 'pdlzip', 'postdl',
        'alive', 'uptime', 'restart', 'replymode', 'reqlocation',
        'twitter', 'tw', 'pinterest', 'pin', 'threads', 'reddit', 'youtube', 'yt', 'yta',
        'gemini', 'scholar', 'scholor', 'photo', 'imagine', 'imagen', 'pinchat', 'unpinchat', 'disappearing', 'play', 'ytv', 'video', 'ytdl', 'gd', 'gdrive', 'upload',
        'shorten', 'tinyurl', 'shorturl', 'news', 'hackernews', 'hn', 'wiki', 'wikipedia', 'joke', 'advice', 'fact',
        'wp', 'dp', 'resetwp',
        'prayertimes', 'pts', 'quran', 'sora', 'para', 'muslim', 'bukhari', 'search',
        'islamic', 'hadith', 'quransearch', 'hadeessearch', 'islamsearch', 'qs', 'hs', 'is',
        'relocation', 'details', 'settings', 'forward', 'ytcookies', 'fetch',
        'exifwipe', 'sanitize', 'trim', 'tomp3', 'vn', 'compress', 'extracompress',
        'ocr', 'readtext', 'barcode', 'vcard', 'tts',
        'speedtest', 'npm', 'unroll', 'web2img', 'webss', 'tempmail', 'readmail', 'whatanime',
        'githubdiff', 'urban', 'slang', 'gali', 'waveform', '8d', 'bassboost', 'robot', 'vocal', 'hd', 'enhance',
        'channelinfo', 'unit', 'commandcount', 'meme', 'gclone', 'revoke', 'gshield', 'fakereply',
        'antipromote', 'antidemote', 'purge', 'antibot', 'warn', 'warns', 'resetwarns', 'privacy', 'stealfull',
        'hddp', 'fulldp', 'vv', 'viewonce',
        'tagallnoadmin', 'hidetagnoadmin', 'apk', 'betaapk', 'mobileinfo', 'laptopinfo',
        'igzip', 'igstory', 'igsearch', 'igprofile', 'ai', 'aiimage', 'nschedule', 'stickerpack', 'sp', 'username',
        'gpt', 'claude', 'grok', 'deepseek', 'kimi',
        'esm', 'esmvideo', 'esmsearch', 'esmimage', 'esmai', 'esmapk',
      ]);

      await reactMsg(sock, chat, msg.key, EMOJIS.INITIAL);

      const categoryEmoji = getCommandCategoryEmoji(verb);
      await reactMsg(sock, chat, msg.key, categoryEmoji);

      const csock = sock;

      if (!LIMITER_EXEMPT.has(verb)) { try { await limiterGate(); } catch {} }

      if (EPHOTO_LIST.includes(verb) && verb !== 'textmaker') {
        try {
          await handleTextmakerCommand(csock, chat, msg, verb, rest);
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        } catch (e) {
          await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
        }
        continue;
      }

      if (/^ai\d+$/i.test(verb)) {
        try {
          await aiCommand(csock, chat, msg, rest, Number(verb.slice(2)));
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        } catch (e) {
          await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
        }
        continue;
      }
      if (/^aiimage\d*$/i.test(verb)) {
        try {
          await aiImageCommand(csock, chat, msg, rest, Number(verb.slice(7)) || 1);
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        } catch (e) {
          await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
        }
        continue;
      }

      if (xHasExtra(verb)) {
        try {
          await xRunExtra(csock, chat, msg, verb, rest);
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        } catch (e) {
          console.error('[extras]', verb, e);
          await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
          try { await sock.sendMessage(chat, { text: `⚠️ *command failed*\n\n\`${verb}\` — ${e.message}` }, { quoted: msg }); } catch {}
        }
        continue;
      }

      if (/^wp\d+$/i.test(verb)) {
        const num = verb.replace(/\D/g, '');
        try {
          await wpCommand(csock, chat, msg, rest, num);
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        } catch (e) {
          await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
        }
        continue;
      }

      let cmdFailed = false;

      try {
        switch (verb) {
          case 'tagallnoadmin': await tagallnoadminCommand(csock, chat, msg, rest); break;
          case 'hidetagnoadmin': await hidetagnoadminCommand(csock, chat, msg, rest); break;
          case 'apk': await apkCommand(csock, chat, msg, rest); break;
          case 'betaapk': await betaApkCommand(csock, chat, msg, rest); break;
          case 'mobileinfo': await mobileinfoCommand(csock, chat, msg, rest); break;
          case 'laptopinfo': await laptopinfoCommand(csock, chat, msg, rest); break;
          case 'igzip': await igzipCommand(csock, chat, msg, rest); break;
          case 'igstory': await igstoryCommand(csock, chat, msg, rest); break;
          case 'igsearch': await igsearchCommand(csock, chat, msg, rest); break;
          case 'igprofile': await igprofileCommand(csock, chat, msg, rest); break;
          case 'ai': await aiCommand(csock, chat, msg, rest, 1); break;
          case 'aiimage': await aiImageCommand(csock, chat, msg, rest, 1); break;
          case 'gpt': await gptCommand(csock, chat, msg, rest); break;
          case 'claude': await claudeCommand(csock, chat, msg, rest); break;
          case 'grok': await grokCommand(csock, chat, msg, rest); break;
          case 'deepseek': await deepseekCommand(csock, chat, msg, rest); break;
          case 'kimi': await kimiCommand(csock, chat, msg, rest); break;
          case 'esm': await esmCommand(csock, chat, msg, rest); break;
          case 'esmvideo': await esmvideoCommand(csock, chat, msg, rest); break;
          case 'esmsearch': await esmsearchCommand(csock, chat, msg, rest); break;
          case 'esmimage': await esmimageCommand(csock, chat, msg, rest); break;
          case 'esmai': await esmaiCommand(csock, chat, msg, rest); break;
          case 'esmapk': await esmapkCommand(csock, chat, msg, rest); break;
          case 'ghost': await ghostCommand(csock, chat, msg, rest); break;
          case 'peek': await peekCommand(csock, chat, msg, rest); break;
          case 'lurk': await lurkCommand(csock, chat, msg, rest); break;
          case 'offin': await offinCommand(csock, chat, msg, rest); break;
          case 'ping': await pingCommand(csock, chat, msg); break;
          case 'alive': await aliveCommand(csock, chat, msg); break;
          case 'uptime': await uptimeCommand(csock, chat, msg); break;
          case 'restart': await restartCommand(csock, chat, msg); break;
          case 'reset': {
            const target = (rest[0] || '').toLowerCase();
            if (target === 'wp' || target === 'wallpaper') await wpCommand(csock, chat, msg, rest, 'reset');
            else await restartCommand(csock, chat, msg);
            break;
          }
          case 'wp':
            if ((rest[0] || '').toLowerCase() === 'reset') await wpCommand(csock, chat, msg, rest, 'reset');
            else await wpCommand(csock, chat, msg, rest);
            break;
          case 'dp': await dpCommand(csock, chat, msg, rest); break;

          // ── View-once retrieval ──
          case 'vv':
          case 'viewonce': {
            if (!senderIsOwner) { await csock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg }); break; }
            const ctx = msg.message?.extendedTextMessage?.contextInfo
                     || msg.message?.imageMessage?.contextInfo
                     || msg.message?.videoMessage?.contextInfo
                     || msg.message?.audioMessage?.contextInfo;
            const quotedId = ctx?.stanzaId;
            const quotedMsg = ctx?.quotedMessage;
            if (!quotedId || !quotedMsg) {
              await csock.sendMessage(chat, { text: '❌ Reply to a view-once message with .vv' }, { quoted: msg });
              break;
            }

            // Path 1 — pre-cached buffer (start.js downloads the moment the message arrives)
            let cached = null;
            try {
              const sess = getSession(sessionId);
              cached = await sess?.recallViewOnce?.(quotedId);
            } catch (e) { console.error('[vv:recall]', e.message); }

            if (cached?.buffer?.length) {
              const payload = cached.nodeType === 'imageMessage'
                ? { image: cached.buffer, caption: cached.caption || '' }
                : /video/.test(cached.nodeType || '')
                  ? { video: cached.buffer, caption: cached.caption || '' }
                  : cached.nodeType === 'audioMessage'
                    ? { audio: cached.buffer, mimetype: cached.mimetype || 'audio/ogg; codecs=opus' }
                    : { document: cached.buffer, mimetype: cached.mimetype, fileName: 'viewonce.bin' };
              await csock.sendMessage(chat, payload, { quoted: msg });
              break;
            }

            // Path 2 — download directly from the quoted message
            try {
              const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
              const buf = await downloadMediaMessage(
                {
                  key: { remoteJid: chat, id: quotedId, fromMe: false, participant: ctx?.participant },
                  message: quotedMsg,
                },
                'buffer', {},
                { reuploadRequest: csock.updateMediaMessage }
              );
              if (!buf?.length) throw new Error('empty buffer');
              const inner = quotedMsg.viewOnceMessageV2?.message
                         || quotedMsg.viewOnceMessage?.message
                         || quotedMsg.viewOnceMessageV2Extension?.message
                         || quotedMsg;
              if (inner.imageMessage) {
                await csock.sendMessage(chat, { image: buf, caption: inner.imageMessage.caption || '' }, { quoted: msg });
              } else if (inner.videoMessage) {
                await csock.sendMessage(chat, { video: buf, caption: inner.videoMessage.caption || '' }, { quoted: msg });
              } else if (inner.audioMessage) {
                await csock.sendMessage(chat, { audio: buf, mimetype: inner.audioMessage.mimetype || 'audio/ogg; codecs=opus', ptt: !!inner.audioMessage.ptt }, { quoted: msg });
              } else {
                await csock.sendMessage(chat, { document: buf, mimetype: 'application/octet-stream' }, { quoted: msg });
              }
            } catch (e) {
              await csock.sendMessage(chat, { text: `❌ Media unavailable: ${e.message}` }, { quoted: msg });
            }
            break;
          }

          case 'hddp': {
            const isGroup = chat.endsWith('@g.us');
            const target = isGroup ? chat : csock.user?.id;
            await dpFromMessage(csock, msg, { mode: 'hd', target });
            break;
          }
          case 'fulldp': {
            const isGroup = chat.endsWith('@g.us');
            const target = isGroup ? chat : csock.user?.id;
            await dpFromMessage(csock, msg, { mode: 'full', target });
            break;
          }
          case 'resetwp': await wpCommand(csock, chat, msg, rest, 'reset'); break;
          case 'play': await playCommand(csock, chat, msg, rest); break;
          case 'ytv':
          case 'video': await ytvCommand(csock, chat, msg, rest); break;
          case 'ytdl': await ytdlCommand(csock, chat, msg, rest); break;
          case 'gd':
          case 'gdrive': await gdCommand(csock, chat, msg, rest); break;
          case 'upload': await uploadCommand(csock, chat, msg, rest); break;
          case 'disappearing': await disappearingCommand(csock, chat, msg, rest); break;
          case 'dl':
          case 'download': await dlCommand(csock, chat, msg, rest); break;
          case 'mp3': await mp3Command(csock, chat, msg, rest); break;
          case 'pdl':
          case 'postdl': await pdlCommand(csock, chat, msg, rest); break;
          case 'pdlzip': await pdlzipCommand(csock, chat, msg, rest); break;
          case 'twitter':
          case 'tw': await twitterCommand(csock, chat, msg, rest); break;
          case 'pinterest':
          case 'pin': await pinterestCommand(csock, chat, msg, rest); break;
          case 'threads': await threadsCommand(csock, chat, msg, rest); break;
          case 'reddit': await redditCommand(csock, chat, msg, rest); break;
          case 'youtube':
          case 'yt': await ytvCommand(csock, chat, msg, rest); break;
          case 'yta': await ytaCommand(csock, chat, msg, rest); break;
          case 'textmaker': await textmakerCommand(csock, chat, msg, rest); break;
          case 'gemini': await geminiCommand(csock, chat, msg, rest); break;
          case 'scholar':
          case 'scholor': await scholarCommand(csock, chat, msg, rest); break;
          case 'imagine':
          case 'imagen':
          case 'photo': await photoCommand(csock, chat, msg, rest); break;
          case 'pinchat': await pinchatCommand(csock, chat, msg); break;
          case 'unpinchat': await unpinchatCommand(csock, chat, msg); break;
          case 'pdd': await pddCommand(csock, chat, msg, rest); break;
          case 'songinfo': await songInfoCommand(csock, chat, msg, rest); break;
          case 'prefix': await prefixCommand(csock, chat, msg, rest); break;
          case 'details': await detailsCommand(csock, chat, msg, rest); break;
          case 'settings': await settingsCommand(csock, chat, msg); break;
          case 'forward': await forwardCommand(csock, chat, msg, rest); break;
          case 'ytcookies': await ytcookiesCommand(csock, chat, msg, rest); break;
          case 'fetch': await fetchCommand(csock, chat, msg, rest); break;
          case 'exifwipe':
          case 'sanitize': await exifwipeCommand(csock, chat, msg); break;
          case 'trim': await trimCommand(csock, chat, msg, rest); break;
          case 'tomp3': await tomp3Command(csock, chat, msg); break;
          case 'vn': await vnCommand(csock, chat, msg); break;
          case 'compress': await compressCommand(csock, chat, msg, rest, false); break;
          case 'extracompress': await compressCommand(csock, chat, msg, rest, true); break;
          case 'ocr':
          case 'readtext': await ocrCommand(csock, chat, msg, rest); break;
          case 'barcode': await barcodeCommand(csock, chat, msg, rest); break;
          case 'vcard': await vcardCommand(csock, chat, msg, rest); break;
          case 'tts': await ttsCommand(csock, chat, msg, rest); break;
          case 'speedtest': await speedtestCommand(csock, chat, msg); break;
          case 'npm': await npmCommand(csock, chat, msg, rest); break;
          case 'unroll': await unrollCommand(csock, chat, msg, rest); break;
          case 'web2img':
          case 'webss': await web2imgCommand(csock, chat, msg, rest); break;
          case 'tempmail': await tempmailCommand(csock, chat, msg, rest); break;
          case 'readmail': await readmailCommand(csock, chat, msg, rest); break;
          case 'whatanime': await whatanimeCommand(csock, chat, msg); break;
          case 'githubdiff': await githubdiffCommand(csock, chat, msg, rest); break;
          case 'urban':
          case 'slang':
          case 'gali': await urbanCommand(csock, chat, msg, rest); break;
          case 'waveform': await waveformCommand(csock, chat, msg); break;
          case '8d': await audio8dCommand(csock, chat, msg); break;
          case 'bassboost': await bassboostCommand(csock, chat, msg, rest); break;
          case 'robot': await robotCommand(csock, chat, msg); break;
          case 'vocal': await vocalCommand(csock, chat, msg); break;
          case 'hd':
          case 'enhance': await enhanceCommand(csock, chat, msg); break;
          case 'channelinfo': await channelinfoCommand(csock, chat, msg, rest); break;
          case 'unit': await unitCommand(csock, chat, msg, rest); break;
          case 'commandcount': await commandcountCommand(csock, chat, msg); break;
          case 'meme': await memeCommand(csock, chat, msg, rest); break;
          case 'gclone': await gcloneCommand(csock, chat, msg, rest); break;
          case 'revoke': await revokeCommand(csock, chat, msg); break;
          case 'gshield': await gshieldCommand(csock, chat, msg, rest); break;
          case 'fakereply': await fakereplyCommand(csock, chat, msg, rest); break;
          case 'antipromote': await antipromoteCommand(csock, chat, msg, rest); break;
          case 'antidemote': await antidemoteCommand(csock, chat, msg, rest); break;
          case 'purge': await purgeCommand(csock, chat, msg, rest); break;
          case 'antibot': await antibotCommand(csock, chat, msg, rest); break;
          case 'warn': await warnCommand(csock, chat, msg, rest); break;
          case 'warns': await warnsCommand(csock, chat, msg, rest); break;
          case 'resetwarns': await resetwarnsCommand(csock, chat, msg, rest); break;
          case 'privacy': await privacyCommand(csock, chat, msg, rest); break;
          case 'stealfull': await stealfullCommand(csock, chat, msg, rest); break;
          case 'help':
          case 'menu':
          case 'fitur':
          case 'features': await helpCommand(csock, chat, msg, rest); break;
          case 'islamic':
          case 'hadith': await helpCommand(csock, chat, msg, ['islamic']); break;
          case 'usermanual': await usermanualCommand(csock, chat, msg); break;
          case 'schedule': await scheduleCommand(csock, chat, msg, rest); break;
          case 'nschedule': await nscheduleCommand(csock, chat, msg, rest); break;
          case 'stickerpack':
          case 'sp': await stickerpackCommand(csock, chat, msg, rest); break;
          case 'username': await usernameCommand(csock, chat, msg, rest); break;
          case 'kick': await adminAction(csock, chat, msg, rest, 'remove'); break;
          case 'add': await adminAction(csock, chat, msg, rest, 'add'); break;
          case 'promote': await adminAction(csock, chat, msg, rest, 'promote'); break;
          case 'demote': await adminAction(csock, chat, msg, rest, 'demote'); break;
          case 'antilink': await toggleProtection(csock, chat, msg, rest, 'antilink'); break;
          case 'antispam': await toggleProtection(csock, chat, msg, rest, 'antispam'); break;
          case 'antisticker': await toggleProtection(csock, chat, msg, rest, 'antisticker'); break;
          case 'getpp': await getppCommand(csock, chat, msg, rest); break;
          case 'getjid': await getjidCommand(csock, chat, msg, rest); break;
          case 'presence': await presenceCommand(csock, chat, msg, rest); break;
          case 'activity': await activityCommand(csock, chat, msg, rest); break;
          case 'update': await updateCommand(csock, chat, msg, rest); break;
          case 'currency': await currencyCommand(csock, chat, msg, rest); break;
          case 'qr': await qrCommand(csock, chat, msg, rest); break;
          case 'define': await defineCommand(csock, chat, msg, rest); break;
          case 'weather': await weatherCommand(csock, chat, msg, rest); break;
          case 'shorten':
          case 'tinyurl':
          case 'shorturl': await shortenCommand(csock, chat, msg, rest); break;
          case 'news': await newsCommand(csock, chat, msg, rest); break;
          case 'hackernews':
          case 'hn': await hackernewsCommand(csock, chat, msg); break;
          case 'wiki':
          case 'wikipedia': await wikiCommand(csock, chat, msg, rest); break;
          case 'joke': await jokeCommand(csock, chat, msg); break;
          case 'advice': await adviceCommand(csock, chat, msg); break;
          case 'fact': await factCommand(csock, chat, msg); break;
          case 'prayertimes':
          case 'pts': await prayertimesCommand(csock, chat, msg, rest); break;
          case 'quran': await quranCommand(csock, chat, msg, rest); break;
          case 'sora': await soraCommand(csock, chat, msg, rest); break;
          case 'para': await paraCommand(csock, chat, msg, rest); break;
          case 'muslim': await muslimCommand(csock, chat, msg, rest); break;
          case 'bukhari': await bukhariCommand(csock, chat, msg, rest); break;
          case 'search': {
            if ((rest[0] || '').toLowerCase() === 'quran') {
              await searchQuranCommand(csock, chat, msg, rest.slice(1));
            }
            break;
          }
          case 'pwned': await pwnedCommand(csock, chat, msg, rest); break;
          case 'owner': await ownerCommand(csock, chat, msg, rest); break;
          case 'addowner': await addownerCommand(csock, chat, msg, rest); break;
          case 'delowner': await delownerCommand(csock, chat, msg, rest); break;
          case 'ownerlist': await ownerlistCommand(csock, chat, msg); break;
          case 'setowner': await setownerCommand(csock, chat, msg, rest); break;
          case 'dlcap': await dlcapCommand(csock, chat, msg, rest); break;
          case 'disk': await diskCommand(csock, chat, msg, rest); break;
          case 'cpulimit': await cpulimitCommand(csock, chat, msg, rest); break;
          case 'ramlimit': await ramlimitCommand(csock, chat, msg, rest); break;
          case 'imenu': await imenuCommand(csock, chat, msg, rest); break;
          case 'cpu': await cpuCommand(csock, chat, msg); break;
          case 'gpu': await gpuCommand(csock, chat, msg); break;
          case 'ram': await ramCommand(csock, chat, msg); break;
          case 'rom': await romCommand(csock, chat, msg); break;
          case 'script':
          case 'repo': await scriptCommand(csock, chat, msg); break;
          case 'mode': await modeCommand(csock, chat, msg, rest); break;
          case 'replymode': {
            if (!senderIsOwner) { await sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg }); break; }
            const modeArg = (rest[0] || '').toLowerCase();
            if (modeArg === 'text' || modeArg === 'buttons' || modeArg === 'poll' || modeArg === 'list') {
              setReplyMode(modeArg);
              await sock.sendMessage(chat, { text: `✅ Reply mode set to *${modeArg}*` }, { quoted: msg });
            } else {
              const cur = getReplyMode();
              await sock.sendMessage(chat, { text: `ℹ️ Current reply mode: *${cur}*\n\nUsage:\n• \`${prefix}replymode text\` — numbered replies (default, works on every client)\n• \`${prefix}replymode poll\` — multi-select poll: every newly ticked option runs; the poll stays open and is deleted when its time is up\n• \`${prefix}replymode list\` — one \"Select option\" button that opens a list menu to pick from (may not display on some clients)\n• \`${prefix}replymode buttons\` — native buttons (may show "Waiting for this message" on some clients)` }, { quoted: msg });
            }
            break;
          }
          case 'relocation':
          case 'reqlocation': await reqlocationCommand(csock, chat, msg); break;
          case 'quransearch':
          case 'qs': await quransearchCommand(csock, chat, msg, rest); break;
          case 'hadeessearch':
          case 'hs': await hadeessearchCommand(csock, chat, msg, rest); break;
          case 'islamsearch':
          case 'is': await islamsearchCommand(csock, chat, msg, rest); break;
          case 'book':
          case 'books': await bookCommand(csock, chat, msg, rest); break;
          case 'img':
          case 'image': await imageCommand(csock, chat, msg, rest); break;
          case 'movie': await movieCommand(csock, chat, msg, rest); break;
          case 'lyrics': await lyricsCommand(csock, chat, msg, rest); break;
          case 'ppt': await pptCommand(csock, chat, msg, rest); break;
          case 'couplepp': await coupleppCommand(csock, chat, msg, rest); break;
          case 'welcome': await welcomeCommand(csock, chat, msg, rest); break;
          case 'goodbye': await goodbyeCommand(csock, chat, msg, rest); break;
          case 'kickall': await kickallCommand(csock, chat, msg, rest); break;
          case 'kickcc': await kickccCommand(csock, chat, msg, rest); break;
          case 'setdesc':
          case 'setgdesc': await setgdescCommand(csock, chat, msg, rest); break;
          case 'setgpp': await setgppCommand(csock, chat, msg, rest); break;
          case 'open': await openCommand(csock, chat, msg); break;
          case 'close': await closeCommand(csock, chat, msg); break;
          case 'tag':
          case 'tagall': await tagallCommand(csock, chat, msg, rest); break;
          case 'hidetag': await hidetagCommand(csock, chat, msg, rest); break;
          case 'approveall': await approveallCommand(csock, chat, msg, rest); break;
          case 'declineall': await declineallCommand(csock, chat, msg, rest); break;
          case 'leave': await leaveCommand(csock, chat, msg, rest); break;
          case 'join': await joinCommand(csock, chat, msg, rest); break;
          case 'mute': await muteCommand(csock, chat, msg, rest); break;
          case 'unmute': await unmuteCommand(csock, chat, msg); break;
          case 'archive': await archiveCommand(csock, chat, msg); break;
          case 'unarchive': await unarchiveCommand(csock, chat, msg); break;
          case 'clearchat': await clearchatCommand(csock, chat, msg); break;
          case 'rejectcalls': await rejectcallsCommand(csock, chat, msg, rest); break;
          case 'getpair': await getpairCommand(csock, chat, msg, rest); break;
          case 'setsession': await setsessionCommand(csock, chat, msg, rest); break;
          case 'addsession': await addsessionCommand(csock, chat, msg, rest); break;
          case 'install': await installCommand(csock, chat, msg, rest); break;
          case 'uninstall': await uninstallCommand(csock, chat, msg, rest); break;
          case 'delsession': await delsessionCommand(csock, chat, msg, rest); break;
          case 'setvar': await setvarCommand(csock, chat, msg, rest); break;
          case 'getvar': await getvarCommand(csock, chat, msg, rest); break;
          case 'delvar': await delvarCommand(csock, chat, msg, rest); break;
          case 'block': await blockCommand(csock, chat, msg, rest); break;
          case 'unblock': await unblockCommand(csock, chat, msg, rest); break;
          case 'blocklist': await blocklistCommand(csock, chat, msg); break;
          case 'unblockall': await unblockallCommand(csock, chat, msg); break;
          case 'setstatus': await setstatusCommand(csock, chat, msg, rest); break;
          case 'getstatus': await getstatusCommand(csock, chat, msg, rest); break;
          case 'setpp': await setppCommand(csock, chat, msg, rest); break;
          case 'setabout': await setaboutCommand(csock, chat, msg, rest); break;
          case 'chatstats': await chatstatsCommand(csock, chat, msg, rest); break;
          case 'gitdl': await gitdlCommand(csock, chat, msg, rest); break;
          case 'mfdl': await mfdlCommand(csock, chat, msg, rest); break;
          case 'ig':
          case 'insta':
          case 'instagram':
          case 'igpost': await igCommand(csock, chat, msg, rest); break;
          case 'tiktok':
          case 'tiktokpost': await tiktokCommand(csock, chat, msg, rest); break;
          case 'fb':
          case 'fbpost': await fbCommand(csock, chat, msg, rest); break;
          case 'stalk': await stalkCommand(csock, chat, msg, rest); break;
          case 'noaction': await noactionCommand(csock, chat, msg, rest); break;
          case 'statusalert': await statusalertCommand(csock, chat, msg, rest); break;
          case 'watch': await watchCommand(csock, chat, msg, rest); break;
          case 'ginfo': await ginfoCommand(csock, chat, msg, rest); break;
          case 'sticker':
          case 's': await stickerCommand(csock, chat, msg, rest); break;
          case 'toimg': await toimgCommand(csock, chat, msg, rest); break;
          case 'tovid': await tovidCommand(csock, chat, msg, rest); break;
          case 'fancy': await fancyCommand(csock, chat, msg, rest); break;
          case 'dice': await diceCommand(csock, chat, msg, rest); break;
          case 'coin': await coinCommand(csock, chat, msg, rest); break;
          case 'url': await urlCommand(csock, chat, msg, rest); break;
          default: break;
        }
      } catch (e) {
        cmdFailed = true;
        console.error('[dispatch]', verb, e);
        await reactMsg(sock, chat, msg.key, EMOJIS.FAILED);
        try { await sock.sendMessage(chat, { text: `⚠️ *command failed*\n\n\`${verb}\` — ${e.message}` }, { quoted: msg }); } catch {}
      } finally {
        if (!cmdFailed && KNOWN.has(verb) && !['play', 'ytv', 'video', 'ytdl', 'yt', 'yta', 'youtube', 'dl', 'download', 'mp3', 'pdl', 'pdlzip', 'url', 'gd', 'gdrive', 'upload'].includes(verb)) {
          await reactMsg(sock, chat, msg.key, EMOJIS.SUCCESS);
        }
      }
    } catch (e) { console.error('[dispatch:outer]', e); }
  }
}

export async function dispatchUpdate(sock, update) {
  const list = Array.isArray(update) ? update : [update];
  for (const u of list) {
    try {
      if (!u?.key) continue;
      const upd = u.update || {};
      const outerMsg = upd.message || u.message;
      if (upd.messageStubType === WAMessageStubType.REVOKE || upd.message === null) {
        await revealDelete(sock, { key: u.key, participant: u.participant || u.key.participant, message: { protocolMessage: { type: 0, key: u.key } } });
        continue;
      }
      if (!outerMsg) continue;
      if (outerMsg.secretEncryptedMessage?.secretEncType === 2) {
        await revealSecretEdit(sock, { key: u.key, participant: u.participant || u.key.participant, message: { secretEncryptedMessage: outerMsg.secretEncryptedMessage } });
        continue;
      }
      if (outerMsg.protocolMessage) {
        const pm = outerMsg.protocolMessage;
        const envelope = { key: u.key, participant: u.participant || u.key.participant, message: { protocolMessage: pm } };
        if (pm.type === 14 || pm.type === 'MESSAGE_EDIT') await revealEdit(sock, envelope);
        else if (pm.type === 0 || pm.type === 'REVOKE') await revealDelete(sock, envelope);
        continue;
      }
      const editedWrapper = outerMsg.editedMessage;
      if (editedWrapper) {
        const recoveredId = editedWrapper.key?.id || u.key?.id || null;
        const originalKey = { ...u.key, id: recoveredId };
        await revealEdit(sock, { key: originalKey, participant: u.participant || u.key.participant, message: { protocolMessage: { type: 14, key: originalKey, editedMessage: editedWrapper.message || editedWrapper } } });
      }
    } catch (e) { console.error('[dispatchUpdate]', e.message); }
  }
}

export async function dispatchStatus(sock, payload) {
  // Hanya status sekali lihat yang diambil; status biasa tidak disimpan/dikirim.
  try { await lurkTick(sock, payload); } catch (e) { console.error('[dispatchStatus]', e); }
}
