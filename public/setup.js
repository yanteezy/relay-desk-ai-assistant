export async function setupDesk(api, toast) {
  const area = document.querySelector("section");
  const url = location.origin + "/operator";
  area.innerHTML = `<div class="grid"><div class="card"><h2>Доступ для команди</h2><p>Надішліть оператору адресу панелі та окремо передайте ключ. Він відкриває всі діалоги без доступу до налаштувань.</p>
 <label>Посилання на панель<input readonly id="deskUrl"></label><button class="link" id="copyDesk">Копіювати посилання</button>
 <label>Спільний ключ оператора<input readonly type="password" id="deskToken"></label><div class="actions"><button class="link" id="copyToken">Копіювати ключ</button><button id="rotate">Замінити ключ</button></div>
 <p>Після заміни всі оператори мають увійти повторно.</p></div>
 <div class="card" style="margin:0"><h2>Панель у вашому застосунку</h2>
 <p>Дозвольте вбудовування у внутрішній CRM або на сайті для команди. Для окремої вкладки цей крок можна пропустити.</p>
 <label>Адреса сайту команди<input type="url" id="parentSite" placeholder="https://crm.example.com"></label>
 <button class="link" id="permit">Зберегти адресу</button><p id="allowed"></p>
 <div class="snippet"><div>HTML · iframe<button id="copyCode">Копіювати</button></div><pre id="frame"></pre></div><p>Вставте код у внутрішню сторінку. Кожен оператор входить зі своїм примірником спільного ключа.</p></div></div>`;
  const $ = (s) => area.querySelector(s);
  $("#deskUrl").value = url;
  $("#frame").textContent =
    '<iframe src="' +
    url +
    '" title="Панель оператора" style="width:100%;height:85vh;border:0"></iframe>';
  if (["127.0.0.1", "localhost"].includes(location.hostname))
    $("#deskUrl").parentElement.insertAdjacentHTML(
      "afterend",
      "<p>Локальна адреса працює на цьому комп’ютері. Для команди відкрийте RelayDesk через спільний HTTPS-домен.</p>",
    );
  async function apply(body) {
    try {
      const { token, origin } = await api("operator", body);
      if (!area.isConnected) return;
      $("#deskToken").value = token;
      $("#parentSite").value = origin;
      $("#allowed").textContent = origin
        ? "Дозволено для " + origin
        : "Лише на сайті RelayDesk. Очистьте поле, щоб скасувати зовнішній доступ.";
      if (body) toast("Збережено");
    } catch {
      toast("Перевірте адресу й доступ до сервера");
    }
  }
  $("#rotate").onclick = () => {
    if (confirm("Відключити всіх операторів і створити новий ключ?"))
      apply({ rotate: true });
  };
  $("#permit").onclick = () => apply({ origin: $("#parentSite").value.trim() });
  for (const [button, id] of [
    ["copyDesk", "deskUrl"],
    ["copyToken", "deskToken"],
    ["copyCode", "frame"],
  ]) {
    $("#" + button).onclick = async () => {
      const el = $("#" + id);
      try {
        await navigator.clipboard.writeText(el.value || el.textContent);
        toast("Скопійовано");
      } catch {
        if (el.select) {
          el.type = "text";
          el.select();
          setTimeout(() => {
            if (id === "deskToken") el.type = "password";
          }, 10000);
        } else {
          const range = document.createRange();
          range.selectNodeContents(el);
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        }
        toast("Натисніть Ctrl+C");
      }
    };
  }
  await apply();
}
