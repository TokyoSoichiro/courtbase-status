const services = [
  { key: "live", label: "参加者速報", icon: "signal" },
  { key: "admin", label: "大会本部", icon: "court" },
  { key: "database", label: "データベース", icon: "database" },
];
const paths = {
  check: "m5 12 4.5 4.5L19 7",
  alert: "M12 6v7m0 4h.01",
  watch: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-4v5l3 2",
  signal: "M3 16a12 12 0 0 1 0-8m3 7a8 8 0 0 1 0-6m15-1a12 12 0 0 1 0 8m-3-7a8 8 0 0 1 0 6m-4-3a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  court: "M2 5h20v14H2zM12 5v14M2 8h20M2 16h20M6 8v8m12-8v8M6 12h12",
  database: "M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5 8 1.5 8 3.5ZM4 6v12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5",
};
const jst = 9 * 60 * 60 * 1000;
const day = 24 * 60 * 60 * 1000;
const freshness = 45 * 60 * 1000;
const dateFormatter = new Intl.DateTimeFormat("ja-JP", {
  year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tokyo",
});
const percent = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 });
const serviceNames = Object.fromEntries(services.map(service => [service.key, service.label]));
const el = id => document.getElementById(id);
const themeSelect = el("theme");
const themeStorageKey = "courtbase-status-theme";
const deviceTheme = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(preference) {
  const chosen = ["light", "dark", "system"].includes(preference) ? preference : "system";
  const dark = chosen === "dark" || (chosen === "system" && deviceTheme.matches);
  document.documentElement.dataset.preference = chosen;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#101a20" : "#fbfcfb";
  themeSelect.value = chosen;
}
applyTheme(document.documentElement.dataset.preference);
themeSelect.addEventListener("change", () => {
  applyTheme(themeSelect.value);
  try { localStorage.setItem(themeStorageKey,themeSelect.value); } catch {}
});
deviceTheme.addEventListener("change", () => applyTheme(document.documentElement.dataset.preference));
window.addEventListener("storage", event => {
  if (event.key === themeStorageKey || event.key === null) applyTheme(event.newValue);
});
let history = null;
let loading = false;
let unavailable = false;
let showAll = false;
let currentSignature = "";
const selection = new Map();

function make(tag, className = "", text = "") {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text) result.textContent = text;
  return result;
}

function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  const path = document.createElementNS(namespace, "path");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 24 24");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

function validTime(value) {
  if (typeof value !== "string") return null;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? stamp : null;
}
function stamp(value) {
  const time = validTime(value);
  return time == null ? "未計測" : dateFormatter.format(new Date(time));
}
function dayKey(time) {
  return new Date(time + jst).toISOString().slice(0, 10);
}
function count(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
function resultAt(key, date) {
  const record = history?.days?.[date]?.[key];
  const ok = count(record?.ok), down = count(record?.down), unknown = count(record?.unknown);
  const type = down ? (ok || unknown ? "partial" : "failed") : unknown ? "indeterminate" : ok ? "healthy" : "unknown";
  return {ok, down, unknown, type};
}
function summary(type, title, description) {
  el("summary").className = "summary " + type;
  el("summary-title").textContent = title;
  el("summary-description").textContent = description;
  el("summary-icon").replaceChildren(icon({healthy:"check", partial:"alert", failed:"alert", unknown:"watch"}[type]));
}

function renderSummary(now) {
  const last = history?.last;
  const at = validTime(last?.at);
  el("last-check").textContent = at == null ? (unavailable ? "最終計測　取得できません" : "最終計測　未計測") : "最終計測　" + stamp(last.at) + " JST";
  if (unavailable) {
    summary("partial", "最新の履歴を取得できません", at == null ? "通信状態を確認し、更新ボタンで再度読み込んでください。" : "前回読み込んだ結果を表示しています。");
    return;
  }
  if (at == null) {
    summary("unknown", "初回の計測を待っています", "計測が完了すると、各サービスの結果が表示されます。");
    return;
  }
  if (now - at > freshness) {
    summary("partial", "計測の更新が遅れています", "最終計測から45分以上経過しました。現在の稼働状況は未確認です。");
    return;
  }
  const failed = services.filter(({key}) => last.services?.[key] === "down");
  const ok = services.filter(({key}) => last.services?.[key] === "ok");
  if (failed.length) {
    summary("failed", "サービスで障害を検知しました", failed.map(service => service.label).join("・") + "の直近の計測に失敗しました。");
  } else if (ok.length === services.length) {
    summary("healthy", "すべてのサービスが正常です", "直近の計測で、3つのサービスが応答しました。");
  } else {
    summary("unknown", "外部から稼働を確認できないサービスがあります", "外部の計測環境からアプリの応答を確かめられなかった項目を「判定不能」と表示しています。");
  }
}

function renderService(service, dates, now) {
  const card = make("article", "service");
  const header = make("div", "service-head");
  const name = make("div", "service-name");
  const mark = make("span", "service-icon");
  mark.append(icon(service.icon)); name.append(mark, make("h3", "", service.label));
  const last = history?.last;
  const at = validTime(last?.at);
  const status = last?.services?.[service.key];
  const outdated = at != null && (unavailable || now - at > freshness);
  const known = at != null && ["ok","down"].includes(status);
  const state = status === "unknown" ? "判定不能" : !known ? (unavailable ? "取得できません" : "未計測") : (outdated ? "最終計測 " : "") + (status === "ok" ? "正常" : "障害を検知");
  const badge = make("span", "badge " + (!known || outdated ? "unknown" : status === "ok" ? "healthy" : "failed"), state);
  header.append(name,badge);
  const bars = make("div", "bars");
  bars.setAttribute("role","group");
  bars.setAttribute("aria-label", service.label + "の日別計測。左右の矢印で日付を移動できます。");
  const detail = make("div", "day-detail");
  detail.setAttribute("aria-live", "polite");
  const buttons = [];
  let totalOk = 0, totalDown = 0, totalUnknown = 0;
  function choose(i) {
    selection.set(service.key, dates[i]);
    buttons.forEach((button, j) => {
      button.tabIndex = i === j ? 0 : -1;
      button.setAttribute("aria-pressed", String(i === j));
    });
    detail.textContent = buttons[i].title;
  }
  dates.forEach((date, i) => {
    const {ok, down, unknown, type} = resultAt(service.key, date);
    const label = date.replaceAll("-", "/") + "　" + (ok + down + unknown ? "成功 " + ok + "回 ／ 失敗 " + down + "回 ／ 判定不能 " + unknown + "回" : "未計測");
    totalOk += ok; totalDown += down; totalUnknown += unknown;
    const bar = make("button", "bar " + type);
    bar.type = "button";
    bar.title = label;
    bar.tabIndex = i === dates.length - 1 ? 0 : -1;
    bar.setAttribute("aria-label", service.label + " " + label);
    bar.setAttribute("aria-pressed", "false");
    bar.addEventListener("click", () => choose(i));
    bar.addEventListener("keydown", event => {
      const delta = {ArrowLeft:-1, ArrowRight:1, Home:-dates.length, End:dates.length}[event.key];
      if (delta == null) return;
      event.preventDefault();
      const next = Math.min(dates.length-1, Math.max(0,i + delta));
      choose(next); buttons[next].focus();
    });
    buttons.push(bar);
    bars.append(bar);
  });
  const prior = dates.indexOf(selection.get(service.key));
  if (prior >= 0) choose(prior);
  const denominator = totalOk + totalDown;
  const ends = make("div", "service-ends");
  const ratio = denominator ? percent.format(100 * totalOk / denominator) + "%" : totalUnknown ? "判定不能" : "未計測";
  ends.append(make("span", "", dates[0].slice(5).replace("-", "/")), make("span","","今日"), make("span","","観測成功率 " + ratio));
  card.append(header,bars,ends,detail);
  return card;
}

function renderIncidents() {
  const incidents = (history?.incidents || []).filter(i => serviceNames[i?.service] && validTime(i.startedAt) != null)
    .slice().sort((a,b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const area = el("incidents");
  area.replaceChildren();
  if (!incidents.length) {
    const empty = make("div","incident-empty");
    const known = validTime(history?.last?.at) != null;
    empty.append(make("strong","", unavailable && !history ? "履歴を取得できません" : known ? "記録された障害はありません" : "記録はまだありません"));
    if (validTime(history?.startedAt) != null) empty.append(make("p","","観測開始　" + stamp(history.startedAt)));
    else if (!known && !unavailable) empty.append(make("p","","計測が始まると、障害と復旧の記録がここに表示されます。"));
    area.append(empty);
    return;
  }
  for (const incident of showAll ? incidents : incidents.slice(0,8)) {
    const ended = validTime(incident.resolvedAt) != null;
    const row = make("article","incident");
    const copy = make("div");
    copy.append(make("h3", "", serviceNames[incident.service]), make("p", "", "検知　" + stamp(incident.startedAt)));
    if (ended) copy.append(make("p","","復旧　" + stamp(incident.resolvedAt)));
    row.append(copy,make("span","badge " + (ended ? "healthy" : "failed"),ended ? "復旧済み" : "復旧未確認"));
    area.append(row);
  }
  if (incidents.length > 8) {
    const wrap = make("div","more-wrap");
    const more = make("button","more", showAll ? "表示を減らす" : "全" + incidents.length + "件を表示");
    more.type = "button"; more.setAttribute("aria-expanded",String(showAll));
    more.addEventListener("click",() => { showAll = !showAll; renderIncidents(); area.querySelector(".more")?.focus(); });
    wrap.append(more); area.append(wrap);
  }
}

function render() {
  const now = Date.now();
  const first = now - 89 * day;
  const dates = Array.from({length:90}, (_,i) => dayKey(first + i * day));
  renderSummary(now);
  const at = validTime(history?.last?.at);
  const stale = at != null && now - at > freshness;
  const signature = JSON.stringify([history, dates[89], stale, unavailable]);
  if (signature !== currentSignature) {
    const focused = document.activeElement;
    const restore = focused?.classList.contains("bar") ? focused.getAttribute("aria-label") : null;
    el("services").replaceChildren(...services.map(service => renderService(service, dates, now)));
    renderIncidents();
    if (restore) [...el("services").querySelectorAll(".bar")].find(b => b.getAttribute("aria-label") === restore)?.focus({preventScroll:true});
    currentSignature = signature;
  }
}

async function refresh(manual = false) {
  if (loading) return;
  loading = true;
  el("refresh").disabled = true;
  if (manual) el("feedback").textContent = "計測履歴を再取得しています。";
  try {
    const response = await fetch("./history.json", {cache:"no-store", signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error("history response failed");
    const data = await response.json();
    if (!data || typeof data.days !== "object" || !Array.isArray(data.incidents) || !("last" in data)) throw new Error("invalid history");
    history = data; unavailable = false;
  } catch {
    unavailable = true;
  } finally {
    loading = false;
    el("refresh").disabled = false;
    el("feedback").textContent = manual && !unavailable ? "計測履歴を再取得しました。" : "";
    render();
  }
}

el("refresh").addEventListener("click", () => refresh(true));
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 60000);
refresh();
