# HairSwap Chrome Extension

Realtime hairstyle try-on Chrome extension powered by Decart **Lucy** (`lucy-latest`).

## What it does

- Floating widget on any webpage
- Opens into the Figma-matched camera UI and auto-starts webcam
- Connects the live camera to Decart Lucy over WebRTC
- Drag / browse / click a hairstyle reference image to apply it live
- Shows shimmer while preparing/applying, then streams the edited result

## Setup

1. Copy `background/bootstrap-key.example.js` to `background/bootstrap-key.js` and paste your Decart API key (`dct_…`), **or** open the extension Options page and save the key there.
2. If you need to rebuild the SDK bundle:

```bash
npm install
npm run build
```

3. Open `chrome://extensions`
4. Enable **Developer mode**
5. Click **Load unpacked** and select this folder
6. Allow camera access when the widget opens

## How to test

1. Open any site with hairstyle images
2. Click the HairSwap bubble
3. Allow webcam access
4. Drag an image onto the widget, use **Browse files**, or click a page image
5. Wait for the shimmer to finish — Lucy should stream the hairstyle try-on into the preview

## Project structure

- `manifest.json` — MV3 extension config
- `background/service-worker.js` — API key storage + Decart client-token minting
- `options/` — settings UI for the Decart API key
- `vendor/decart-sdk.js` — bundled `@decartai/sdk`
- `content/lucy-client.js` — Lucy realtime session helper
- `content/runtime.js` — selection/normalization + apply pipeline
- `content/widget.js` / `content/widget.css` — floating UI
- `content/content.js` — page image hover/click selection

## Security notes

- Your permanent Decart key stays in extension storage / local bootstrap file
- Pages only receive short-lived Decart client tokens (`ek_…`)
- Do not commit `background/bootstrap-key.js`
- If a key was shared in chat, rotate it on [platform.decart.ai](https://platform.decart.ai) after setup
