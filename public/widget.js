(() => {
  const script = document.currentScript,
    base = new URL(script.src).origin;
  const preview = script.hasAttribute("data-preview");
  const host = preview
    ? document.querySelector("#preview")
    : document.body.appendChild(document.createElement("div"));
  const root = host.attachShadow({ mode: "open" });
  // Inline paths keep the widget independent of cross-origin icon requests.
  const svg = (d) =>
    '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="' +
    d +
    '"/></svg>';
  const spark = svg(
    "M10 3Q10 12 2 13Q10 13 10 22Q11 13 19 13Q11 12 10 3Z M19 2V8 M16 5H22",
  );
  root.innerHTML = `<style>
:host{all:initial;display:block;--accent:#087e71}
*{box-sizing:border-box}button,input{font:inherit;color:inherit;background:none;border:none;min-width:0}button{cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.wrap{font:14px/1.55 system-ui,sans-serif;color:#1e333b;${preview ? "" : "position:fixed;bottom:18px;right:18px;z-index:2147483000;"}}
article{display:flex;flex-direction:column;overflow:hidden;background:white;border-radius:22px;box-shadow:0 12px 44px #123b3921,0 2px 6px #123b3910;width:${preview ? "100%" : "min(370px,calc(100vw - 36px))"};height:${preview ? "460px" : "min(550px,calc(100dvh - 110px))"}}
header{display:flex;gap:12px;align-items:center;padding:19px 20px;border-bottom:1px solid #edf0f2}
.avatar,.launch,form button{border-radius:50%;background:var(--accent);color:white;width:42px;height:42px;display:grid;place-items:center;flex:none}
b{font-size:16px;display:block;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}small{color:#63747a;font-size:12px}small:before{content:'';display:inline-block;width:7px;height:7px;background:#16bd81;margin-right:6px;border-radius:100%}
main{flex:1;overflow:auto;padding:20px;scrollbar-width:thin}
p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 10px;padding:12px 15px;border-radius:4px 16px 16px 16px;background:#f2f5f6;width:fit-content;max-width:93%}
.user{background:var(--accent);color:white;margin-left:auto;border-radius:16px 4px 16px 16px}
nav{display:grid;justify-items:start;gap:8px;margin-top:18px}
nav button{border:1px solid color-mix(in srgb,var(--accent) 27%,white);color:var(--accent);padding:7px 13px;border-radius:18px;font-size:13px;font-weight:500;text-align:left;overflow-wrap:anywhere}
nav button:hover{background:color-mix(in srgb,var(--accent) 6%,white)}
form{margin:8px 16px 0;display:flex;align-items:center;padding:7px 8px 7px 13px;border:1px solid #dfe6e7;border-radius:15px}
input{flex:1;outline:none}form:focus-within{border-color:var(--accent)}form button{width:34px;height:34px}footer{text-align:center;font-size:11px;color:#829097;padding:10px}
.launch{margin:12px 0 0 auto;width:52px;height:52px;box-shadow:0 4px 14px #152c3133}
[hidden]{display:none!important}
</style><div class="wrap"><article ${preview ? "" : "hidden"}><header><div class="avatar">${spark}</div><div style="flex:1;min-width:0"><b></b><small>Онлайн</small></div><button title="Нова розмова">${svg("M3 11a9 9 0 1 1 2 7M3 4v7h7")}</button><button title="Згорнути" style="margin-left:6px">${svg("M5 12h14")}</button></header>
<main></main><form><input aria-label="Повідомлення" placeholder="Напишіть повідомлення…" required maxlength="2000"><button aria-label="Надіслати">${svg("M21 3 3 10l8 3 3 8 7-18ZM11 13 21 3")}</button></form><footer>Працює на RelayDesk</footer></article><button class="launch" aria-label="Чат підтримки" ${preview ? "hidden" : ""}>${svg("M21 11a9 9 0 0 1-12 9l-6 1 1-6A9 9 0 1 1 21 11ZM8 11h8")}</button></div>`;
  const $ = (s) => root.querySelector(s),
    main = $("main"),
    input = $("input");
  let cfg,
    chat,
    pending = false,
    generation = 0;
  const storage = (preview ? "relaydesk-preview:" : "relaydesk:") + base;
  try {
    chat = JSON.parse(localStorage.getItem(storage));
  } catch {}
  function render() {
    if (!cfg) return;
    $(".wrap").style.setProperty("--accent", cfg.color);
    $("b").textContent = chat?.status === "human" ? "Оператор" : cfg.name;
    $("small").textContent =
      { closed: "Завершено", waiting: "Очікуємо оператора" }[chat?.status] ||
      "Онлайн";
    main.replaceChildren();
    function line(text, role) {
      const p = document.createElement("p");
      p.textContent = text;
      p.className = role;
      main.append(p);
    }
    line(cfg.welcome, "bot");
    for (const m of chat?.messages || []) line(m.text, m.role);
    if (pending) line("…", "bot");
    else if (!chat) {
      const nav = document.createElement("nav");
      for (const q of [...cfg.questions, "Зв’язатися з оператором"]) {
        const btn = document.createElement("button");
        btn.textContent = q;
        btn.onclick = () => send(q);
        nav.append(btn);
      }
      main.append(nav);
    }
    $("form").hidden = chat?.status === "closed";
    main.scrollTop = chat ? main.scrollHeight : 0;
  }
  async function request(message) {
    const version = generation;
    const res = await fetch(
      base + "/api/v1/chat" + (chat ? "/" + chat.id : ""),
      {
        method: message ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(chat ? { Authorization: "Bearer " + chat.token } : {}),
        },
        body: message ? JSON.stringify({ message }) : undefined,
      },
    );
    if (!res.ok) throw Error();
    const data = await res.json();
    if (version !== generation || (data.updated === chat?.updated && !message))
      return;
    chat = { ...chat, ...data };
    try {
      localStorage.setItem(
        storage,
        JSON.stringify({ id: chat.id, token: chat.token }),
      );
    } catch {}
    render();
  }
  async function send(message) {
    if (pending || !message.trim()) return;
    pending = true;
    generation++;
    input.value = "";
    render();
    let failed = false;
    try {
      await request(message);
    } catch {
      input.value = message;
      failed = true;
    }
    pending = false;
    render();
    if (failed) $("small").textContent = "Не надіслано. Спробуйте ще раз";
  }
  $("form").onsubmit = (e) => {
    e.preventDefault();
    send(input.value);
  };
  $("header button").onclick = () => {
    if (pending) return;
    generation++;
    chat = null;
    try {
      localStorage.removeItem(storage);
    } catch {}
    render();
  };
  $(".launch").onclick = $("header button:last-child").onclick = () => {
    $("article").hidden = !$("article").hidden;
    $(".launch").hidden = !$("article").hidden;
  };
  if (preview)
    host.configure = (data) => {
      const restore = !cfg && chat;
      cfg = data;
      render();
      if (restore) request().catch(() => $("header button").click());
    };
  else
    fetch(base + "/api/v1/config")
      .then((r) => r.json())
      .then((data) => {
        cfg = data;
        render();
        if (chat) request().catch(() => $("header button").click());
      });
  const timer = setInterval(() => {
    if (!host.isConnected) return clearInterval(timer);
    if (
      chat &&
      !pending &&
      !$("article").hidden &&
      chat.status !== "closed" &&
      !document.hidden
    )
      request().catch(() => {});
  }, 3500);
})();
