import { wizard } from "./wizard.js";
const $ = (s) => document.querySelector(s);
const providers = {
  demo: [
    "Демо",
    "",
    "Локальна симуляція без оплати. Тестовий ключ — demo-relay-123",
  ],
  faq: ["Локальні FAQ", "", "Без витрат на API."],
  openai: [
    "OpenAI · GPT",
    "OPENAI_API_KEY",
    "Підписка ChatGPT має окремий білінг.",
    "https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform",
  ],
  claude: [
    "Anthropic · Claude",
    "ANTHROPIC_API_KEY",
    "Деякі плани включають кредити Claude Console.",
    "https://support.claude.com/en/articles/9876003-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan",
  ],
  gemini: [
    "Google · Gemini",
    "GEMINI_API_KEY",
    "Перевірте тариф проєкту в AI Studio.",
    "https://ai.google.dev/gemini-api/docs/billing",
  ],
  ollama: ["Ollama", "", "Локальна модель без API-ключа."],
  compatible: [
    "Сумісний API",
    "",
    "Введіть адресу довіреного сервісу разом із версією API.",
  ],
};
export function agentControls(ai, api, toast, original) {
  $("#left").insertAdjacentHTML(
    "beforeend",
    `<div class="card"><h2>Підключення AI</h2>
 <label>Сервіс<select id="provider"></select></label><div class="choices" id="aiChoices"></div><p id="billing"></p>
<div id="credentials"><label id="endpointLabel">Адреса API<input type="url" id="endpoint"></label>
<label id="keyLabel">API-ключ<div class="secret"><input id="apiKey" type="password" autocomplete="new-password" placeholder="Вставте ключ"><button id="reveal">Показати</button></div></label>
<div class="actions"><button id="storeKey" class="link">Зберегти ключ</button><button id="forget">Видалити</button></div><p id="keyState"></p></div>
 <div id="modelLabel"><label>Модель<select id="catalog"></select></label><p id="catalogStatus" role="status"></p><button class="link" id="reloadModels">↻ Оновити список</button><input id="model" aria-label="Ідентифікатор моделі" placeholder="Введіть назву моделі вручну"></div>
 <label>Запити на добу · UTC<input type="number" id="limit" min="0" max="100000"></label>
 <p>Використано сьогодні — <span id="used"></span>. Після вичерпання ліміту працюють FAQ та оператор.</p>
 <button class="link" id="testAI">Зберегти й перевірити · 1 запит</button><p id="result" role="status"></p></div>`,
  );
  const provider = $("#provider"),
    model = $("#model"),
    limit = $("#limit"),
    test = $("#testAI");
  for (const [id, [name]] of Object.entries(providers))
    provider.add(new Option(name, id));
  provider.value = ai.provider;
  model.value = ai.model;
  limit.value = ai.limit;
  provider.disabled = model.disabled = ai.locked;
  $("#used").textContent = ai.used;

  const secret = $("#apiKey"),
    endpoint = $("#endpoint"),
    store = $("#storeKey"),
    forget = $("#forget");
  const marks = ["▶", "?", "GPT", "C", "G", "O", "API"];
  Object.entries(providers).forEach(([id, [name]], index) => {
    const button = document.createElement("button");
    button.innerHTML = "<b>" + marks[index] + "</b>" + name.split(" · ")[0];
    button.dataset.service = id;
    button.disabled = ai.locked;
    button.onclick = () => {
      if (provider.value !== id) {
        provider.value = id;
        provider.onchange();
      }
    };
    $("#aiChoices").append(button);
  });
  $("#reveal").onclick = () => {
    secret.type = secret.type === "password" ? "text" : "password";
    $("#reveal").textContent = secret.type === "text" ? "Сховати" : "Показати";
  };

  const catalog = $("#catalog"),
    status = $("#catalogStatus"),
    refresh = $("#reloadModels");
  let seq = 0,
    timer;
  function selectModel() {
    const manual = catalog.value === "manual-entry";
    model.hidden = !manual;
    model.value = ai.model = manual ? "" : catalog.value;
    if (manual) {
      clearTimeout(timer);
      ++seq;
      status.textContent = "Ручне введення";
      model.focus();
    }
  }
  catalog.onchange = selectModel;
  function discover(delay = 0) {
    clearTimeout(timer);
    const ticket = ++seq,
      p = provider.value;
    if (p === "faq") return;
    const manual = () => new Option("Ввести вручну", "manual-entry");
    catalog.disabled = ai.locked;
    model.hidden = true;
    catalog.replaceChildren(
      new Option(ai.model || "Виберіть модель", ai.model),
    );
    if (p !== "demo") catalog.add(manual());
    refresh.hidden = ai.locked;
    if (ai.locked) {
      status.textContent = "Модель задана на сервері";
      return;
    }
    if (!secret.value.trim() && !ai.ready.includes(p)) {
      status.textContent = "Введіть ключ, щоб завантажити моделі.";
      return;
    }
    status.textContent = "Завантажую моделі…";
    timer = setTimeout(async () => {
      if (!catalog.isConnected) return;
      let result;
      try {
        result = await api("models", {
          provider: p,
          key: secret.value.trim(),
          url: endpoint.value,
        });
      } catch {
        result = { models: [], error: "unavailable" };
      }
      if (ticket !== seq || !catalog.isConnected) return;
      const manualActive = catalog.value === "manual-entry";
      const { models, error } = result;
      if (!error && !models.length) {
        status.textContent = "Сервіс не повернув жодної моделі.";
        return;
      }
      if (!models.length) {
        status.textContent =
          error === "key"
            ? "Перевірте ключ і права доступу."
            : p === "demo"
              ? "Введіть тестовий ключ."
              : "Список недоступний. Перевірте підключення або введіть модель вручну.";
        return;
      }
      const options = models.map((id) => new Option(id, id));
      if (!models.includes(ai.model))
        options.unshift(
          new Option(
            ai.model ? ai.model + " (поточна)" : "Виберіть модель",
            ai.model,
          ),
        );
      if (p !== "demo") options.push(manual());
      catalog.replaceChildren(...options);
      catalog.value = manualActive ? "manual-entry" : ai.model;
      status.textContent =
        p === "demo"
          ? "3 вигадані моделі · працюють локально"
          : "Знайдено моделей — " +
            models.length +
            ". Перевірте підтримку чату.";
    }, delay);
  }
  secret.oninput = () => discover(650);
  endpoint.oninput = () => {
    if (secret.value) toast("Адресу змінено. Введіть ключ повторно.");
    secret.value = "";
    discover(800);
  };
  refresh.onclick = () => discover();
  async function persist(clear = false) {
    const p = provider.value;
    if (
      !clear &&
      p === "compatible" &&
      !secret.value &&
      ai.saved.includes(p) &&
      !confirm("Зберегти адресу без попереднього ключа?")
    )
      return false;
    if (clear && !confirm("Видалити збережене підключення?")) return false;
    try {
      const result = await api("credential", {
        provider: p,
        key: secret.value,
        url: endpoint.value,
        clear,
      });
      for (const field of ["saved", "ready", "endpoints"])
        ai[field] = original[field] = result[field];
      if (provider.value === p) render();
      toast(clear ? "Підключення видалено" : "Підключення збережено");
      return true;
    } catch {
      toast("Перевірте ключ або адресу сервісу");
      return false;
    }
  }
  store.onclick = () => persist();
  forget.onclick = () => persist(true);
  const save = $("#save").onclick;
  $("#save").onclick = async () => {
    if (provider.value !== "faq" && !ai.model) {
      toast("Виберіть модель");
      return false;
    }
    if (
      !$("#credentials").hidden &&
      (secret.value ||
        (!$("#endpointLabel").hidden &&
          endpoint.value !== ai.endpoints[provider.value])) &&
      !(await persist())
    )
      return false;
    if (!ai.ready.includes(provider.value)) {
      toast("Введіть API-ключ");
      return false;
    }
    return save();
  };
  function render() {
    const p = provider.value,
      managed = ai.managed.includes(p),
      saved = ai.saved.includes(p);
    document.querySelectorAll("[data-service]").forEach((b) => {
      b.classList.toggle("selected", b.dataset.service === p);
      b.setAttribute("aria-pressed", String(b.dataset.service === p));
    });
    secret.value = "";
    secret.type = "password";
    $("#reveal").textContent = "Показати";
    $("#credentials").hidden = p === "faq" || managed;
    $("#endpointLabel").hidden = !["ollama", "compatible"].includes(p);
    endpoint.value = ai.endpoints[p] || "";
    $("#keyLabel").hidden = p === "ollama";
    forget.hidden = !saved;
    store.textContent =
      p === "ollama" || p === "compatible"
        ? "Зберегти підключення"
        : "Зберегти ключ";
    $("#keyState").textContent = saved ? "✓ Збережено на сервері" : "";
    secret.placeholder = saved
      ? "Введіть новий ключ для заміни"
      : "Вставте ключ";

    const [name, key, note, link] = providers[provider.value];
    $("#billing").innerHTML =
      note +
      (link
        ? ' <a target="_blank" rel="noopener" href="' + link + '">Умови API</a>'
        : "") +
      (managed ? " Ключ задано адміністратором сервера." : "") +
      (ai.locked ? "<br>AI_MODEL на сервері фіксує провайдера та модель." : "");
    $("#modelLabel").hidden = test.hidden = provider.value === "faq";
    test.textContent =
      p === "demo"
        ? "Зберегти й перевірити демо"
        : "Зберегти й перевірити · 1 запит";
    test.disabled = false;
    discover();
    $("#result").textContent = "";
  }
  provider.onchange = () => {
    ai.provider = provider.value;
    ai.model = model.value = "";
    render();
  };
  model.oninput = () => (ai.model = model.value.trim());
  limit.oninput = () => (ai.limit = limit.valueAsNumber);
  test.onclick = async () => {
    test.disabled = true;
    try {
      if (!(await $("#save").onclick())) return;
      $("#result").textContent = "Перевірка…";
      const { status } = await api("test", {});
      $("#result").textContent = {
        ok: "З’єднання працює",
        limit: "Ліміт вичерпано",
        error: "Перевірте ключ, назву моделі та доступ до сервісу.",
      }[status];
      $("#used").textContent = (await api("settings")).ai.used;
    } catch {
      toast("Не вдалося виконати перевірку");
    } finally {
      test.disabled = false;
    }
  };
  render();
}
export function sourceControls(draft, list, api, toast, original) {
  $("#faq").parentElement.insertAdjacentHTML(
    "beforebegin",
    `<div class="card"><h2>Імпорт із бази даних</h2><button class="primary" id="addSource">＋ Підключити базу</button><p id="guide">SQLite · PostgreSQL · MySQL · MariaDB · MongoDB</p><select aria-label="Джерело" id="source"></select><button class="link" id="read">Додати до чернетки</button><button id="removeSource">Відключити джерело</button><p id="report"></p></div>`,
  );
  const select = $("#source"),
    read = $("#read");
  const remove = $("#removeSource");
  const current = () => draft.ai.sources[select.selectedIndex];
  function refresh(sources, id) {
    draft.ai.sources = original.sources = sources;
    select.replaceChildren();
    for (const source of sources)
      select.add(new Option(source.name + " · " + source.type));
    if (id) select.selectedIndex = sources.findIndex((s) => s.id === id);
    read.hidden = select.hidden = !sources.length;
    remove.hidden = !current()?.id;
  }
  select.onchange = () => (remove.hidden = !current()?.id);
  refresh(draft.ai.sources);
  $("#addSource").onclick = () =>
    wizard(api, ({ sources, id }) => {
      refresh(sources, id);
      read.click();
    });
  remove.onclick = async () => {
    if (!confirm("Відключити джерело? Імпортовані FAQ залишаться.")) return;
    try {
      refresh(
        (await api("source", { action: "delete", id: current().id })).sources,
      );
      toast("Джерело відключено");
    } catch {
      toast("Помилка відключення");
    }
  };
  read.onclick = async () => {
    read.disabled = true;
    try {
      const { faq, invalid, more } = await api("import", {
        index: select.selectedIndex,
        id: current()?.id,
      });
      const seen = new Set(draft.faq.map((f) => f.q.trim().toLowerCase()));
      let duplicates = 0,
        added = 0,
        overflow = 0;
      for (const row of faq) {
        const q = row.q.trim().toLowerCase();
        if (seen.has(q)) {
          duplicates++;
          continue;
        }
        seen.add(q);
        if (draft.faq.length >= 100) {
          overflow++;
          continue;
        }
        draft.faq.push(row);
        added++;
      }
      list();
      $("#report").textContent =
        "Додано в чернетку — " +
        added +
        ". Дублікати — " +
        duplicates +
        ". Некоректні поля — " +
        invalid +
        ". Понад ліміт — " +
        overflow +
        ". " +
        (more ? "Перевірено лише перші 100 рядків. " : "") +
        "Перед збереженням видаліть персональні дані. Відповіді будуть доступні клієнтам і AI-провайдеру.";
    } catch {
      toast("Перевірте підключення, права та назви полів");
    } finally {
      read.disabled = false;
    }
  };
}
