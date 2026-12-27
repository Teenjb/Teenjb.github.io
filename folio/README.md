# Folio for the web

Folio runs locally under `/folio/`. Open the site over HTTPS or localhost and wait for **Settings → Ready offline** before disconnecting. Use the browser’s Install or Add to Home Screen command to launch it separately.

- Import a PDF or an unencrypted EPUB. Only optional language pack downloads contact an external service. The app ships with English and Indonesian OCR.
- Review extracted text, headings, tables, lists and illustrations. Change the cover, metadata and contents in **Book details**. EPUB import converts supported content to editable blocks. Export rebuilds the EPUB, so custom styles, scripts, multimedia and exact layouts may change.
- Keep the tab open during conversion. If interrupted, reopen the project and select **Resume**. Completed PDF pages and their images are committed together.
- Changes save after two idle seconds, at a 30-second checkpoint and before navigation or export. Wait for **Saved** before closing. Edit a project in one tab at a time.
- Projects and Trash live in the current browser profile and origin. Clearing site data, storage eviction or closing a private session can remove them. Export important books. There is no automatic sync with desktop Folio or other devices.

## Development

See the [site instructions](../README.md) for the assembled preview. From this folder run

```sh
npm ci
npm run build
npx playwright-core install chromium webkit
npm test
BROWSER=webkit npm test
```

The browser tests use generated fixtures and an ephemeral local server. The offline test shuts the server down before importing, saving, restoring and exporting a project. Set `CHROME_PATH` to test a specific Chromium executable.

The web port uses a snapshot of Folio desktop 1.9.3. The ProseMirror editor, rich text, heading detection, structure analysis, markup and design assets are shared by copying their source here. No desktop checkout is required for builds. Keep browser changes in this folder. Compare shared modules against desktop when updating them.

`src/api.js` adapts the renderer to browser files and IndexedDB. PDF.js and Tesseract use locally packaged workers. EPUB processing runs in a module worker. The build hashes the static files into the service worker cache version. Close all Folio tabs and reopen to activate an updated worker.
