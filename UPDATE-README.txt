ZENOBOT MICRO UPDATE — view-once fix + Android device identity
1. Copy everything in this zip over your bot folder (same paths, overwrite).
2. Run:  node scripts/apply-baileys-patch.js   (also runs automatically on npm start)
   It upgrades the installed Baileys patch in place; expect "upgraded: ... view-once stub handling".
3. Restart the bot.
Device name (Android) only applies to NEW pairings — re-link a session to see it.
Undo Baileys patch: node scripts/apply-baileys-patch.js --revert
