// ─────────────────────────────────────────────
// Zenobyza · modules/usermanual.js
// Dynamic PDF downloader for official bot user manual
// ─────────────────────────────────────────────
import { fetchBuffer } from '../lib/net.js';

const MANUAL_URL = String(process.env.ZENO_MANUAL_URL || '').trim();
const REPO_URL = 'https://github.com/arhinzawahyu/zenobot';
const DOCS_URL = `${REPO_URL}/tree/master/docs`;

export async function usermanualCommand(sock, chat, msg) {
  if (!MANUAL_URL) {
    await sock.sendMessage(chat, {
      text: `📖 *Zenobyza Manual*\n\nREADME: ${REPO_URL}#readme\nDocs: ${DOCS_URL}\n\n(Owners can host a PDF and set \`ZENO_MANUAL_URL\` to send it as a document.)`
    }, { quoted: msg });
    return;
  }

  const statusMsg = await sock.sendMessage(chat, {
    text: '📄 *Fetching Zenobyza Manual PDF…*'
  }, { quoted: msg });

  try {
    const pdfBuffer = await fetchBuffer(MANUAL_URL, { timeout: 20000, maxBytes: 50 * 1024 * 1024 });

    if (!pdfBuffer || pdfBuffer.length < 1024) {
      throw new Error('Downloaded PDF manual is empty or invalid.');
    }

    await sock.sendMessage(
      chat,
      {
        document: pdfBuffer,
        mimetype: 'application/pdf',
        fileName: 'Zenobyza_Manual.pdf',
        caption: '📄 *Zenobyza — User Manual*\n\nProvided by Zenobyza',
      },
      { quoted: msg }
    );

    await sock.sendMessage(chat, {
      text: '✅ *User Manual sent successfully!*',
      edit: statusMsg.key
    }).catch(() => {});

  } catch (e) {
    console.error('[usermanualCommand]', e);
    const errText = `⚠️ *Failed to download user manual:* ${e.message}`;
    await sock.sendMessage(chat, {
      text: errText,
      edit: statusMsg.key
    }).catch(() => {
      sock.sendMessage(chat, { text: errText }, { quoted: msg }).catch(() => {});
    });
  }
}
