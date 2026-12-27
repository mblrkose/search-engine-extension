import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ENGINES,
  DEFAULT_SETTINGS,
  NATIVE_SEARCH_ENDPOINTS,
  HOST_LABELS,
  PREFIX_RULE_PRIORITY,
  normalizeSettings,
  buildRules,
  rulesFingerprint,
  parseCommand,
  buildUrl,
  escapeRegex,
  groupByCategory,
  nativeEndpointForEngineName,
  endpointStatusForBrowserEngine,
} from "../engines.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function simulate(url, settings = DEFAULT_SETTINGS) {
  const rules = buildRules(settings).sort((a, b) => b.priority - a.priority);
  for (const rule of rules) {
    const re = new RegExp(rule.condition.regexFilter, "i");
    const m = re.exec(url);
    if (m) return rule.action.redirect.regexSubstitution.replace(/\\(\d)/g, (_, d) => m[Number(d)] ?? "");
  }
  return null;
}

test("engine registry: unique ids and prefixes, both markers present", () => {
  const ids = new Set();
  const prefixes = new Set();
  for (const e of ENGINES) {
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`);
    ids.add(e.id);
    assert.ok(!prefixes.has(e.prefix.toLowerCase()), `duplicate prefix ${e.prefix}`);
    prefixes.add(e.prefix.toLowerCase());
    assert.ok(e.prefix.startsWith(":") || e.prefix.startsWith("!"), e.prefix);
    assert.ok(e.url.includes("{query}"), `${e.id} url missing {query}`);
    assert.ok(["ai", "search"].includes(e.category));
  }
  assert.ok(ENGINES.some((e) => e.category === "ai" && e.prefix.startsWith(":")));
  assert.ok(ENGINES.some((e) => e.category === "search" && e.prefix.startsWith("!")));
  assert.ok(!ENGINES.some((e) => e.prefix.includes("@")));
});

test("normalizeSettings rejects unknown engines and duplicates", () => {
  const s = normalizeSettings({ enabledEngines: ["google", "google", "fake", "brave"] });
  assert.deepEqual(s.enabledEngines, ["google", "brave"]);
  assert.equal(normalizeSettings({ enabledEngines: "x" }).enabledEngines.length, ENGINES.length);
});

test("Chrome-style and Firefox-style encodings both route correctly on every covered host", () => {
  const cases = [
    ["https://www.google.com/search?q=%21ddg+cats&client=firefox-b-d", "https://duckduckgo.com/?q=cats"],
    ["https://www.google.com/search?q=!ddg+cats", "https://duckduckgo.com/?q=cats"],
    ["https://www.google.com/search?q=%3Agpt+what+is+2%2B2", "https://chatgpt.com/?q=what+is+2%2B2"],
    ["https://www.google.com/search?q=%3Agpt%20hello", "https://chatgpt.com/?q=hello"],
    ["https://duckduckgo.com/?q=%21bra+zen&t=h_", "https://search.brave.com/search?q=zen"],
    ["https://www.bing.com/search?q=%21bin+test&form=QBLH", "https://www.bing.com/search?q=test"],
    ["https://yandex.com/search/?text=%21ddg+hi", "https://duckduckgo.com/?q=hi"],
    ["https://www.startpage.com/sp/search?query=%21eco+tree", "https://www.ecosia.org/search?q=tree"],
    ["https://www.startpage.com/search?q=%21eco+tree", "https://www.ecosia.org/search?q=tree"],
    ["https://search.brave.com/search?q=%3Acld+poem", "https://claude.ai/new?q=poem"],
    ["https://www.qwant.com/?q=%21qwt+test", "https://www.qwant.com/?q=test"],
    ["https://www.mojeek.com/search?q=%21moe+test", "https://mojeek.com/search?q=test".replace("mojeek.com", "www.mojeek.com")],
    ["https://kagi.com/search?q=%21kgi+test", "https://kagi.com/search?q=test"],
    ["https://www.ecosia.org/search?q=%21stp+test", "https://www.startpage.com/sp/search?query=test"],
  ];
  for (const [url, expected] of cases) assert.equal(simulate(url), expected, url);
});

test("case-insensitive prefix and bare prefix with empty query", () => {
  assert.equal(simulate("https://www.google.com/search?q=%21DDG+cats"), "https://duckduckgo.com/?q=cats");
  assert.equal(simulate("https://www.google.com/search?q=%21ddg"), "https://duckduckgo.com/?q=");
  assert.equal(simulate("https://www.google.com/search?q=%3AGPT+hi"), "https://chatgpt.com/?q=hi");
});

test("plain queries and unknown prefixes pass through untouched", () => {
  assert.equal(simulate("https://www.google.com/search?q=mustafa+kose"), null);
  assert.equal(simulate("https://duckduckgo.com/?q=hello+world"), null);
  assert.equal(simulate("https://www.google.com/search?q=%21bravo+cats"), null);
  assert.equal(simulate("https://www.google.com/search?q=site%3Areddit.com+cats"), null);
});

test("rules cover every covered host for each enabled engine and stay under 2KB", () => {
  const rules = buildRules(DEFAULT_SETTINGS);
  const hostCount = Object.values(NATIVE_SEARCH_ENDPOINTS).reduce((n, list) => n + list.length, 0);
  assert.equal(rules.length, hostCount * ENGINES.length);
  assert.ok(rules.every((r) => r.priority === PREFIX_RULE_PRIORITY && r.condition.resourceTypes[0] === "main_frame"));
  assert.ok(rules.every((r) => JSON.stringify(r).length < 2048));
  assert.ok(rules.every((r) => r.condition.isUrlFilterCaseSensitive === false));
});

test("disabled engines get no rules", () => {
  const settings = normalizeSettings({ enabledEngines: ["duckduckgo"] });
  const rules = buildRules(settings);
  assert.ok(rules.every((r) => r.action.redirect.regexSubstitution.startsWith("https://duckduckgo.com/")));
  assert.equal(simulate("https://www.google.com/search?q=%21ddg+cats", settings), "https://duckduckgo.com/?q=cats");
  assert.equal(simulate("https://www.google.com/search?q=%21bra+cats", settings), null);
});

test("rulesFingerprint is order-stable and change-sensitive", () => {
  const a = buildRules(DEFAULT_SETTINGS);
  assert.equal(rulesFingerprint(a), rulesFingerprint([...a].reverse()));
  const b = buildRules(normalizeSettings({ enabledEngines: ["duckduckgo"] }));
  assert.notEqual(rulesFingerprint(a), rulesFingerprint(b));
});

test("native endpoint lookup and coverage status", () => {
  assert.equal(nativeEndpointForEngineName("Google"), "google");
  assert.equal(nativeEndpointForEngineName("DuckDuckGo"), "duckduckgo");
  assert.equal(nativeEndpointForEngineName("Bing"), "bing");
  assert.equal(nativeEndpointForEngineName("Yandex"), "yandex");
  assert.equal(nativeEndpointForEngineName("Some Unknown Engine"), null);
  assert.equal(endpointStatusForBrowserEngine("Google").supported, true);
  assert.equal(endpointStatusForBrowserEngine("Wikipedia (en)").supported, false);
  for (const host of Object.values(NATIVE_SEARCH_ENDPOINTS).flat().map(([h]) => h)) {
    assert.ok(HOST_LABELS[host], `missing HOST_LABELS for ${host}`);
  }
});

test("parseCommand mirrors the rules for the popup preview", () => {
  const p1 = parseCommand("!ddg best headphones", DEFAULT_SETTINGS);
  assert.equal(p1.engineId, "duckduckgo");
  assert.equal(p1.query, "best headphones");
  assert.equal(p1.url, "https://duckduckgo.com/?q=best%20headphones");
  const p2 = parseCommand(":gpt", DEFAULT_SETTINGS);
  assert.equal(p2.engineId, "chatgpt");
  assert.equal(p2.query, "");
  assert.equal(parseCommand("plain words", DEFAULT_SETTINGS), null);
  assert.equal(parseCommand("", DEFAULT_SETTINGS), null);
  assert.equal(parseCommand("!bravo x", DEFAULT_SETTINGS), null);
});

test("buildUrl encodes the query", () => {
  assert.equal(buildUrl("bing", "a&b c"), "https://www.bing.com/search?q=a%26b%20c");
  assert.equal(buildUrl("nope", "x"), null);
});

test("escaped regex helpers", () => {
  assert.equal(escapeRegex("a.b*c"), "a\\.b\\*c");
});

test("manifests: no search override, no default-engine hijack, both variants valid", () => {
  const chromeManifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const firefoxManifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.firefox.json"), "utf8"));
  for (const m of [chromeManifest, firefoxManifest]) {
    assert.equal(m.manifest_version, 3);
    assert.equal(m.chrome_settings_overrides, undefined, "must not change the default search engine");
    assert.equal(m.omnibox, undefined, "the @s omnibox keyword is gone");
    assert.ok(m.permissions.includes("declarativeNetRequestWithHostAccess"));
    assert.ok(!m.permissions.includes("search"), "no search API permission needed");
    for (const host of Object.values(NATIVE_SEARCH_ENDPOINTS).flat().map(([h]) => h)) {
      assert.ok(m.host_permissions.includes(`https://${host}/*`), `${host} missing from host_permissions`);
    }
    for (const f of [m.background.service_worker, ...m.background.scripts, ...m.content_scripts.flatMap((c) => c.js)]) {
      assert.ok(fs.existsSync(path.join(root, f)), `missing file ${f}`);
    }
  }
  assert.equal(firefoxManifest.background.scripts[0], "background.js");
  assert.ok(firefoxManifest.browser_specific_settings.gecko.id);
});

test("groupByCategory returns both buckets in stable order", () => {
  const g = groupByCategory();
  assert.equal(g.ai.length + g.search.length, ENGINES.length);
  assert.ok(g.ai.every((e) => e.prefix.startsWith(":")));
  assert.ok(g.search.every((e) => e.prefix.startsWith("!")));
});
