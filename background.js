/**
 * background.js — QuickSearch worker (MV3 service worker / Firefox event page).
 *
 * Compiles the user's settings into declarativeNetRequest redirect rules.
 * Rules watch the search URLs of the ten major engines (Google, Bing,
 * DuckDuckGo, …) and redirect any query that starts with a known shortcut
 * prefix ("!ddg cats", ":gpt hello") straight to its destination inside the
 * network stack. Plain queries never carry a prefix and pass through
 * untouched — the browser keeps its own search engine.
 */

import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  buildRules,
  rulesFingerprint,
} from "./engines.js";

const api = globalThis.browser ?? globalThis.chrome;

async function getSettings() {
  try {
    const stored = await api.storage.sync.get(DEFAULT_SETTINGS);
    return normalizeSettings(stored);
  } catch {
    return normalizeSettings({});
  }
}

async function applyRules() {
  const dnr = api.declarativeNetRequest;
  if (!dnr?.updateDynamicRules) return;

  const desired = buildRules(await getSettings());
  const existing = await dnr.getDynamicRules();

  if (rulesFingerprint(existing) === rulesFingerprint(desired)) return;

  // removeRuleIds is applied before addRules, atomically — reusing ids is fine.
  await dnr.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: desired,
  });
}

// Serialize syncs so rapid settings changes never race each other.
let queue = Promise.resolve();

function syncRules() {
  const run = () => applyRules();
  queue = queue.then(run, run).catch((err) => {
    // Missing host permission (Firefox may withhold until granted) lands here.
    console.warn("QuickSearch: rule sync failed:", err?.message || err);
  });
  return queue;
}

if (api.runtime.onInstalled) {
  api.runtime.onInstalled.addListener(() => {
    syncRules();
  });
}

if (api.runtime.onStartup) {
  api.runtime.onStartup.addListener(() => {
    syncRules();
  });
}

api.storage.onChanged.addListener((_changes, area) => {
  if (area === "sync") syncRules();
});

if (api.permissions?.onAdded) {
  api.permissions.onAdded.addListener(() => {
    syncRules();
  });
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "syncRules") {
    syncRules().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

// Re-arm rules whenever the worker starts (covers worker restarts).
syncRules();
