/**
 * popup.js — QuickSearch settings popup.
 *
 * Every change saves immediately to chrome.storage.sync. The background
 * worker watches storage and rebuilds the declarativeNetRequest rules.
 *
 * The popup never changes the browser's default search engine: it shows a
 * live preview of how an address-bar line will be routed and lets you switch
 * individual shortcuts on or off.
 */

import {
  ENGINES,
  DEFAULT_SETTINGS,
  HOST_LABELS,
  normalizeSettings,
  groupByCategory,
  engineHost,
  parseCommand,
  endpointStatusForBrowserEngine,
  escXml,
} from "../engines.js";

const api = globalThis.browser ?? globalThis.chrome;

const el = {
  statusBanner: document.getElementById("statusBanner"),
  statusTitle: document.getElementById("statusTitle"),
  statusText: document.getElementById("statusText"),
  activateBtn: document.getElementById("activateBtn"),
  demoInput: document.getElementById("demoInput"),
  route: document.getElementById("route"),
  searchChips: document.getElementById("searchChips"),
  aiChips: document.getElementById("aiChips"),
  engineList: document.getElementById("engineList"),
  engineCount: document.getElementById("engineCount"),
  engineSearch: document.getElementById("engineSearch"),
  exportBtn: document.getElementById("exportBtn"),
  importBtn: document.getElementById("importBtn"),
  resetBtn: document.getElementById("resetBtn"),
  toast: document.getElementById("toast"),
  tabBtns: document.querySelectorAll(".tab-btn"),
  tabPanels: document.querySelectorAll(".tab-panel, .panel"),
};

let settings = normalizeSettings(DEFAULT_SETTINGS);
let saveTimer = null;

const HOST_PERMISSIONS = Object.keys(HOST_LABELS).map((h) => `https://${h}/*`);

// ── Saving ────────────────────────────────────────────────────────────────

function persist(immediate = false) {
  clearTimeout(saveTimer);
  const run = async () => {
    try {
      await api.storage.sync.set({ ...settings });
      showToast("Saved");
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    }
  };
  if (immediate) return run();
  saveTimer = setTimeout(run, 150);
}

// ── Preview ───────────────────────────────────────────────────────────────

function renderRoute() {
  const raw = el.demoInput.value.trim();
  const parsed = parseCommand(raw, settings);
  if (!parsed) {
    el.route.innerHTML =
      '<span class="r-none">Not a shortcut. This line goes to your browser\'s own search engine, unchanged.</span>';
    return;
  }
  const marker = raw.slice(0, parsed.prefix.length);
  el.route.innerHTML =
    `<span class="r-was">quicksearch sees <b>${escXml(marker)}</b> at the start</span>` +
    `<span class="r-target"><span class="r-name">${escXml(parsed.engine.name)}</span> ` +
    `<span class="r-url">${escXml(parsed.url)}</span></span>`;
}

function renderChips() {
  const groups = groupByCategory();
  const fill = (container, engines) => {
    container.innerHTML = "";
    for (const engine of engines) {
      const enabled = settings.enabledEngines.includes(engine.id);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.title = enabled ? `Try ${engine.prefix}` : "Disabled. Turn it on in the Engines tab.";
      if (!enabled) chip.style.opacity = "0.45";
      chip.innerHTML =
        `<span class="chip-name">${escXml(engine.name)}</span>` +
        `<span class="chip-prefix">${escXml(engine.prefix)}</span>`;
      chip.addEventListener("click", () => {
        const sample = engine.category === "ai" ? "what is photosynthesis" : "best headphones 2026";
        el.demoInput.value = `${engine.prefix} ${sample}`;
        renderRoute();
        el.demoInput.focus();
      });
      container.appendChild(chip);
    }
  };
  fill(el.searchChips, groups.search);
  fill(el.aiChips, groups.ai);
}

// ── Engines tab ───────────────────────────────────────────────────────────

function filteredEngines() {
  const q = el.engineSearch.value.trim().toLowerCase();
  if (!q) return ENGINES;
  return ENGINES.filter(
    (e) => e.name.toLowerCase().includes(q) || e.prefix.toLowerCase().includes(q) || e.id.includes(q)
  );
}

function renderEngineList() {
  const engines = filteredEngines();
  el.engineList.innerHTML = "";
  el.engineCount.textContent = `${engines.length} of ${ENGINES.length}`;

  for (const engine of engines) {
    const enabled = settings.enabledEngines.includes(engine.id);
    const row = document.createElement("div");
    row.className = `engine-row${enabled ? "" : " off"}`;
    row.innerHTML = `
      <span class="e-prefix">${escXml(engine.prefix)}</span>
      <span class="e-name">${escXml(engine.name)}</span>
      <span class="e-actions">
        <button class="e-test" type="button" title="Open a sample search">try</button>
        <label class="switch" title="${enabled ? "On" : "Off"}">
          <input type="checkbox" ${enabled ? "checked" : ""} aria-label="${escXml(engine.name)}" />
          <span class="switch-track"></span>
        </label>
      </span>
    `;

    row.querySelector(".e-test").addEventListener("click", () => {
      const sample = engine.category === "ai" ? "what is photosynthesis" : "best headphones 2026";
      // Open a sample query on a covered host — the rule redirects it.
      api.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(`${engine.prefix} ${sample}`)}` }).catch(() => {});
    });

    row.querySelector("input").addEventListener("change", (e) => {
      const set = new Set(settings.enabledEngines);
      if (e.target.checked) set.add(engine.id);
      else set.delete(engine.id);
      settings = {
        ...settings,
        enabledEngines: ENGINES.map((x) => x.id).filter((id) => set.has(id)),
      };
      renderEngineList();
      renderChips();
      renderRoute();
      persist();
    });

    el.engineList.appendChild(row);
  }
}

function renderAll() {
  renderChips();
  renderEngineList();
  renderRoute();
}

// ── Loading ───────────────────────────────────────────────────────────────

async function loadSettings() {
  try {
    const stored = await api.storage.sync.get(DEFAULT_SETTINGS);
    settings = normalizeSettings(stored);
  } catch {
    settings = normalizeSettings(DEFAULT_SETTINGS);
  }
  renderAll();
}

function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  setTimeout(() => el.toast.classList.remove("show"), 1500);
}

// ── Setup checks ──────────────────────────────────────────────────────────

async function hasSearchAccess() {
  if (!api.permissions?.contains) return true;
  try {
    return await api.permissions.contains({ origins: HOST_PERMISSIONS });
  } catch {
    return true;
  }
}

/** Firefox only: reports the browser's default search engine name. */
async function getDefaultEngineName() {
  if (!api.search?.get) return null;
  try {
    const engines = await api.search.get();
    const def = engines.find((e) => e.isDefault);
    return def ? def.name : null;
  } catch {
    return null;
  }
}

async function refreshStatusBanner() {
  const granted = await hasSearchAccess();
  if (!granted) {
    el.statusBanner.hidden = false;
    el.statusTitle.textContent = "Allow QuickSearch to read search URLs";
    el.statusText.textContent =
      "QuickSearch only touches searches that start with ! or :. Grant access once and the browser remembers.";
    el.activateBtn.hidden = false;
    el.activateBtn.textContent = "Grant access";
    return;
  }

  const defName = await getDefaultEngineName();
  if (defName !== null && !endpointStatusForBrowserEngine(defName).supported) {
    el.statusBanner.hidden = false;
    el.statusTitle.textContent = "Your default search engine is not covered";
    el.statusText.textContent =
      `Shortcuts work when your browser searches with Google, Bing, DuckDuckGo, Brave, Startpage, Ecosia, Qwant, Mojeek, Yandex or Kagi. Firefox is set to "${defName}". Change it in Settings → Search, or pick a different engine.`;
    el.activateBtn.hidden = true;
    return;
  }

  el.statusBanner.hidden = true;
}

el.activateBtn.addEventListener("click", async () => {
  try {
    await api.permissions.request({ origins: HOST_PERMISSIONS });
  } catch (err) {
    console.warn("QuickSearch: permission request failed", err);
  }
  await refreshStatusBanner();
  api.runtime.sendMessage({ type: "syncRules" }).catch(() => {});
  showToast("Access granted");
});

el.demoInput.addEventListener("input", renderRoute);
el.engineSearch.addEventListener("input", renderEngineList);

// ── Tabs ──────────────────────────────────────────────────────────────────

for (const btn of el.tabBtns) {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    for (const b of el.tabBtns) b.classList.toggle("active", b === btn);
    for (const p of el.tabPanels) p.classList.toggle("active", p.id === `panel-${tab}`);
  });
}

// ── Export / Import / Reset ───────────────────────────────────────────────

el.exportBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "quicksearch-settings.json";
  a.click();
  URL.revokeObjectURL(url);
  showToast("Exported");
});

el.importBtn.addEventListener("click", () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      settings = normalizeSettings(data);
      await persist(true);
      renderAll();
    } catch {
      showToast("Invalid file");
    }
  };
  input.click();
});

el.resetBtn.addEventListener("click", async () => {
  settings = normalizeSettings(DEFAULT_SETTINGS);
  await persist(true);
  renderAll();
  showToast("Reset");
});

// ── Boot ──────────────────────────────────────────────────────────────────

refreshStatusBanner();
loadSettings();
