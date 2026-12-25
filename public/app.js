import { setupDesk } from "./setup.js";
import { agentControls, sourceControls } from "./connections.js";
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const icon = (n) => `<i style="mask-image:url(/icons/${n}.svg)"></i>`;
const brand =
  '<div class="brand"><span><svg viewBox="0 0 32 32" width="28" fill="white"><path d="M4 14 28 4 18 28l-4-10 9-9-11 7Z"/><path opacity=".65" d="m4 18 7 2-5 6Z"/></svg></span>RelayDesk</div>';
let token = location.hash.slice(1) || localStorage.relayAdmin || "";
history.replaceState(null, "", location.pathname);
let cfg,
  page = 0,
  tab = 0,
  selected,
  timer,
  notice;
function toast(s) {
  $("#toast").textContent = s;
  clearTimeout(notice);
  notice = setTimeout(() => ($("#toast").textContent = ""), 3000);
}
async function api(route, body) {
  const res = await fetch("/api/admin/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Перевірте дані та підключення");
  return res.json();
}
async function start() {
  try {
    cfg = await api("settings");
    localStorage.relayAdmin = token;
    show(0);
  } catch {
    $("#app").innerHTML =
      `<form class="login card">${brand}<h2>Вхід до панелі</h2><p>Введіть ключ адміністратора або відкрийте посилання з журналу запуску RelayDesk.</p><input type="password" placeholder="Ключ адміністратора" required><button class="primary">Увійти</button></form>`;
    $("form").onsubmit = (e) => {
      e.preventDefault();
      token = $("input").value;
      start().then(() => {
        if (!cfg) toast("Не вдалося увійти");
      });
    };
  }
}
const pages = [
  [
    "plug",
    "Інтеграція",
    "Додайте чат підтримки на сайт або у свій застосунок.",
  ],
  ["inbox", "Вхідні", "Переглядайте діалоги та долучайтеся до розмов."],
  [
    "book-open",
    "База знань",
    "Додайте запитання клієнтів і перевірені відповіді.",
  ],
  ["bot", "AI-агент", "Налаштуйте ім’я та привітання асистента."],
  [
    "headset",
    "Оператори",
    "Відкрийте робоче місце оператора або вбудуйте його у внутрішню систему.",
  ],
];
function show(n) {
  clearInterval(timer);
  page = n;
  const [, , desc] = pages[n];
  $("#app").innerHTML =
    `<aside>${brand}<div class="label">Робочий простір</div><nav>${[1, 4, 3, 2, 0].map((k) => `<button data-page="${k}" class="${k === n ? "active" : ""}">${icon(pages[k][0])}${pages[k][1]}</button>`).join("")}</nav>
 <div class="bottom"><div class="status"><em></em>${cfg.model ? "AI налаштовано" : "Режим FAQ"}</div><button id="logout">${icon("log-out")}Вийти</button></div></aside>
 <main><header><div><h1>${pages[n][1]}</h1><p>${desc}</p></div>${n === 4 ? '<a class="primary launchDesk" href="/operator#open" target="_blank" rel="noopener">Відкрити панель ↗</a>' : n === 1 ? "" : `<button class="primary" id="save">${icon("check")}Зберегти зміни</button>`}</header><section></section></main>`;
  document
    .querySelectorAll("[data-page]")
    .forEach((b) => (b.onclick = () => show(+b.dataset.page)));
  $("#logout").onclick = () => {
    localStorage.removeItem("relayAdmin");
    location.reload();
  };
  if (n === 4) return setupDesk(api, toast);
  if (n === 1) return inbox();
  const draft = structuredClone(cfg);
  $("#save").onclick = async () => {
    try {
      const updated = await api("settings", draft);
      Object.assign(cfg.ai, updated.ai);
      cfg = { ...updated, ai: cfg.ai };
      if (n === 3)
        $(".status").innerHTML = "<em></em>" + (cfg.model ? "AI" : "FAQ");
      toast("Зміни збережено");
      return true;
    } catch {
      toast("Заповніть усі поля та перевірте з’єднання");
    }
  };
  if (n === 2) {
    $("section").innerHTML =
      '<div class="card"><div id="faq"></div><button id="add">' +
      icon("plus") +
      "Додати запитання</button></div>";
    const list = () => {
      $("#faq").innerHTML = draft.faq
        .map(
          (f, i) =>
            `<div class="item"><button aria-label="Видалити">${icon("trash-2")}</button><label>Запитання ${i + 1}<input maxlength="200" value="${esc(f.q)}"></label><label>Відповідь<textarea maxlength="2000">${esc(f.a)}</textarea></label></div>`,
        )
        .join("");
      document.querySelectorAll(".item").forEach((el, i) => {
        el.querySelector("input").oninput = (e) =>
          (draft.faq[i].q = e.target.value);
        el.querySelector("textarea").oninput = (e) =>
          (draft.faq[i].a = e.target.value);
        el.querySelector("button").onclick = () => {
          draft.faq.splice(i, 1);
          list();
        };
      });
    };
    list();
    sourceControls(draft, list, api, toast, cfg.ai);
    $("#add").onclick = () => {
      draft.faq.push({ q: "", a: "" });
      list();
      $("#add").scrollIntoView();
    };
    return;
  }
  $("section").innerHTML =
    `<div class="grid"><div id="left"></div><div class="scene"><div class="badge">${icon("eye")}Попередній перегляд</div><div id="preview"></div></div></div>`;
  const script = document.createElement("script");
  script.src = "/widget.js";
  script.dataset.preview = "";
  const update = () =>
    $("#preview")?.configure?.({
      ...draft,
      questions: draft.faq.slice(0, 2).map((f) => f.q),
    });
  script.onload = update;
  $("#preview").append(script);
  if (n === 3) {
    $("#left").innerHTML =
      `<div class="card"><h2>Профіль агента</h2><label>Ім’я<input maxlength="50" value="${esc(draft.name)}"></label><label>Привітання<textarea maxlength="500">${esc(draft.welcome)}</textarea></label></div>`;
    $("input").oninput = (e) => {
      draft.name = e.target.value;
      update();
    };
    agentControls(draft.ai, api, toast, cfg.ai);
    $("textarea").oninput = (e) => {
      draft.welcome = e.target.value;
      update();
    };
    return;
  }
  const colors = [
    "#087e71",
    "#3778df",
    "#7556d8",
    "#c04985",
    "#cf5b2a",
    "#243344",
  ];
  $("#left").innerHTML =
    `<div class="card"><h2>Спосіб інтеграції</h2><div class="tabs">${[
      ["panels-top-left", "Сайт"],
      ["braces", "JavaScript"],
      ["terminal", "REST API"],
    ]
      .map(([i, t]) => `<button>${icon(i)}${t}</button>`)
      .join("")}</div><div id="instructions"></div></div>
 <div class="card"><h2>Вигляд віджета</h2><p>Виберіть основний колір чату.</p><div class="colors">${colors.map((c) => `<button aria-label="${c}" style="background:${c}"></button>`).join("")}<label title="Власний колір">${icon("plus")}<input type="color" value="${draft.color}"></label></div><button class="link">${icon("sliders-horizontal")}Ім’я та привітання ${icon("arrow-up-right")}</button></div>`;
  function color(c) {
    draft.color = c;
    update();
    document.querySelectorAll(".colors button").forEach((b, i) => {
      b.innerHTML = colors[i] === c ? icon("check") : "";
      b.onclick = () => color(colors[i]);
    });
    $(".colors label").style.background = colors.includes(c) ? "" : c;
  }
  color(draft.color);
  $("input").oninput = (e) => color(e.target.value);
  $(".link").onclick = () => show(3);
  const url = location.origin;
  const snippets = [
    `<script
  src="${url}/widget.js"
  defer>
</script>`,
    `const res = await fetch(
  "${url}/api/v1/chat", {
    method: "POST",
    headers: {"Content-Type":"application/json"},
    body: JSON.stringify({message:"Привіт"})
  });
const chat = await res.json();`,
    `curl -X POST ${url}/api/v1/chat \\
  -H 'Content-Type: application/json' \\
  -d '{"message":"Привіт"}'`,
  ];
  function switchTab(t) {
    tab = t;
    document.querySelectorAll(".tabs button").forEach((b, i) => {
      b.classList.toggle("chosen", i === t);
      b.onclick = () => switchTab(i);
    });
    $("#instructions").innerHTML =
      `<p>${["Вставте цей код перед закривальним тегом <code>&lt;/body&gt;</code> на своєму сайті.", "Створіть діалог через fetch. Збережіть id і token для наступних повідомлень.", "Надішліть перше повідомлення. Для продовження використовуйте /chat/{id} та Bearer token."][t]}</p><div class="snippet"><div><strong>${["HTML", "JavaScript", "cURL"][t]}</strong><button id="copy">${icon("copy")}Копіювати</button></div><pre></pre></div>`;
    $("pre").textContent = snippets[t];
    if (!t)
      $("pre").innerHTML = esc(snippets[t])
        .replaceAll("script", "<b>script</b>")
        .replace(/"[^"]+"/, "<u>$&</u>");
    $("#copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(snippets[t]);
        toast("Код скопійовано");
      } catch {
        const r = document.createRange();
        r.selectNodeContents($("pre"));
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        toast("Натисніть Ctrl+C");
      }
    };
  }
  switchTab(tab);
}
function inbox() {
  $("section").innerHTML =
    '<div class="card inbox"><div id="list"></div><div id="thread"><div id="history"></div><form><input placeholder="Відповідь оператора" maxlength="2000" required><button class="primary">Надіслати</button><button type="button">Завершити</button></form></div></div>';
  const form = $("form"),
    input = $("input");
  let last;
  async function refresh() {
    const chats = await api("chats");
    if (!form.isConnected) return;
    const c = chats.find((x) => x.id === selected) || chats[0];
    $("#list").innerHTML =
      chats
        .map(
          (x) =>
            `<button class="${c === x ? "active" : ""}"><strong>${esc(x.messages[0].text.slice(0, 45))}</strong>${{ bot: "Асистент", waiting: "Очікує оператора", human: "Оператор", closed: "Завершено" }[x.status]}</button>`,
        )
        .join("") ||
      "<p>Діалогів ще немає. Напишіть у чаті попереднього перегляду.</p>";
    $("#thread").hidden = !c;
    if (!c) return;
    document.querySelectorAll("#list button").forEach(
      (b, i) =>
        (b.onclick = () => {
          selected = chats[i].id;
          input.value = "";
          refresh();
        }),
    );
    selected = c.id;
    if (last === c.id + c.updated) return;
    last = c.id + c.updated;
    form.hidden = c.status === "closed";
    $("#history").innerHTML = c.messages
      .map(
        (m) =>
          `<p><strong>${{ bot: "Асистент", operator: "Оператор", user: "Клієнт" }[m.role]}</strong> ${esc(m.text)}</p>`,
      )
      .join("");
    $("#history").scrollTop = $("#history").scrollHeight;
  }
  async function reply(body) {
    try {
      await api("chat/" + selected, body);
      input.value = "";
      await refresh();
    } catch {
      toast("Не вдалося оновити діалог");
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    reply({ message: input.value });
  };
  $("form button:last-child").onclick = () => reply({ close: true });
  const poll = () =>
    refresh().catch(() => toast("Не вдалося отримати діалоги"));
  poll();
  timer = setInterval(poll, 4000);
}
start();
