/**
 * content.js — QuickSearch auto-submit for AI chat sites.
 *
 * Runs at document_start on chatgpt.com, claude.ai and gemini.google.com.
 * Those web apps either ignore ?q= or only prefill the composer, so this
 * script types the prompt into the composer, waits for the send button to
 * become enabled, and clicks it. Falls back to an Enter keydown.
 *
 * Perplexity is NOT included: its /search?q= runs natively on load, so a
 * second click would submit twice.
 */

(function () {
  const CONFIG = {
    "chatgpt.com": {
      input: [
        "#prompt-textarea",
        'div[contenteditable="true"].ProseMirror',
        'div[contenteditable="true"][data-slate-editor]',
        'div[contenteditable="true"]',
        "textarea#prompt-textarea",
      ],
      submit: [
        'button[data-testid="send-button"]',
        'button[aria-label="Send message"]',
        'button[aria-label="Send prompt"]',
        'form button[type="submit"]',
      ],
      // ChatGPT fires its own submit (signed-out flow) and navigates away;
      // never re-fill inside an existing conversation thread.
      isThread() {
        return /^\/c\//.test(location.pathname);
      },
    },
    "claude.ai": {
      input: [
        'div[contenteditable="true"][data-lexical-editor="true"]',
        'div[contenteditable="true"].ProseMirror',
        'div[contenteditable="true"][data-placeholder]',
        'div[contenteditable="true"]',
      ],
      submit: [
        'button[aria-label="Send Message"]',
        'button[aria-label="Send message"]',
        'button[data-testid="send-button"]',
        'button[type="submit"]',
        'button[aria-label*="Send" i]',
      ],
      isThread() {
        return /^\/chat\//.test(location.pathname);
      },
    },
    "gemini.google.com": {
      input: [
        "rich-textarea .ql-editor[contenteditable='true']",
        ".ql-editor[contenteditable='true']",
        "rich-textarea div[contenteditable='true']",
        "div[contenteditable='true'].input-area",
        'div[contenteditable="true"]',
      ],
      submit: [
        "button.send-button",
        'button[aria-label="Send message"]',
        'button[jsname="Jh9lGc"]',
        'button[data-mat-icon-name="send"]',
        'button[aria-label*="send" i]',
      ],
      isThread() {
        return /^\/app\/[a-zA-Z0-9_-]+/.test(location.pathname);
      },
    },
  }[location.hostname];

  if (!CONFIG) return;

  // Capture synchronously — SPAs often rewrite the URL before we settle.
  let query = "";
  try {
    query = (new URLSearchParams(location.search).get("q") || "").trim();
  } catch {
    query = "";
  }
  if (!query) return;

  const MAX_WAIT_MS = 12000;
  const SUBMIT_DELAY_MS = 120; // let React/Lexical/Quill state settle
  const ENTER_FALLBACK_MS = 1800;
  const REFILL_WINDOW_MS = 2500;
  const startedAt = Date.now();

  let phase = "waitInput"; // waitInput → waitSubmit → done
  let filledAt = 0;
  let enterSent = false;
  let observer = null;
  let interval = null;

  function stop() {
    if (observer) observer.disconnect();
    if (interval) clearInterval(interval);
    observer = null;
    interval = null;
  }

  function finish() {
    phase = "done";
    stop();
  }

  function isTextInput(el) {
    return el && (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "INPUT");
  }

  function findInput() {
    for (const selector of CONFIG.input) {
      const el = document.querySelector(selector);
      if (isTextInput(el)) return el;
    }
    return null;
  }

  function getText(el) {
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") return (el.value || "").trim();
    return (el.innerText || el.textContent || "").trim();
  }

  function setPlainText(el, text) {
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, text);
      else el.value = text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    try {
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, text);
    } catch {
      /* fall through to direct DOM fallback */
    }
    if (getText(el) !== text) {
      el.textContent = text;
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
      );
    }
  }

  function findSendButton() {
    for (const selector of CONFIG.submit) {
      const btn = document.querySelector(selector);
      if (!btn || btn.disabled) continue;
      if (btn.getAttribute("aria-disabled") === "true") continue;
      if (btn.offsetParent === null && btn.getClientRects().length === 0) continue;
      return btn;
    }
    return null;
  }

  function pressEnter(el) {
    for (const type of ["keydown", "keypress", "keyup"]) {
      el.dispatchEvent(
        new KeyboardEvent(type, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        })
      );
    }
  }

  function tick() {
    if (phase === "done") return;
    if (CONFIG.isThread()) {
      finish();
      return;
    }
    if (Date.now() - startedAt > MAX_WAIT_MS) {
      finish();
      return;
    }

    const el = findInput();
    if (!el) return;

    if (phase === "waitInput") {
      const existing = getText(el);
      // Respect text already present (native ?q= prefill or user typing).
      if (existing && existing !== query) {
        finish();
        return;
      }
      if (!existing) setPlainText(el, query);
      filledAt = Date.now();
      phase = "waitSubmit";
      return;
    }

    if (phase === "waitSubmit") {
      const elapsed = Date.now() - filledAt;
      if (elapsed < SUBMIT_DELAY_MS) return;

      if (getText(el).length === 0) {
        // A framework re-render cleared the composer before submit — refill
        // once after it has settled, then give the submit button time to enable.
        if (elapsed < REFILL_WINDOW_MS) {
          setPlainText(el, query);
          filledAt = Date.now();
        }
        return;
      }

      const btn = findSendButton();
      if (btn) {
        btn.click();
        finish();
        return;
      }

      if (!enterSent && elapsed > ENTER_FALLBACK_MS) {
        enterSent = true;
        pressEnter(el);
      }
    }
  }

  observer = new MutationObserver(tick);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  interval = setInterval(tick, 150);
  tick();
})();
