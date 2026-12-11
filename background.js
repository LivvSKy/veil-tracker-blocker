import { TRACKERS, PARAMS } from "./trackers.js";

const DEFAULTS = {
  enabled: true,
  pausedUntil: 0,
  ads: true,
  analytics: true,
  social: true,
  fingerprint: true,
  miners: true,
  cookies: true,
  sandbox: true,
  params: true,
  gpc: true,
  referrer: false,
  pings: true,
  webrtc: false,
  prefetch: true,
  badge: true,
  theme: "dark",
  allowSites: [],
  blockDomains: [],
  allowDomains: []
};

const EMPTY_STATS = () => ({ total: 0, cleaned: 0, categories: {}, domains: {}, days: {}, log: [] });
const CATEGORY_IDS = { 1: "ads", 2: "analytics", 3: "social", 4: "fingerprint", 5: "miners", 6: "custom", 7: "pings" };
const PARAM_RULE_START = 100;
const ALL_TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "other"];

let settings;
let stats;
let tabs;
let saveTimer;
let queue = Promise.resolve();

const ready = load();

async function load() {
  const local = await chrome.storage.local.get(["settings", "stats"]);
  const session = await chrome.storage.session.get("tabs");
  settings = { ...DEFAULTS, ...local.settings };
  stats = { ...EMPTY_STATS(), ...local.stats };
  tabs = session.tabs || {};
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}

function flush() {
  clearTimeout(saveTimer);
  return Promise.all([
    chrome.storage.local.set({ settings, stats }),
    chrome.storage.session.set({ tabs })
  ]);
}

function isActive() {
  return settings.enabled && Date.now() >= settings.pausedUntil;
}

function cleanDomain(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return "";
  try {
    const host = new URL(text.includes("://") ? text : "http://" + text).hostname.replace(/^www\./, "");
    return /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host) ? host : "";
  } catch {
    return "";
  }
}

function buildRules() {
  if (!isActive()) return [];
  const rules = [];
  const block = (id, domains) => rules.push({
    id,
    priority: 2,
    action: { type: "block" },
    condition: { requestDomains: domains, domainType: "thirdParty" }
  });
  for (const [id, key] of Object.entries(CATEGORY_IDS)) {
    if (TRACKERS[key] && settings[key]) block(Number(id), TRACKERS[key]);
  }
  if (settings.blockDomains.length) {
    rules.push({ id: 6, priority: 3, action: { type: "block" }, condition: { requestDomains: settings.blockDomains } });
  }
  if (settings.pings) {
    rules.push({ id: 7, priority: 1, action: { type: "block" }, condition: { resourceTypes: ["ping"], domainType: "thirdParty" } });
  }
  if (settings.params) {
    PARAMS.forEach((param, index) => rules.push({
      id: PARAM_RULE_START + index,
      priority: 1,
      action: { type: "redirect", redirect: { transform: { queryTransform: { removeParams: PARAMS } } } },
      condition: { urlFilter: `^${param}=`, resourceTypes: ["main_frame", "sub_frame"] }
    }));
  }
  if (settings.gpc) {
    rules.push({
      id: 21,
      priority: 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          { header: "Sec-GPC", operation: "set", value: "1" },
          { header: "DNT", operation: "set", value: "1" }
        ]
      },
      condition: { resourceTypes: ALL_TYPES }
    });
  }
  if (settings.referrer) {
    rules.push({
      id: 22,
      priority: 1,
      action: { type: "modifyHeaders", requestHeaders: [{ header: "Referer", operation: "remove" }] },
      condition: { domainType: "thirdParty", resourceTypes: ALL_TYPES }
    });
  }
  if (settings.allowDomains.length) {
    rules.push({ id: 30, priority: 50, action: { type: "allow" }, condition: { requestDomains: settings.allowDomains, resourceTypes: ALL_TYPES } });
  }
  if (settings.allowSites.length) {
    rules.push({ id: 31, priority: 100, action: { type: "allowAllRequests" }, condition: { requestDomains: settings.allowSites, resourceTypes: ["main_frame"] } });
  }
  return rules;
}

async function setPrivacy(target, on, value) {
  if (!target) return;
  try {
    if (on) await target.set({ value });
    else await target.clear({});
  } catch (error) {
    console.warn(error.message);
  }
}

async function applyNow() {
  await ready;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: buildRules()
  });

  const active = isActive();
  const { websites, network } = chrome.privacy;
  await setPrivacy(websites.thirdPartyCookiesAllowed, active && settings.cookies, false);
  await setPrivacy(websites.topicsEnabled, active && settings.sandbox, false);
  await setPrivacy(websites.fledgeEnabled, active && settings.sandbox, false);
  await setPrivacy(websites.adMeasurementEnabled, active && settings.sandbox, false);
  await setPrivacy(websites.hyperlinkAuditingEnabled, active && settings.pings, false);
  await setPrivacy(network.webRTCIPHandlingPolicy, active && settings.webrtc, "default_public_interface_only");
  await setPrivacy(network.networkPredictionEnabled, active && settings.prefetch, false);

  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.length) await chrome.scripting.unregisterContentScripts();
  if (active && settings.gpc) {
    const script = { id: "gpc", js: ["gpc.js"], matches: ["http://*/*", "https://*/*"], runAt: "document_start", world: "MAIN", allFrames: true };
    const excluded = settings.allowSites.flatMap((site) => [`*://${site}/*`, `*://*.${site}/*`]);
    if (excluded.length) script.excludeMatches = excluded;
    await chrome.scripting.registerContentScripts([script]);
  }

  await chrome.action.setBadgeBackgroundColor({ color: "#3f6f5f" });
  await chrome.action.setIcon({ path: { 16: active ? "icons/16.png" : "icons/off16.png", 48: active ? "icons/48.png" : "icons/off48.png" } });
  const open = await chrome.tabs.query({});
  for (const tab of open) updateBadge(tab.id);
}

function apply() {
  queue = queue.then(applyNow).catch((error) => console.error(error));
  return queue;
}

function updateBadge(tabId) {
  const count = tabs[tabId] || 0;
  const text = settings.badge && isActive() && count ? String(count > 999 ? "999+" : count) : "";
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener(async ({ request, rule }) => {
  await ready;
  if (rule.rulesetId !== "_dynamic") return;
  if (rule.ruleId >= PARAM_RULE_START) {
    stats.cleaned += 1;
    save();
    return;
  }
  const category = CATEGORY_IDS[rule.ruleId];
  if (!category) return;
  const host = hostOf(request.url);
  const today = dayKey();
  stats.total += 1;
  stats.categories[category] = (stats.categories[category] || 0) + 1;
  stats.domains[host] = (stats.domains[host] || 0) + 1;
  stats.days[today] = (stats.days[today] || 0) + 1;
  stats.days = Object.fromEntries(Object.entries(stats.days).sort().slice(-7));
  stats.log.unshift({ time: Date.now(), host, category, site: hostOf(request.initiator) });
  stats.log.length = Math.min(stats.log.length, 100);
  const domains = Object.entries(stats.domains);
  if (domains.length > 300) {
    stats.domains = Object.fromEntries(domains.sort((a, b) => b[1] - a[1]).slice(0, 200));
  }
  if (request.tabId >= 0) {
    tabs[request.tabId] = (tabs[request.tabId] || 0) + 1;
    updateBadge(request.tabId);
  }
  save();
});

chrome.webNavigation.onBeforeNavigate.addListener(async ({ tabId, frameId }) => {
  if (frameId !== 0) return;
  await ready;
  tabs[tabId] = 0;
  updateBadge(tabId);
  save();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await ready;
  delete tabs[tabId];
  save();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "resume") return;
  await ready;
  settings.pausedUntil = 0;
  await flush();
  await apply();
});

async function handle(message) {
  await ready;
  if (message.type === "set") {
    if (typeof DEFAULTS[message.key] === "boolean") settings[message.key] = Boolean(message.value);
    if (message.key === "theme") settings.theme = message.value === "light" ? "light" : "dark";
    if (message.key === "enabled") {
      settings.pausedUntil = 0;
      await chrome.alarms.clear("resume");
    }
    await flush();
    if (message.key !== "theme") await apply();
  }
  if (message.type === "pause") {
    settings.pausedUntil = message.minutes ? Date.now() + message.minutes * 60000 : 0;
    await chrome.alarms.clear("resume");
    if (message.minutes) await chrome.alarms.create("resume", { when: settings.pausedUntil });
    await flush();
    await apply();
  }
  if (message.type === "list") {
    const domain = cleanDomain(message.domain);
    if (!domain || !["allowSites", "blockDomains", "allowDomains"].includes(message.list)) {
      return { error: "Enter a valid domain, like example.com" };
    }
    const items = settings[message.list].filter((item) => item !== domain);
    if (!message.remove) items.push(domain);
    settings[message.list] = items;
    await flush();
    await apply();
  }
  if (message.type === "resetStats") {
    stats = EMPTY_STATS();
    tabs = {};
    await flush();
    await apply();
  }
  if (message.type === "import") {
    const data = message.data || {};
    const next = { ...DEFAULTS };
    for (const [key, fallback] of Object.entries(DEFAULTS)) {
      if (Array.isArray(fallback) && Array.isArray(data[key])) next[key] = [...new Set(data[key].map(cleanDomain).filter(Boolean))];
      else if (typeof fallback === "boolean" && typeof data[key] === "boolean") next[key] = data[key];
    }
    next.theme = data.theme === "light" ? "light" : "dark";
    settings = next;
    await chrome.alarms.clear("resume");
    await flush();
    await apply();
  }
  return { settings, stats, tabCount: tabs[message.tabId] || 0, today: stats.days[dayKey()] || 0, active: isActive() };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  handle(message).then(respond, (error) => respond({ error: error.message }));
  return true;
});

chrome.runtime.onInstalled.addListener(apply);
chrome.runtime.onStartup.addListener(apply);
ready.then(() => {
  if (settings.pausedUntil && Date.now() >= settings.pausedUntil) {
    settings.pausedUntil = 0;
    flush().then(apply);
  }
});
