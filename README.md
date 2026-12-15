# Chat to PDF Exporter 1.2.0

Download a searchable PDF or Markdown file from a ChatGPT chat in one popup. Chrome 130 or later. No sign-in to another service, build step, server, analytics, network calls or remote fonts.

Version 1.2.0 adds dark PDF pages and a faster image setting. Both switches default to on and are remembered locally. The popup itself follows your system appearance.

## Install or update

- **Existing unpacked installation with the updated folder** — Open `chrome://extensions`, click the circular reload arrow on Chat to PDF Exporter, then refresh the ChatGPT tab. Check that the popup shows **v1.2.0**.
- **New install or a different folder** — Extract the ZIP and keep it in a permanent location. Open `chrome://extensions`, enable **Developer mode**, disable any older copy, click **Load unpacked**, and choose the folder containing `manifest.json`. Refresh the ChatGPT tab.

## Download

1. Open a conversation on `https://chatgpt.com` or `https://chat.openai.com`. Let the answer and images finish loading.
2. Click the extension icon. Use **Entire chat** or **Select messages**. The checkbox beside the count selects or clears all. The selection uses the snapshot taken when the picker opened.
3. Leave **Dark PDF** on for charcoal pages, light text, shaded tables and code, and distinct speaker labels. Turn it off for white paper. The selected theme is part of the PDF and remains visible in a light viewer. Photos and diagrams with their own opaque backgrounds retain their colors. Transparent SVG diagrams with recognized text can adapt to the dark background.
4. **Faster export** limits the size of embedded images and uses more JPEG compression. Turn it off for fine diagram labels or high-resolution photos. Searchable PDF text has the same quality either way. Neither switch changes Markdown.
5. Click **Download PDF** once and keep the popup open during processing. The extension requests one download. There is no print dialog or preview tab. The popup reports an image count when visuals are present.
6. Find the PDF in your Chrome downloads. If Chrome prompts for a save location, open `chrome://settings/downloads` and turn off **Ask where to save each file before downloading** if you prefer. This is a browser-wide setting. The extension does not change Chrome preferences or bypass download restrictions.

The settings button controls A4 or Letter paper, 10–14 pt text and optional message timestamps. Timestamps appear only if a time element is available. The export date is always included. **Export to Markdown** uses captions in place of image files.

## Performance

The exporter prepares up to two visuals within a message at a time and places them in conversation order. Photos read from the page canvas are compressed once. Faster export targets 1200 px wide for SVGs with a 1440 px longest edge and caps page photos at 1280 px. With it off, diagrams can reach 2400 px and page photos 2200 px. Very long chats and dense graphics still take time. Switching page color alone does not speed up the export.

## Visuals and layout

- The PDF preserves the order of headings, paragraphs, code, tables, lists, quotes, images and diagrams. Text uses PDF text operators. Images are separate embedded graphics. Words inside an image are not OCRed or guaranteed selectable.
- The extractor identifies content-sized images, inline SVG and canvas elements. Embedded SVG images are decoded locally. Available photos and diagrams are placed inside their source message. Nearby small photos can share a row. A diagram stays together on one sheet. Long code lines wrap. Tables split by row when possible. Tables wider than nine columns use a compact text layout.
- Under the offline rule, a photo may be visible in Chrome but unavailable to the extension. Chrome can prevent access to cross-origin pixels. A blocked, unloaded, oversized or unreadable visual gets a numbered **unavailable offline** marker. Its supplied alt text or accessible label appears at the end of the PDF. The exporter never retries a remote URL. A generated or uploaded photo may be affected by this rule too.
- Tiny icons, hidden controls, CSS backgrounds, embedded websites, audio, video and interactive widgets are outside the static export. SVG styling inherited from the webpage and some complex diagrams may look different. Animated images become stills. Common KaTeX expressions are converted to searchable plain text. Complex formulas may lose formatting or appear as TeX. SVG labels use contrasting outlines and adjust to simple dark and light boxes. Repeated letter, term and definition cards are grouped in a table. Raster image colors stay unchanged. Font coverage and shaping for non-Latin text and emoji depend on the system.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Old popup or print dialog | Disable duplicate copies. Reload the extension and ChatGPT. The new primary button says Download PDF. |
| No messages | Check the selected tab and site access. Wait for the chat to load and retry. The heading fallback recognizes English “You said” and “ChatGPT said” labels. |
| Missing turns | Scroll up to load earlier turns and check the picker. Only turns in the page can be exported. If ChatGPT removes earlier ones, use separate selected exports. Gaps cannot always be detected. |
| Unavailable visual | Scroll the image into view, wait for loading, reopen the popup and retry. A cross-origin restriction may still prevent access. |
| No file | Keep the popup active until processing finishes. Check Chrome’s downloads list and browser policies. The extension can report a download request, not confirm the final file path. |
| Large export | Leave the popup open. For very large conversations, select smaller groups. Chrome messaging and device memory still impose limits. |

## Privacy and permissions

The only API permission is `storage`. The two HTTPS host permissions provide access to the ChatGPT hosts only. No tabs, downloads, scripting, debugger or all-sites permission is requested. The extension does not use the clipboard, send data to a server, request the chat API or retrieve image URLs.

Messages are read on demand. The popup creates the PDF in memory and sends a local Blob to Chrome’s normal download handler. Only the selected messages are rendered. Only the selected images are requested from the original page. The page-side image references are cleared at the next extraction, on page unload or after a ten-minute timeout. Selection data disappears with the popup. Chat data is no longer written to extension storage. Only preferences persist. Startup removes abandoned 1.0.x export jobs older than ten minutes. Downloaded files and Chrome history remain under your control.

The sanitizer reconstructs allowed HTML as fresh elements. HTTP(S) links are validated before use. The extension never inserts untrusted HTML or SVG as active markup. Visual markers reference only a matching message’s IDs. Image decoding uses local data and a canvas. Local links in the PDF can open websites if clicked. Review the chat title and contents before sharing an export.

## Maintenance

- `src/content/extractor.js` contains all ChatGPT selectors in `SELECTORS`. It handles message attributes and speaker headings, excludes composer controls, and reads individual visuals on demand. The extraction response contains `title`, `messages`, `exportedAt` and optionally `partial`. A message includes `role`, `html`, `text` and optionally `timestamp` and `visuals`.
- If the ChatGPT UI changes, inspect one user message and one answer. Review `author`, `turn`, `speaker`, `speakerRole()`, `user` and `assistant`. For missing diagrams check `visual`, `hidden`, `ignore` and the size filter in `markVisuals()`. Add an anonymized regression case to the fixture. Reload the extension and refresh the conversation.
- `src/popup/` contains the interface and routes the selection to `src/export/export.js`. The PDF text metrics, drawing and pagination live in `metrics.js`, `pdf.js` and `layout.js`. `markdown.js` handles Markdown. No external libraries are required.
- `src/export/export.html` is a standalone, optional offline sample for manual download testing. It is never opened by the popup. Its CSS is for that sample and the tests.

## Checks

1. Open `src/export/export.html` from the extracted folder and click **Download sample PDF**. Try both values of Dark PDF. Check the page color, diagram labels, text above and below, and title. This does not require ChatGPT access.
2. Open `tests/fixtures/chat.html` from the extracted folder. Expect 50 checks, including 600 messages and a gallery with 15 SVG diagrams and 10 inaccessible photos. This page simulates extension messaging.
3. With Node.js 18 or later, run `node --test tests/popup.test.cjs` from the extension root. Eleven tests cover the manifest, host checks, selection, retries, direct download, theme preferences and cleanup.
4. For live testing, reload the unpacked extension and open a conversation with diagrams. Compare the first and last messages and visual order, verify searchable text and check the popup image count. Repeat with a selected subset. Confirm Chrome receives one file and no print dialog opens.
