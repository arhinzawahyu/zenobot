# Optional features (install on demand)

To run comfortably on small servers (500 MB RAM), rarely used features are **not installed by default**.
Their code is in the bot; only their npm packages are left out. Social-media and YouTube downloaders are
always installed.

| Name | Feature | Commands | Extra RAM while it runs (estimate) |
|------|---------|----------|------------------------------------|
| `ppt` | PowerPoint maker | `.ppt` | ~60 MB |
| `movie` | Full movie & series catalogue (public-domain titles work without it) | `.movie`, `.series` | ~90 MB |
| `ocr` | Offline text-from-image (Gemini OCR works without it) | `.ocr`, `.readtext` | ~250 MB |
| `barcode` | Barcode / QR maker | `.barcode` | ~25 MB |
| `textfx` | Text-effect logos (ephoto360) | `.textmaker`, `.neon`, `.glitch`, … | ~40 MB |

Using one of these commands without the package answers:
`📦 PowerPoint maker is not installed. Use .install ppt to add it (uses about 60 MB of RAM while it runs).`

## Commands (owner only)

- `.install` — list every optional feature and whether it is installed
- `.install ppt` — install one (several at once: `.install ppt barcode`)
- `.uninstall ppt` — remove it again (restart the bot to give the memory back)

Packages are stored in `optional-packages/` (not in `node_modules/`), so a normal `npm install` or an update never
deletes them. Installing needs internet access and about 150 MB of free memory for a minute — install one feature
at a time. The RAM figures are rough estimates, not measurements.
