/**
 * engines.js — single source of truth for QuickSearch.
 *
 * How it works (no @s keyword, no default-engine hijack):
 *   1. Your browser keeps its own search engine. Plain queries never pass
 *      through QuickSearch.
 *   2. When you type "!ddg cats" or ":gpt hello" in the address bar, the
 *      browser sends that text to its engine — e.g.
 *        https://www.google.com/search?q=%21ddg+cats&client=firefox-b-d
 *   3. declarativeNetRequest rules catch the prefixed query on the engine's
 *      search URL and redirect it inside the network stack, before any page
 *      loads, to the right destination.
 *
 * Pure ES module shared by the background worker, the popup, and the tests.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  enabledEngines: [
    "chatgpt",
    "gemini",
    "claude",
    "perplexity",
    "duckduckgo",
    "google",
    "bing",
    "brave",
    "mojeek",
    "yandex",
    "qwant",
    "kagi",
    "startpage",
    "ecosia",
  ],
});

/** Prefix rules ride above any other rule the extension might add later. */
export const PREFIX_RULE_PRIORITY = 10;

export const ENGINES = [
  // ── AI models — type :prefix (e.g. ":gpt explain quantum computing") ──
  {
    id: "chatgpt",
    name: "ChatGPT",
    prefix: ":gpt",
    url: "https://chatgpt.com/?q={query}",
    category: "ai",
  },
  {
    id: "gemini",
    name: "Gemini",
    prefix: ":gem",
    url: "https://gemini.google.com/app?q={query}",
    category: "ai",
  },
  {
    id: "claude",
    name: "Claude",
    prefix: ":cld",
    url: "https://claude.ai/new?q={query}",
    category: "ai",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    prefix: ":ppl",
    url: "https://www.perplexity.ai/search?q={query}",
    category: "ai",
  },

  // ── Search engines — type !prefix (e.g. "!ddg best headphones 2026") ──
  {
    id: "duckduckgo",
    name: "DuckDuckGo",
    prefix: "!ddg",
    url: "https://duckduckgo.com/?q={query}",
    category: "search",
  },
  {
    id: "google",
    name: "Google",
    prefix: "!goo",
    url: "https://www.google.com/search?q={query}",
    category: "search",
  },
  {
    id: "bing",
    name: "Bing",
    prefix: "!bin",
    url: "https://www.bing.com/search?q={query}",
    category: "search",
  },
  {
    id: "brave",
    name: "Brave Search",
    prefix: "!bra",
    url: "https://search.brave.com/search?q={query}",
    category: "search",
  },
  {
    id: "mojeek",
    name: "Mojeek",
    prefix: "!moe",
    url: "https://www.mojeek.com/search?q={query}",
    category: "search",
  },
  {
    id: "yandex",
    name: "Yandex",
    prefix: "!yan",
    url: "https://yandex.com/search/?text={query}",
    category: "search",
  },
  {
    id: "qwant",
    name: "Qwant",
    prefix: "!qwt",
    url: "https://www.qwant.com/?q={query}",
    category: "search",
  },
  {
    id: "kagi",
    name: "Kagi",
    prefix: "!kgi",
    url: "https://kagi.com/search?q={query}",
    category: "search",
    note: "Requires a Kagi account",
  },
  {
    id: "startpage",
    name: "Startpage",
    prefix: "!stp",
    url: "https://www.startpage.com/sp/search?query={query}",
    category: "search",
  },
  {
    id: "ecosia",
    name: "Ecosia",
    prefix: "!eco",
    url: "https://www.ecosia.org/search?q={query}",
    category: "search",
  },
];

const ENGINE_IDS = new Set(ENGINES.map((e) => e.id));

/** Marker patterns accepted in a percent-encoded query. */
const MARKER_PATTERNS = {
  "!": "(?:!|%21)",
  ":": "(?::|%3A)",
};

/**
 * Native search URLs a browser sends plain queries to, keyed by the display
 * name browser.search reports. Each host entry can list several URL shapes.
 * [host, url-path, query-param]
 */
export const NATIVE_SEARCH_ENDPOINTS = {
  google: [["www.google.com", "/search", "q"]],
  duckduckgo: [["duckduckgo.com", "/", "q"]],
  bing: [["www.bing.com", "/search", "q"]],
  brave: [["search.brave.com", "/search", "q"]],
  startpage: [
    ["www.startpage.com", "/search", "q"],
    ["www.startpage.com", "/sp/search", "query"],
  ],
  ecosia: [["www.ecosia.org", "/search", "q"]],
  qwant: [["www.qwant.com", "/", "q"]],
  mojeek: [["www.mojeek.com", "/search", "q"]],
  yandex: [["yandex.com", "/search/", "text"]],
  kagi: [["kagi.com", "/search", "q"]],
};

/** Host → friendly name, used by the popup for the permission request. */
export const HOST_LABELS = {
  "www.google.com": "Google",
  "duckduckgo.com": "DuckDuckGo",
  "www.bing.com": "Bing",
  "search.brave.com": "Brave Search",
  "www.startpage.com": "Startpage",
  "www.ecosia.org": "Ecosia",
  "www.qwant.com": "Qwant",
  "www.mojeek.com": "Mojeek",
  "yandex.com": "Yandex",
  "kagi.com": "Kagi",
};

/** Match a browser.search engine name/alias to a native endpoint key. */
export function nativeEndpointForEngineName(name) {
  const lower = String(name || "").trim().toLowerCase();
  if (!lower) return null;
  const keys = Object.keys(NATIVE_SEARCH_ENDPOINTS);
  if (NATIVE_SEARCH_ENDPOINTS[lower]) return lower;
  for (const key of keys) {
    if (lower.startsWith(key) || lower.includes(key)) return key;
  }
  if (lower.includes("duck")) return "duckduckgo";
  if (lower.includes("brave")) return "brave";
  return null;
}

/** Escape a string for literal use inside a regular expression. */
export function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Escape XML-special characters for descriptions rendered by browsers. */
export function escXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function getEngine(engineId) {
  return ENGINES.find((e) => e.id === engineId) || null;
}

export function findByPrefix(prefix) {
  if (!prefix) return null;
  const lower = String(prefix).toLowerCase();
  return ENGINES.find((e) => e.prefix.toLowerCase() === lower) || null;
}

/** Sanitize anything read from storage into a valid settings object. */
export function normalizeSettings(raw = {}) {
  let enabledEngines;
  if (raw && Array.isArray(raw.enabledEngines)) {
    const seen = new Set();
    enabledEngines = [];
    for (const id of raw.enabledEngines) {
      if (ENGINE_IDS.has(id) && !seen.has(id)) {
        seen.add(id);
        enabledEngines.push(id);
      }
    }
  } else {
    enabledEngines = [...DEFAULT_SETTINGS.enabledEngines];
  }
  return { enabledEngines };
}

export function buildUrl(engineId, query) {
  const engine = getEngine(engineId);
  if (!engine) return null;
  return engine.url.replace("{query}", encodeURIComponent(String(query ?? "")));
}

export function groupByCategory() {
  const groups = { ai: [], search: [] };
  for (const engine of ENGINES) {
    if (groups[engine.category]) groups[engine.category].push(engine);
  }
  return groups;
}

export function engineHost(engine) {
  try {
    return new URL(engine.url.replace("{query}", "x")).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * Build one prefix regex for a native search URL base.
 *
 * The browser percent-encodes the typed text differently:
 *   Chrome/Edge: "!ddg cats"  -> q=!ddg+cats      ":gpt cats" -> q=%3Agpt+cats
 *   Firefox:     "!ddg cats"  -> q=%21ddg+cats    ":gpt cats" -> q=%3Agpt+cats
 * So the marker accepts literal and encoded forms, and the separator accepts
 * "+" or "%20". Matching is case-insensitive, so :GPT / !DDG work. The prefix
 * must be a whole token: "!bravo cats" does not match "!bra".
 */
export function buildPrefixRegex(prefix, base) {
  const marker = prefix.charAt(0);
  const word = escapeRegex(prefix.slice(1));
  const markerPattern = MARKER_PATTERNS[marker] ?? escapeRegex(marker);
  return `${base}${markerPattern}${word}(?:(?:\\+|%20)|$)([^&#]*)(?:&[^#]*)?$`;
}

/** Regex base for a native engine search URL, up to (not including) its value. */
export function nativeRegexBase(host, path, param) {
  return `^https://${escapeRegex(host)}${escapeRegex(path)}\\?(?:[^#]*&)?${param}=`;
}

/**
 * Build every declarativeNetRequest dynamic rule for given settings.
 * One rule per enabled engine per native search endpoint. Only queries that
 * start with a known prefix are redirected — plain queries are left alone and
 * reach the user's own browser search engine.
 */
export function buildRules(rawSettings) {
  const settings = normalizeSettings(rawSettings);
  const rules = [];
  let id = 1;

  const endpointKeys = Object.keys(NATIVE_SEARCH_ENDPOINTS);
  for (const key of endpointKeys) {
    for (const [host, path, param] of NATIVE_SEARCH_ENDPOINTS[key]) {
      const base = nativeRegexBase(host, path, param);
      for (const engine of ENGINES) {
        if (!settings.enabledEngines.includes(engine.id)) continue;
        rules.push({
          id: id++,
          priority: PREFIX_RULE_PRIORITY,
          action: {
            type: "redirect",
            redirect: { regexSubstitution: engine.url.replace("{query}", "\\1") },
          },
          condition: {
            regexFilter: buildPrefixRegex(engine.prefix, base),
            isUrlFilterCaseSensitive: false,
            resourceTypes: ["main_frame"],
          },
        });
      }
    }
  }

  return rules;
}

/**
 * Why a rule set may cover none of the browser's search traffic: when the
 * browser's default engine is unknown to us (e.g. Wikipedia), its queries
 * never hit a watched host. Returns the endpoint key for a known engine name.
 */
export function endpointStatusForBrowserEngine(name) {
  const key = nativeEndpointForEngineName(name);
  if (key) return { key, supported: true };
  return { key: null, supported: false };
}

/**
 * Canonical fingerprint of a rule list so background can skip no-op updates.
 */
export function rulesFingerprint(rules) {
  return JSON.stringify(
    (rules || [])
      .map((r) => [
        r.id,
        r.priority,
        r.action?.type,
        r.action?.redirect?.regexSubstitution,
        r.condition?.regexFilter,
        r.condition?.isUrlFilterCaseSensitive,
        r.condition?.resourceTypes,
      ])
      .sort((a, b) => a[0] - b[0])
  );
}

/**
 * Mirror of the rules for the popup preview and tests.
 *
 *   "!ddg cats"     -> DuckDuckGo search for "cats"
 *   ":gpt hello"    -> ChatGPT with "hello"
 *   "!ddg"          -> DuckDuckGo (empty query)
 *   "plain words"   -> null (left to the browser's own search engine)
 */
export function parseCommand(rawText, rawSettings) {
  const settings = normalizeSettings(rawSettings);
  const text = String(rawText ?? "").trim();
  if (!text) return null;

  const spaceIndex = text.search(/\s/);
  const token = spaceIndex === -1 ? text : text.slice(0, spaceIndex);
  const rest = spaceIndex === -1 ? "" : text.slice(spaceIndex + 1).trim();

  const engine = findByPrefix(token);
  if (!engine || !settings.enabledEngines.includes(engine.id)) return null;

  return {
    engineId: engine.id,
    engine,
    prefix: engine.prefix,
    query: rest,
    url: buildUrl(engine.id, rest),
  };
}
