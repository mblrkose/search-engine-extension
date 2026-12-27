<div align="center">

# ⚡ QuickSearch — Direct `!` & `:` Address-Bar Launcher

**Type `!ddg …` or `:gpt …` straight into the address bar. No `@s` keyword. No default-engine change.**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)](#)
[![No @s keyword](https://img.shields.io/badge/no-%40s%20keyword-brightgreen)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](#license)

</div>

![QuickSearch address bar preview](docs/screenshots/popup-address-bar.png)
![QuickSearch engines tab](docs/screenshots/popup-engines.png)

---

## ✨ What it does

- **No `@s` keyword.** The omnibox keyword is gone. Type `!ddg cats` or `:gpt explain gravity` directly.
- **Your default search engine stays yours.** QuickSearch never touches `chrome_settings_overrides`. Plain queries go to Google/Bing/DDG exactly as before; only lines that start with a shortcut are rerouted.
- **Network-level redirects.** `declarativeNetRequest` rules rewrite the query inside the browser, before any page loads. No intermediary tab, no remote handoff host.
- **One extension folder for every browser.** Chrome, Edge, Helium and Firefox all load the same `manifest.json`.
- **Self-hosted fonts, no remote requests.** Archivo + IBM Plex Mono bundled in `popup/fonts`.
- **New identity.** Lime `!:` mark at 16 / 32 / 48 / 96 / 128 px, dark popup with the same palette.

---

## 🚀 How it works

1. Your browser keeps its own search engine (Google, DuckDuckGo, Bing, Brave, Startpage, Ecosia, Qwant, Mojeek, Yandex or Kagi).
2. When you type `!ddg cats`, the browser sends that text to its search engine, e.g.:

   ```
   https://www.google.com/search?q=%21ddg+cats&client=firefox-b-d
   ```

3. `declarativeNetRequest` rules catch any query on those ten search hosts that starts with a known prefix and redirect it straight to the destination — before the search page loads.
4. Encodings differ per browser and are all matched: Chrome/Edge `!ddg+cats`, Firefox `%21ddg+cats`, `%20` separators, and uppercase `:GPT` / `!DDG`.
5. The prefix must be a whole token: `!bra cats` matches, `!bravo cats` is left alone. Same for plain text and unknown `!xxx` tokens.

> **Coverage:** if your default search engine is not one of the ten hosts above (e.g. Wikipedia), the popup tells you and shortcuts cannot see those searches. Switch the default to a covered engine, or use a covered host manually.

---

## 🎯 Usage

### 🤖 AI models — `:` prefix

| Type in the address bar | Opens |
|---|---|
| `:gpt what is quantum computing` | ChatGPT |
| `:gem explain black holes` | Google Gemini |
| `:cld write me a poem` | Claude |
| `:ppl latest AI news` | Perplexity |

ChatGPT and Perplexity read `?q=` natively. Claude and Gemini ignore it in their web apps, so `content.js` types the prompt into the composer and clicks send (it never runs on ChatGPT or Perplexity, and never inside an existing chat thread).

### 🔍 Search engines — `!` prefix

| Type | Engine |
|---|---|
| `!ddg your query` | DuckDuckGo |
| `!goo your query` | Google |
| `!bin your query` | Bing |
| `!bra your query` | Brave Search |
| `!moe your query` | Mojeek |
| `!yan your query` | Yandex |
| `!qwt your query` | Qwant |
| `!kgi your query` | Kagi *(requires account)* |
| `!stp your query` | Startpage |
| `!eco your query` | Ecosia |

### ⚡ No prefix

```
best headphones 2026
```

Goes to your browser's own search engine — QuickSearch does nothing.

---

## 📦 Install

### Chrome / Edge / Helium (developer mode)

1. Open `chrome://extensions/` (or `edge://extensions/`, `helium://extensions/`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder (the one containing `manifest.json`).
4. Done. Your default search engine is untouched.

### Firefox (debug / temporary add-on)

Firefox has no manifest-file juggling: load the **same** `manifest.json` directly.

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Pick `C:\Users\Mustafa Kose\Desktop\github\search engines\manifest.json` (the file in the project root).
4. On first install Firefox asks for host access to the search engines — accept, or click **Grant access** in the popup later.

Temporary add-ons are removed when Firefox closes; reload them the same way next session.

### Build a zip

```powershell
node scripts/build.mjs            # Chrome zip  -> dist/quicksearch-chrome.zip
node scripts/build.mjs --firefox  # Firefox zip -> dist/quicksearch-firefox.zip
```

---

## ⚙️ Settings

Click the toolbar icon. Everything saves automatically.

| Tab | What it shows |
|---|---|
| **Address bar** | A live address-bar preview: type a line, see the exact destination. Shortcut chips fill the preview. |
| **Engines** | All 14 engines. Toggle each shortcut on or off, or hit **try** to run a sample query through the extension. |
| **About** | Export / Import / Reset settings. |

The popup never changes your default search engine.

---

## 🛠️ Adding a new engine

Append an entry to `ENGINES` in [`engines.js`](engines.js):

```js
{
  id: "wikipedia",
  name: "Wikipedia",
  prefix: "!wiki",
  url: "https://en.wikipedia.org/w/index.php?search={query}",
  category: "search",
}
```

The rules, popup list, preview, and tests pick it up automatically. To make a brand-new search host covered, add it to `NATIVE_SEARCH_ENDPOINTS`, `HOST_LABELS`, and the manifest `host_permissions`.

---

## 📁 Project structure

```
search-engines/
├── manifest.json            # One manifest for Chrome, Edge, Helium and Firefox
├── manifest.firefox.json    # Copy kept for build scripts
├── background.js            # Builds declarativeNetRequest rules from settings
├── engines.js               # Engine registry, native endpoints, rule builder
├── content.js               # Auto-fill + submit for ChatGPT / Claude / Gemini
├── popup/
│   ├── popup.html
│   ├── popup.css            # Dark editorial theme
│   ├── popup.js
│   └── fonts/               # Self-hosted Archivo + IBM Plex Mono
├── icons/                   # 16, 32, 48, 96, 128 px
├── scripts/build.mjs        # Zip builder
└── tests/engines.test.mjs   # 14 unit tests
```

---

## 🧪 Tests

```powershell
node --test tests/engines.test.mjs
```

Covers both browser encodings, bare prefixes, exact-token matching, pass-through of plain queries, manifest invariants (no search override, all hosts declared), disabled engines, and rule fingerprints.

---

## 📄 License

MIT © QuickSearch Extension
