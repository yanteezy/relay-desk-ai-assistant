const $ = (s) => document.querySelector(s);
const labels = {
  waiting: "Очікує оператора",
  bot: "Відповідає AI",
  human: "У роботі",
  closed: "Завершено",
};
const roles = { user: "Клієнт", operator: "Оператор", bot: "AI-асистент" };
const drafts = new Map();
let key = "",
  items = [],
  filter = "all",
  current,
  revision,
  pending = false,
  epoch = 0,
  notice;
const field = $("#reply");
const title = (id) => "Гість · " + id.slice(-6).toUpperCase();
const time = (at) =>
  new Date(at).toLocaleTimeString("uk", { hour: "2-digit", minute: "2-digit" });
function add(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}
function toast(text) {
  clearTimeout(notice);
  $("#toast").textContent = text;
  notice = setTimeout(() => ($("#toast").textContent = ""), 3500);
}
function logout(message = "") {
  epoch++;
  key = "";
  items = [];
  current = revision = null;
  drafts.clear();
  field.value = "";
  $("#query").value = "";
  $("#log").replaceChildren();
  $("#rows").replaceChildren();
  $("#who").textContent = "";
  $("#desk").hidden = $("#exit").hidden = true;
  $("#login").hidden = false;
  $("#login p:last-child").textContent = message;
  $("#networkState").textContent = "";
  try {
    sessionStorage.removeItem("deskKey");
  } catch {}
}
$("#exit").onclick = () => logout();
async function request(route, body) {
  const version = epoch;
  const r = await fetch("/api/operator/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (version !== epoch) throw Error();
  if (r.status === 401) logout("Ключ недійсний. Отримайте актуальний ключ.");
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function render() {
  const q = $("#query").value.trim().toLowerCase();
  const found = items.filter(
    (c) =>
      (filter === "all" || filter === c.status) &&
      (!q ||
        title(c.id).toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))),
  );
  $("#count").textContent = found.length;
  $("#rows").replaceChildren();
  if (!found.length) add($("#rows"), "p", "Немає звернень за цим фільтром.");
  for (const c of found) {
    const b = add($("#rows"), "button", "", c.id === current ? "chosen" : "");
    add(b, "span", c.id.slice(-2).toUpperCase(), "badgeUser");
    const box = add(b, "div", "");
    add(box, "time", time(c.updated));
    add(box, "b", title(c.id));
    add(box, "p", c.messages.at(-1)?.text || "");
    add(box, "small", labels[c.status], c.status);
    b.onclick = () => {
      current = c.id;
      $("#desk").classList.add("opened");
      render();
    };
  }
  for (const b of document.querySelectorAll("[data-filter]"))
    b.classList.toggle("active", b.dataset.filter === filter);
  const c = items.find((c) => c.id === current);
  $("#empty").hidden = !!c;
  $("#room").hidden = !c;
  if (!c) {
    $("#desk").classList.remove("opened");
    revision = null;
    return;
  }
  const stamp = c.id + c.updated;
  if (stamp === revision) return;
  revision = stamp;
  $("#who").textContent = title(c.id);
  $("#stage").textContent = labels[c.status];
  $("#take").hidden = ["human", "closed"].includes(c.status);
  $("#closeChat").hidden = $("#compose").hidden = c.status === "closed";
  const log = $("#log");
  log.replaceChildren();
  for (const m of c.messages) {
    const el = add(log, "div", "", m.role);
    add(el, "small", roles[m.role] + (m.at ? " · " + time(m.at) : ""));
    add(el, "p", m.text);
  }
  field.value = drafts.get(c.id) || "";
  log.scrollTop = log.scrollHeight;
}
let ticket = 0;
async function refresh() {
  const seq = ++ticket;
  try {
    const next = await request("chats");
    if (seq !== ticket || !key) return;
    items = next;
    $("#desk").hidden = $("#exit").hidden = false;
    $("#login").hidden = true;
    $("#networkState").textContent = "● Онлайн";
    const n = items.filter((c) => c.status === "waiting").length;
    document.title = (n ? "(" + n + ") " : "") + "RelayDesk · Оператор";
    render();
  } catch {
    if (key) {
      $("#networkState").textContent = "Немає зв’язку";
      if ($("#desk").hidden) logout("Не вдалося підключитися");
    }
  }
}
function login(token) {
  epoch++;
  key = token.trim();
  try {
    sessionStorage.setItem("deskKey", key);
  } catch {}
  refresh();
}
$("#login").onsubmit = (e) => {
  e.preventDefault();
  login($("#token").value);
  $("#token").value = "";
};
$("#query").oninput = render;
for (const b of document.querySelectorAll("[data-filter]"))
  b.onclick = () => {
    filter = b.dataset.filter;
    render();
  };
$("#back").onclick = () => {
  current = null;
  render();
};
async function act(body) {
  if (pending) return;
  const c = items.find((c) => c.id === current);
  if (!c) return;
  pending = true;
  field.disabled = true;
  try {
    await request("chat/" + c.id, { ...body, updated: c.updated });
    if (!body.take) {
      drafts.delete(c.id);
      if (current === c.id) field.value = "";
    }
  } catch (e) {
    toast(
      e.message === "409"
        ? "Діалог оновився. Перевірте останні повідомлення."
        : "Дію не виконано. Перевірте з’єднання.",
    );
  } finally {
    pending = false;
    field.disabled = false;
    if (key) await refresh();
    if (body.message && current === c.id) field.focus();
  }
}
$("#take").onclick = () => act({ take: true });
$("#closeChat").onclick = () => {
  if (confirm("Завершити діалог?")) act({ close: true });
};
field.oninput = () => drafts.set(current, field.value);
field.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("#compose").requestSubmit();
  }
};
$("#compose").onsubmit = (e) => {
  e.preventDefault();
  if (field.value.trim()) act({ message: field.value.trim() });
};
for (const b of document.querySelectorAll("#quick button"))
  b.onclick = () => {
    field.value = b.textContent + " " + field.value;
    field.oninput();
    field.focus();
  };
async function start() {
  let stored = "";
  try {
    stored = sessionStorage.getItem("deskKey");
    if (window === top && location.hash === "#open") {
      history.replaceState(null, "", location.pathname);
      const r = await fetch("/api/admin/operator", {
        headers: { Authorization: "Bearer " + localStorage.relayAdmin },
      });
      if (r.ok) stored = (await r.json()).token;
    }
  } catch {}
  if (stored) login(stored);
  else logout();
}
start();
setInterval(() => {
  if (key && !document.hidden && !pending) refresh();
}, 3000);
