const OPTIONS = {
  block: [
    ["ads", "Advertising trackers", "Ad networks and bidding servers"],
    ["analytics", "Analytics trackers", "Visit tracking and session recorders"],
    ["social", "Social trackers", "Like buttons and social pixels"],
    ["fingerprint", "Fingerprinting and data brokers", "Device ID and profile building"],
    ["miners", "Cryptominers", "Scripts that mine coins on your CPU"],
    ["pings", "Tracking pings", "Click beacons sent to other sites"]
  ],
  privacy: [
    ["cookies", "Block third-party cookies", "Stops most cross-site tracking"],
    ["sandbox", "Disable Chrome ad APIs", "Topics, ad measurement, ad auctions"],
    ["params", "Clean tracking links", "Removes utm, fbclid, gclid and more"],
    ["gpc", "Global Privacy Control", "Asks sites not to sell or share data"],
    ["referrer", "Hide referrer", "May break some logins or videos"],
    ["webrtc", "WebRTC IP protection", "May affect some video calls"],
    ["prefetch", "Disable preloading", "No early connections to unvisited pages"]
  ]
};

const LISTS = [
  ["allowSites", "Paused sites", "Nothing is blocked while you visit these"],
  ["blockDomains", "My block list", "Extra domains to block everywhere"],
  ["allowDomains", "Always allow", "Domains that are never blocked"]
];

const NAMES = { ads: "Advertising", analytics: "Analytics", social: "Social", fingerprint: "Fingerprinting", miners: "Cryptomining", custom: "Custom list", pings: "Pings" };

const $ = (selector) => document.querySelector(selector);
let state;
let tab;
let site = "";
let origin = "";

function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function toast(text) {
  const box = $("#toast");
  box.textContent = text;
  box.style.display = "block";
  clearTimeout(box.timer);
  box.timer = setTimeout(() => (box.style.display = "none"), 2500);
}

async function send(message) {
  const reply = await chrome.runtime.sendMessage({ ...message, tabId: tab?.id });
  if (reply.error) {
    toast(reply.error);
    return false;
  }
  state = reply;
  render();
  return true;
}

function buildOptions() {
  for (const [section, items] of Object.entries(OPTIONS)) {
    for (const [key, title, note] of items) {
      const input = element("input", { type: "checkbox", ariaLabel: title });
      input.dataset.key = key;
      $("#" + section).append(element("div", { className: "card" },
        element("div", {}, element("b", { textContent: title }), element("small", { textContent: note })),
        element("label", { className: "switch" }, input, element("span"))
      ));
    }
  }
  for (const [list, title, note] of LISTS) {
    const input = element("input", { type: "text", placeholder: "example.com" });
    const form = element("form", { className: "row" }, input, element("button", { className: "btn", textContent: "Add" }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (await send({ type: "list", list, domain: input.value })) input.value = "";
    });
    $("#lists").append(
      element("h2", { textContent: title }),
      element("small", { textContent: note }),
      form,
      element("ul", { id: list })
    );
  }
}

function fill(id, rows) {
  const list = $("#" + id);
  list.replaceChildren(...rows.map(([left, right]) => element("li", {}, element("span", { textContent: left }), element("em", { textContent: right }))));
  if (!rows.length) list.append(element("li", {}, element("em", { textContent: "Nothing yet" })));
}

function renderChart() {
  const bars = [];
  const max = Math.max(1, ...Object.values(state.stats.days));
  for (let back = 6; back >= 0; back -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - back);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const value = state.stats.days[key] || 0;
    const bar = element("i");
    bar.style.height = `${(value / max) * 65}px`;
    bars.push(element("div", {}, element("span", { textContent: value }), bar, element("span", { textContent: date.toLocaleDateString("en", { weekday: "short" }) })));
  }
  $("#chart").replaceChildren(...bars);
}

function pausedSite() {
  return state.settings.allowSites.find((item) => site === item || site.endsWith("." + item));
}

function render() {
  const { settings, stats, active } = state;
  document.documentElement.dataset.theme = settings.theme;
  for (const input of document.querySelectorAll("input[data-key]")) input.checked = settings[input.dataset.key];

  const snoozed = settings.enabled && Date.now() < settings.pausedUntil;
  $("#status").textContent = snoozed
    ? `Snoozed until ${new Date(settings.pausedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : !active ? "Protection is off" : pausedSite() ? "Paused on this site" : "Protection is on";
  $("#resume").hidden = !snoozed;
  for (const button of document.querySelectorAll("[data-pause]")) button.disabled = !settings.enabled;

  $("#tabCount").textContent = state.tabCount;
  $("#today").textContent = state.today;
  $("#total").textContent = stats.total;
  $("#cleaned").textContent = stats.cleaned;

  $("#siteName").textContent = site || "No website open";
  $("#siteNote").textContent = !site ? "Open a web page to use this" : pausedSite() ? "Allowed, reload to see changes" : "Protection applies here";
  $("#siteToggle").textContent = pausedSite() ? "Resume on site" : "Pause on site";
  $("#siteToggle").disabled = !site;
  $("#forget").disabled = !site;

  renderChart();
  fill("categories", Object.entries(stats.categories).sort((a, b) => b[1] - a[1]).map(([key, count]) => [NAMES[key], count]));
  fill("top", Object.entries(stats.domains).sort((a, b) => b[1] - a[1]).slice(0, 8));
  fill("log", stats.log.slice(0, 30).map((entry) => [
    entry.site ? `${entry.host} on ${entry.site}` : entry.host,
    new Date(entry.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  ]));

  for (const [list] of LISTS) {
    const rows = settings[list].map((domain) => {
      const remove = element("button", { className: "btn", textContent: "Remove" });
      remove.addEventListener("click", () => send({ type: "list", list, domain, remove: true }));
      return element("li", {}, element("span", { textContent: domain }), remove);
    });
    $("#" + list).replaceChildren(...rows);
  }
}

function confirmClick(button, action) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    if (button.dataset.armed) {
      delete button.dataset.armed;
      button.textContent = label;
      await action();
      return;
    }
    button.dataset.armed = "1";
    button.textContent = "Confirm?";
    setTimeout(() => {
      delete button.dataset.armed;
      button.textContent = label;
    }, 3000);
  });
}

function bind() {
  for (const button of document.querySelectorAll("nav button")) {
    button.addEventListener("click", () => {
      document.querySelectorAll("nav button, section").forEach((node) => node.classList.remove("on"));
      button.classList.add("on");
      $("#" + button.dataset.tab).classList.add("on");
    });
  }
  document.addEventListener("change", (event) => {
    const key = event.target.dataset.key;
    if (key) send({ type: "set", key, value: event.target.checked });
  });
  for (const button of document.querySelectorAll("[data-pause]")) {
    button.addEventListener("click", () => send({ type: "pause", minutes: Number(button.dataset.pause) }));
  }
  $("#resume").addEventListener("click", () => send({ type: "pause", minutes: 0 }));
  $("#siteToggle").addEventListener("click", async () => {
    const existing = pausedSite();
    if (await send({ type: "list", list: "allowSites", domain: existing || site, remove: Boolean(existing) })) {
      chrome.tabs.reload(tab.id);
    }
  });
  confirmClick($("#forget"), async () => {
    await chrome.browsingData.remove({ origins: [origin] }, { cookies: true, localStorage: true, indexedDB: true, cacheStorage: true, serviceWorkers: true });
    toast("Site data cleared");
  });
  confirmClick($("#reset"), () => send({ type: "resetStats" }));
  $("#theme").addEventListener("click", () => send({ type: "set", key: "theme", value: state.settings.theme === "dark" ? "light" : "dark" }));
  $("#export").addEventListener("click", () => {
    const { pausedUntil, ...data } = state.settings;
    $("#backup").value = JSON.stringify(data, null, 2);
    $("#backup").select();
    toast("Copy the text and keep it somewhere safe");
  });
  $("#import").addEventListener("click", async () => {
    try {
      const data = JSON.parse($("#backup").value);
      if (await send({ type: "import", data })) toast("Settings imported");
    } catch {
      toast("That is not a valid backup");
    }
  });
}

async function start() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (/^https?:/.test(tab?.url || "")) {
    const url = new URL(tab.url);
    origin = url.origin;
    site = url.hostname.replace(/^www\./, "");
  }
  buildOptions();
  bind();
  await send({ type: "get" });
  setInterval(() => send({ type: "get" }), 2000);
}

start();
