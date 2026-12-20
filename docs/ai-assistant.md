# AI chat, auto-reply and assistant

ZenoBot has a built-in AI. It remembers every person who talks to it, knows the whole bot (every command, setting and guide) and can answer "how do I…?" questions with the exact command.

## `.bot` — ask the AI

- `.bot <question>` — ask anything. Example: `.bot how do I make a sticker from a video?`
- Reply to a message with `.bot` to ask about that message.
- The bot stores a short chat history **per person** (not per chat), so it keeps the conversation going and learns who you are.
- If you tell it your name or something about yourself ("I'm Ali, I study in Lahore"), it remembers it for later answers.
- `.bot memory` — shows what it remembers about you · `.bot forget` — deletes everything about you · `.bot reset` — starts a fresh conversation (keeps your name and facts).

## Choosing the AI engine (owner)

| Command | Engine | Needs a key? |
|---------|--------|--------------|
| `.bot ai free` | Free keyless engines | No |
| `.bot ai gpt` | GPT (OpenAI) | Yes — `.bot key gpt <key>` |
| `.bot ai gemini` | Google Gemini | Yes — `.bot key gemini <key>` (free key: aistudio.google.com/apikey) |
| `.bot ai groq` | Groq (many free models) | Yes — `.bot key groq <key>` (free key: console.groq.com) |
| `.bot ai auto` | Groq → Gemini → Free, whatever has a key | Optional |

`.bot status` shows the current engine and which keys are set. The command message that contains a key is deleted when WhatsApp allows it.
If the chosen engine fails or has no key yet, the free engine answers as a backup.
GPT extras (`.setvar`): `OPENAI_MODEL` (default `gpt-4o-mini`) and `OPENAI_BASE_URL` for OpenAI-compatible servers.

## `.bot auto` — answer every message in a chat

- `.bot auto on` — the bot answers **every** message in this chat. In a group, each person gets their own memory. Group admins/owner only.
- `.bot auto mention` — only when someone replies to the bot, tags it or says "ZenoBot".
- `.bot auto off` — stop. `.bot auto` shows the status.
Auto-reply works for everyone in the chat where it is switched on (independent of `.mode`). It has built-in limits (per person and per chat) so it can't spam or loop with another bot.

## `.assistant` — your AI assistant in private chats (owner)

- `.assistant on` — in **private** chats the bot answers every message from people who **use the bot** (they have sent it a command before). On first contact it introduces itself as your AI assistant. People who never used the bot are ignored.
- `.assistant private on` — also handle **everybody** who messages you privately with something other than a command: it introduces itself, helps them, and tells you when someone needs you.
- `.assistant notify on|off` — get a message when the AI passes something on to you.
- `.assistant ainame <name>` — change what the assistant calls itself (default ZenoBot; `.assistant ainame clear` restores it).
- `.assistant name <your name>` — the name it uses for you ("the AI assistant of …").
- `.assistant info <text>` — your instructions, e.g. "I'm busy until 6pm; for orders ask for the order number".
- `.assistant off` — switch off. No private chat is sent to the AI or answered automatically (this also removes private-chat `.bot auto`). Groups are never touched by the assistant.
The assistant never pretends to be you, never shares your personal details and never makes promises on your behalf.

## Privacy and limits

Each person's memory is a small file in the bot's state folder (`aichat/`); only the last 16 messages and up to 25 short facts are kept. It never saves passwords, card/ID numbers or sensitive details. People can delete their data with `.bot forget`.
