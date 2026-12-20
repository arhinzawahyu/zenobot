# ZenoBot vs Levanter, Knight Bot and other Baileys bots

[← All docs](./README.md) · See also: [feature-by-feature comparison](./zenobot-vs-other-whatsapp-bots.md)

**Snapshot date: 18 December 2026.** Bots change quickly. Every row below says whether it was **verified** (read from a repository, package file or page) or **not verified** (could not be confirmed in this review). If a row matters to you, use the [checklist at the bottom](#check-it-yourself-in-two-minutes) and verify it yourself.

## The short answer

Judged on four things that matter when you pick a bot to run for months:

1. **Open source** with a permissive licence
2. **Stock Baileys**: the upstream `@whiskeysockets/baileys` package from npm, not a private fork
3. **Actively maintained**: tracks new Baileys releases and fixes breakage
4. **Free support** from the maintainer

**ZenoBot is, in our assessment, almost the best open-source choice in this niche**: it is the one in this comparison where all four are evidenced in the repository itself. That is a claim about this specific combination, not about every possible feature. Where another bot is better, this page says so ([next section](#where-the-others-win)).

## Scorecard

| Criterion | ZenoBot | Levanter | Knight Bot | Atlas-MD |
|---|---|---|---|---|
| **Licence** | MIT (verified, `LICENSE`) | ISC (verified, `package.json` of a public mirror) | MIT (verified, README) | Not verified |
| **Baileys source** | Upstream npm package, pinned exactly: `@whiskeysockets/baileys` **7.2.4** (verified, `package.json`) | Own fork pulled from a private Bitbucket repo (verified in a mirrored `package.json`, v3.4.1; check current `main`) | Not verified | Not verified |
| **Maintained** | Five tagged releases in the changelog, v2.2.0 to v2.6.0, plus 21 test files (verified in repo). Commit dates not checked here | Last push 18 Aug 2026 per a GitTrend snapshot (third-party) | Not verified; a third-party index showed an old last-push date, so check the commit history | Not verified |
| **Free support** | Documented free WhatsApp support from the maintainer, plus GitHub issues ([Support](./support.md)) | Not verified in this review | Telegram and WhatsApp community links in the README; response time not measured | Not verified |
| **Pairing method** | 8-character pairing code, no QR (verified) | QR scan to get a `SESSION_ID`, or scan in the terminal (verified, README) | QR in the terminal (verified, README), with a pair-code option credited | QR with a session ID (verified, README) |
| **Multi-session** | Yes, add from inside WhatsApp with `.addsession` (verified) | Yes, multiple sessions per deployment (verified, README) | Not verified | Not verified |
| **Setup effort** | One file (`index.js`) or one-click launchers | Clone, `yarn install`, `config.env` | Clone, `npm install`, `node index.js` | Fork, then Repl.it, Heroku, Koyeb or Railway; MongoDB URL needed on some hosts |
| **Focus** | All-round: recovery tools, downloaders, group admin, AI, Islamic tools | All-round user bot with plugins and an HTTP API | Group management, tagging, anti-link, warnings, small games | Feature-packed general bot |

"Not verified" is not a criticism. It means this review could not confirm the fact.

## Where the others win

An honest comparison needs this section.

- **Community size.** Levanter's public page shows about 2.3k stars and 7.5k forks (third-party GitTrend, snapshot). More users means more third-party plugins, tutorials and forks to learn from.
- **Plugin ecosystem.** Levanter has a documented plugin system, and its wiki has a plugin page. ZenoBot is a single bundled bot; it is extended by editing modules, not by installing community plugins.
- **Simplicity of scope.** Knight Bot is deliberately small: "a simple WhatsApp bot to manage groups". If you only need tag-all, anti-link and warnings, a smaller codebase is easier to read and audit.
- **Heroku-style one-click deploys.** Levanter and Atlas-MD lean on deploy buttons for Heroku, Koyeb and Render. ZenoBot's own route is a single file, a launcher or a Session ID, with Docker and cloud steps in the [deployment guide](./whatsapp-bot-deployment.md).
- **Track record.** Older bots have been through more WhatsApp protocol changes in the wild.

## Why stock Baileys matters

When a bot depends on a private fork, every upstream fix has to be merged by that one maintainer before you get it. The upstream project publishes security advisories, and its own notice says versions below 7.0.1 are vulnerable to multiple GHSAs, so being on a current upstream release is a security matter, not just a convenience. ZenoBot pins the upstream package and applies only small, reversible local patches (custom pairing codes and the Android companion identity, in `scripts/`). The legacy rc.14 decrypt patch does nothing on 7.2.x. These are patches on top of the npm package, not a fork you have to track.

## What ZenoBot does not try to be

- It is **not** the official WhatsApp Business API. It is an unofficial client, and automation can get an account restricted. See the warning in the [README](../README.md#overview).
- It is **not** a bulk or marketing sender.
- It does **not** have a community plugin store.
- "Almost the best" is deliberate wording. No bot is best for everyone, and the right choice depends on your priorities.

## Which one should you pick?

| If you want | Pick |
|---|---|
| Stock Baileys, one-file setup, pairing code, recovery tools, free direct support | **ZenoBot** |
| A large plugin ecosystem and an HTTP API | Levanter |
| A small group-admin bot you can read in an afternoon | Knight Bot |
| A bot for a 256 MB host | [ZenoBot Lite](./lite-and-hosting.md) |
| Meta-approved business messaging | The official WhatsApp Cloud API |

## Check it yourself in two minutes

Run these against any bot you are considering:

```bash
# 1. Which Baileys does it use? A git URL or an unfamiliar package name means a fork.
grep -n "baileys" package.json

# 2. Is it recent? Look at the last commit date and release notes.
git log -1 --format=%cd

# 3. Is the lockfile in step with package.json? (should print nothing)
npm ls --package-lock-only 2>&1 | grep -i "invalid\|missing\|extraneous"

# 4. Licence
head -3 LICENSE
```

Then send the maintainer one real question and see how long a useful answer takes. That is the only honest test of "free support".

## Sources and method

- ZenoBot facts: this repository (`package.json`, `LICENSE`, `docs/`, `scripts/`, `test/`).
- Levanter: its public GitHub README and wiki, a mirrored `package.json`, and a GitTrend page for stars and last push.
- Knight Bot: its public README and an ecosyste.ms index of the repository.
- Atlas-MD: its public README.
- Baileys security note: the upstream project's published notice, as quoted by npm security scanners.

Spotted a mistake about another bot? Open an issue or send a pull request and it will be corrected. Everyone building in this space is doing hard work, and the goal is an accurate table, not a win.
