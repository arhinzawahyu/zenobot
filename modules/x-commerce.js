// ─────────────────────────────────────────────
// Zenobyza · modules/x-commerce.js
//   .catalog [number]      → products of a business account (default: the bot's own)
//   .collections [number]  → catalog collections
//   .community list | create <name> | <description> | link <community id> | unlink <community id>
//              | groups [community id] | leave <community id> confirm
// Uses the Baileys 7.2.4 catalog and community calls.
// ─────────────────────────────────────────────
import { reply, isGroup, targetJid, prefix } from '../lib/x.js';

const why = (e) => String(e?.message || e).slice(0, 160);
const self = (sock) => `${String(sock.user?.id || '').split(':')[0].split('@')[0]}@s.whatsapp.net`;
const communityId = (v) => {
  const id = String(v || '').trim();
  if (!id) return null;
  return id.endsWith('@g.us') ? id : /^\d{10,}(-\d+)?$/.test(id) ? `${id}@g.us` : null;
};

// WhatsApp stores catalog prices ×1000.
const price = (p) => (Number(p.price) > 0 ? `${(Number(p.price) / 1000).toLocaleString('en-US')} ${p.currency || ''}`.trim() : '—');
const line = (p, i) => `${i + 1}. *${p.name || 'Unnamed'}* — ${price(p)}${p.url ? `\n${p.url}` : ''}`;

export async function catalog(sock, chat, msg, args = []) {
  const jid = targetJid(msg, args) || self(sock);
  if (typeof sock.getCatalog !== 'function') return reply(sock, chat, msg, '⚠️ This Baileys build has no catalog support.');
  try {
    const { products = [] } = await sock.getCatalog({ jid, limit: 10 });
    if (!products.length) return reply(sock, chat, msg, '🛍️ No products found (not a business account, or the catalog is empty).');
    return reply(sock, chat, msg, `🛍️ *Catalog* (${products.length})\n\n${products.map(line).join('\n\n')}`);
  } catch (e) { return reply(sock, chat, msg, `⚠️ Could not load the catalog: ${why(e)}`); }
}

export async function collections(sock, chat, msg, args = []) {
  const jid = targetJid(msg, args) || self(sock);
  if (typeof sock.getCollections !== 'function') return reply(sock, chat, msg, '⚠️ This Baileys build has no collections support.');
  try {
    const { collections: list = [] } = await sock.getCollections(jid, 10);
    if (!list.length) return reply(sock, chat, msg, '🗂️ No collections found.');
    const text = list.map((c) => `*${c.name || 'Unnamed'}* (${c.products?.length || 0})\n${(c.products || []).slice(0, 5).map(line).join('\n')}`).join('\n\n');
    return reply(sock, chat, msg, `🗂️ *Collections*\n\n${text}`);
  } catch (e) { return reply(sock, chat, msg, `⚠️ Could not load collections: ${why(e)}`); }
}

export async function community(sock, chat, msg, args = []) {
  const [sub = '', ...rest] = args;
  const help = () => reply(sock, chat, msg, [
    '🏘️ *community*', '',
    `\`${prefix()}community list\``,
    `\`${prefix()}community create Name | Description\``,
    `\`${prefix()}community link <community id>\` (inside the group)`,
    `\`${prefix()}community unlink <community id>\` (inside the group)`,
    `\`${prefix()}community groups <community id>\``,
    `\`${prefix()}community leave <community id> confirm\``,
  ].join('\n'));
  try {
    switch (sub.toLowerCase()) {
      case 'list': {
        const all = Object.values(await sock.communityFetchAllParticipating());
        return reply(sock, chat, msg, all.length ? `🏘️ *Communities*\n\n${all.map((c) => `• ${c.subject}\n\`${c.id}\``).join('\n')}` : '🏘️ No communities.');
      }
      case 'create': {
        const [name, ...desc] = rest.join(' ').split('|').map((s) => s.trim());
        if (!name) return help();
        const meta = await sock.communityCreate(name, desc.join(' | '));
        return reply(sock, chat, msg, `✅ Community created${meta?.id ? `\n\`${meta.id}\`` : ''}`);
      }
      case 'link':
      case 'unlink': {
        const parent = communityId(rest[0]);
        if (!parent || !isGroup(chat)) return help();
        const link = sub.toLowerCase() === 'link';
        await sock[link ? 'communityLinkGroup' : 'communityUnlinkGroup'](chat, parent);
        return reply(sock, chat, msg, link ? '✅ Group linked to the community.' : '✅ Group unlinked.');
      }
      case 'groups': {
        const id = communityId(rest[0]) || (isGroup(chat) ? chat : null);
        if (!id) return help();
        const { linkedGroups = [] } = await sock.communityFetchLinkedGroups(id);
        return reply(sock, chat, msg, linkedGroups.length ? `🏘️ *Linked groups*\n\n${linkedGroups.map((g) => `• ${g.subject}`).join('\n')}` : '🏘️ No linked groups.');
      }
      case 'leave': {
        const id = communityId(rest[0]);
        if (!id || rest[1]?.toLowerCase() !== 'confirm') return help();
        await sock.communityLeave(id);
        return reply(sock, chat, msg, '✅ Left the community.');
      }
      default: return help();
    }
  } catch (e) { return reply(sock, chat, msg, `⚠️ Community action failed: ${why(e)}`); }
}
