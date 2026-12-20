Backport of qadeerxtechxbaileys 7.0.0-rc18 / RedxBaileys Android support into Baileys 7.0.0-rc.14

Changed files (copy over your project, same paths):
  scripts/apply-android-patch.js   NEW  - 7 edits to node_modules/@whiskeysockets/baileys (see header of the file)
  core/wa-identity.js              browser tuple = ['Chrome','Android','15']  (= Browsers.androidPhone('Chrome'))
  start.js                         removed the old runtime patch import
  package.json                     android patch first; old apply-pairing-display-patch.js removed from the chains
                                   (the fork shows "Chrome (Android)" as pairing display, not "Chrome (Ubuntu)")

DELETE from your project:  core/baileys-android-patch.js   (old runtime hack)

Then:
  1. If you used the previous zip:  node scripts/apply-android-patch.js --revert   (before step 2)
  2. npm install   (or: node scripts/apply-android-patch.js)   -> expect 7x "applied" (or "already present")
  3. delete the old / half-made session (auth) folder - identity is fixed at pairing time
  4. npm start and request a NEW pairing code
Undo: node scripts/apply-android-patch.js --revert
If a line says SKIPPED, send me that line.
