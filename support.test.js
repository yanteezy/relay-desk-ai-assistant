import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:http";

async function setup(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "relaydesk-"));
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      DATA_DIR: dir,
      HOST: "127.0.0.1",
      PORT: 0,
      ADMIN_TOKEN: "test",
      AI_MODEL: "",
      ...env,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const [data] = await once(child.stdout, "data");
  return "http://127.0.0.1:" + String(data).match(/localhost:(\d+)/)[1];
}
test("FAQ, access control, handoff, operator and close", async (t) => {
  const base = await setup(t);
  const api = (p, token, body) =>
    fetch(base + "/api/" + p, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
  assert.equal((await api("admin/settings")).status, 401);
  const c = await (
    await api("v1/chat", "", { message: "Які умови доставки?" })
  ).json();
  assert.match(c.messages[1].text, /поштою/);
  const route = "v1/chat/" + c.id;
  assert.equal((await api(route, "wrong")).status, 403);
  assert.equal(
    (await (await api(route, c.token, { message: "оператор" })).json()).status,
    "waiting",
  );
  const staff = "admin/chat/" + c.id;
  await api(staff, "test", { message: "Вітаю" });
  const updated = await (
    await api(route, c.token, { message: "Дякую" })
  ).json();
  assert.equal(updated.messages.at(-2).role, "operator");
  assert.equal(updated.messages.at(-1).role, "user");
  await api(staff, "test", { close: true });
  assert.equal((await api(route, c.token, { message: "test" })).status, 409);
});
test("model receives FAQ and can escalate", async (t) => {
  let prompt;
  const mock = createServer(async (req, res) => {
    let raw = "";
    for await (const data of req) raw += data;
    prompt = JSON.parse(raw).messages[0].content;
    res.end(JSON.stringify({ choices: [{ message: { content: "HANDOFF" } }] }));
  }).listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => mock.close());
  const base = await setup(t, {
    AI_MODEL: "test",
    AI_KEY: "",
    AI_BASE_URL: "http://127.0.0.1:" + mock.address().port,
  });
  const c = await (
    await fetch(base + "/api/v1/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Допомога" }),
    })
  ).json();
  assert.match(prompt, /доставки/);
  assert.equal(c.status, "waiting");
});
test(
  "dashboard and external widget",
  { skip: !process.env.BROWSER_TEST },
  async (t) => {
    const { chromium } = await import("playwright");
    const base = await setup(t);
    const browser = await chromium.launch({
      channel: process.env.BROWSER_TEST,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    await page.goto(base + "/#test");
    await page.locator("#preview article").waitFor();
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 840 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    }
    await page.getByText("JavaScript", { exact: true }).first().click();
    await page.getByText("REST API", { exact: true }).click();
    await page.locator(".colors button").nth(1).click();
    await page.locator("#save").click();
    await page.getByText("Зміни збережено").waitFor();
    const site = await browser.newPage();
    site.setDefaultTimeout(8000);
    const external = createServer((req, res) =>
      res.end(
        '<body><script defer src="' + base + '/widget.js"></script></body>',
      ),
    ).listen(0, "127.0.0.1");
    await once(external, "listening");
    t.after(() => external.close());
    await site.goto("http://127.0.0.1:" + external.address().port);
    await site.locator(".launch").click();
    await site.getByText("Зв’язатися з оператором").click();
    await site.getByText(/Передаю розмову/).waitFor();
    await page.locator('[data-page="1"]').click();
    await page.locator("#thread input").fill("Підкажіть номер");
    await page.getByText("Надіслати").click();
    await site.getByText("Підкажіть номер").waitFor();

    await page.locator('[data-page="4"]').click();
    const origin = new URL(site.url()).origin;
    await page.locator("#parentSite").fill(origin);
    await page.locator("#permit").click();
    await page
      .locator("#allowed")
      .getByText(/Дозволено/)
      .waitFor();
    const key = await page.locator("#deskToken").inputValue();
    const code = await page.locator("#frame").textContent();
    assert.ok(key && !code.includes(key));
    const crm = await browser.newPage();
    crm.setDefaultTimeout(7000);
    await crm.goto(site.url());
    await crm.setContent(code);
    const desk = crm.frameLocator("iframe");
    await desk.locator("#token").fill(key);
    await desk.locator("#login button").click();
    await desk.locator("#rows button").first().click();
    await desk.locator("#reply").fill("Перевіряю з панелі");
    await desk.locator("#reply").press("Enter");
    await site.getByText("Перевіряю з панелі").waitFor();
    await crm.setViewportSize({ width: 390, height: 800 });
    await desk.locator("#back").click();
    await desk.locator("#rows button").first().click();
    await desk.locator("#reply").waitFor();
    assert.deepEqual(errors, []);
  },
);
