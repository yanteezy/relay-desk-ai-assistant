const $ = (s) => document.querySelector(s);
const types = {
  sqlite: ["SQLite", 0, "SQ"],
  postgres: ["PostgreSQL", 5432, "PG"],
  mysql: ["MySQL", 3306, "MY"],
  mariadb: ["MariaDB", 3306, "MA"],
  mongodb: ["MongoDB", 27017, "MO"],
};
export function wizard(api, done) {
  const dialog = document.createElement("dialog");
  dialog.className = "wizard";
  dialog.innerHTML = `<button id="cancelSource" aria-label="Закрити">×</button><h2>Нове джерело даних</h2>
<div class="steps"><span>1 · Підключення</span><span>2 · Поля</span><span>3 · Перегляд</span></div>
<form id="connect"><div id="access">
<div class="choices">${Object.entries(types)
    .map(
      ([k, [label, , mark]]) =>
        `<button type="button" data-type="${k}"><b>${mark}</b>${label}</button>`,
    )
    .join("")}</div>
<label>Назва джерела<input required maxlength="80" id="dbName" placeholder="Наприклад, Довідка магазину"></label>
<div id="disk"><label>Файл SQLite<input type="file" id="dbFile" accept=".db,.sqlite,.sqlite3,.db3"></label><p>До 10 МБ. На сервері збережеться копія файлу. Вибирайте лише базу з публічними матеріалами.</p></div>
<div id="network" class="pairs">
<label>Сервер<input id="host" placeholder="db.example.com" required></label><label>Порт<input id="port" type="number" min="1" max="65535" required></label>
<label>База даних<input id="database" required></label><label>Користувач<input id="user" autocomplete="off" required></label>
<label>Пароль<input id="password" type="password" autocomplete="new-password"></label></div>
<p id="dbNote">Використовуйте обліковий запис із правом читання. Для віддалених серверів потрібен TLS.</p></div>
<div id="mapping"><label>Таблиця або колекція<select id="dbTable"></select></label><div class="pairs"><label>Запитання<select id="question"></select></label><label>Відповідь<select id="answer"></select></label></div></div>
<div id="sample"><h3>Приклад даних</h3><p>До п’яти рядків. Перевірте, чи немає персональних даних. Після підключення записи потраплять у чернетку FAQ.</p><table><thead><tr><th>Запитання</th><th>Відповідь</th></tr></thead><tbody></tbody></table></div>
<p role="alert" id="dbError"></p><div class="actions"><button type="button" id="back">Назад</button><button class="primary" id="next">Далі</button></div></form>`;
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  $("#cancelSource").onclick = () => dialog.close();
  const form = $("#connect"),
    next = $("#next"),
    back = $("#back"),
    table = $("#dbTable"),
    q = $("#question"),
    a = $("#answer"),
    error = $("#dbError"),
    file = $("#dbFile");
  let step = 0,
    type,
    data;
  function screen(n) {
    step = n;
    dialog
      .querySelectorAll(".steps span")
      .forEach((el, i) => el.classList.toggle("active", i === n));
    ["#access", "#mapping", "#sample"].forEach(
      (s, i) => ($(s).hidden = i !== n),
    );
    back.hidden = !n;
    next.textContent = [
      "Перевірити підключення",
      "Показати записи",
      "Підключити й додати",
    ][n];
    error.textContent = "";
  }
  function choose(t) {
    type = t;
    dialog
      .querySelectorAll("[data-type]")
      .forEach((b) => b.classList.toggle("selected", b.dataset.type === t));
    $("#network").hidden = $("#dbNote").hidden = t === "sqlite";
    $("#disk").hidden = t !== "sqlite";
    file.disabled = t !== "sqlite";
    file.required = !file.disabled;
    for (const el of dialog.querySelectorAll("#network input"))
      el.disabled = t === "sqlite";
    $("#port").value = types[t][1];
    error.textContent = "";
  }
  dialog
    .querySelectorAll("[data-type]")
    .forEach((b) => (b.onclick = () => choose(b.dataset.type)));
  function fill(el, items) {
    el.replaceChildren(...items.map((s) => new Option(s, s)));
  }
  const request = (action) => api("source", { ...data, action });
  async function columns() {
    data.table = table.value;
    const { items } = await request("columns");
    fill(q, items);
    fill(a, items);
    if (items.length < 2) throw Error();
    q.value = items.find((k) => /^(q|question|title)$/i.test(k)) || items[0];
    a.value =
      items.find((k) => /^(a|answer|body)$/i.test(k)) ||
      items.find((k) => k !== q.value);
  }
  async function busy(fn) {
    next.disabled = back.disabled = table.disabled = true;
    error.textContent = "Завантаження…";
    try {
      await fn();
    } catch {
      error.textContent = step
        ? "Перевірте таблицю та виберіть два різні поля."
        : "Перевірте доступ, формат бази та наявність таблиць.";
    } finally {
      next.disabled = back.disabled = table.disabled = false;
    }
  }
  table.onchange = () =>
    busy(async () => {
      fill(q, []);
      fill(a, []);
      await columns();
      error.textContent = "";
    });
  back.onclick = () => screen(step - 1);
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(async () => {
      if (!step) {
        data = { name: $("#dbName").value.trim(), type };
        if (type === "sqlite") {
          if (file.files[0].size > 10 * 1024 * 1024) {
            error.textContent = "Оберіть файл до 10 МБ";
            return;
          }
          data.file = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file.files[0]);
          });
        } else
          for (const field of ["host", "port", "database", "user", "password"])
            data[field] =
              field === "port" ? +$("#port").value : $("#" + field).value;
        const { items } = await request("tables");
        if (!items.length) throw Error();
        fill(table, items);
        screen(1);
        await columns();
        error.textContent = "";
      } else if (step === 1) {
        data.question = q.value;
        data.answer = a.value;
        const { rows } = await request("preview");
        if (!rows.length) {
          error.textContent = "У цій таблиці немає записів";
          return;
        }
        const body = dialog.querySelector("tbody");
        body.replaceChildren();
        for (const row of rows) {
          const tr = body.insertRow();
          for (const text of row) tr.insertCell().textContent = text;
        }
        screen(2);
      } else {
        const result = await request("save");
        dialog.close();
        done(result);
      }
    });
  };
  choose("sqlite");
  screen(0);
  dialog.showModal();
}
