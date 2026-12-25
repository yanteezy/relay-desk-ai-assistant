import { DatabaseSync } from "node:sqlite";
import { writeFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const dir = mkdtempSync(join(tmpdir(), "RelayDesk test "));
const home = join(dir, "RelayDesk");
mkdirSync(home);
const dbPath = join(dir, "demo.sqlite");
const db = new DatabaseSync(dbPath);
db.exec(
  "CREATE TABLE faq(question TEXT,answer TEXT); INSERT INTO faq VALUES ('Windows FAQ','Answer')",
);
db.close();
writeFileSync(
  join(home, "connections.json"),
  JSON.stringify({
    OPENAI_API_KEY: "dummy-secret",
    sources: [{ type: "sqlite", name: "Demo", url: dbPath, table: "faq" }],
  }),
);
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (let i = 0; i < 2; i++) {
    const child = spawn(resolve("RelayDesk-5.exe"), ["--no-browser"], {
      cwd: dir,
      windowsHide: true,
      env: {
        ...process.env,
        LOCALAPPDATA: dir,
        DATA_DIR: "",
        PORT: "0",
        ADMIN_TOKEN: "",
        AI_MODEL: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    try {
      const [line] = await Promise.race([
        once(child.stdout, "data"),
        once(child, "exit").then(() => {
          throw Error("App stopped");
        }),
      ]);
      const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+\/#\w+/)[0];
      const page = await browser.newPage();
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      await page.goto(url);
      const publicData = await (
        await page.request.get(new URL("/api/v1/config", url).href)
      ).text();
      assert.doesNotMatch(publicData, /dummy-secret|sources|demo.sqlite/);
      const privateData = await (
        await page.request.get(new URL("/api/admin/settings", url).href, {
          headers: { Authorization: "Bearer " + new URL(url).hash.slice(1) },
        })
      ).text();
      assert.doesNotMatch(privateData, /dummy-secret|demo.sqlite/);
      await page.locator("#preview article").waitFor();
      await page.locator('[data-page="2"]').click();
      if (!i) {
        await page.locator("#addSource").click();
        await page.locator("#dbName").fill("Demo copy");
        await page.locator("#dbFile").setInputFiles(dbPath);
        await page.locator("#next").click();
        await page.locator("#dbTable").waitFor();
        await page.locator("#next").click();
        await page.locator("tbody td").first().waitFor();
        await page.locator("#next").click();
      } else {
        await page.locator("#source").selectOption({ index: 1 });
        await page.locator("#read").click();
      }

      await page.locator("#faq input").nth(3).waitFor();
      assert.equal(
        await page.locator("#faq input").nth(3).inputValue(),
        "Windows FAQ",
      );
      await page.locator('[data-page="3"]').click();
      assert.equal(await page.locator("#provider option").count(), 7);
      if (!i) {
        await page.locator("[data-service=demo]").click();
        await page.locator("#apiKey").fill("demo-relay-123");
        await page
          .locator('#catalog option[value="Mriya-Chat"]')
          .waitFor({ state: "attached" });
        await page.locator("#catalog").selectOption("Mriya-Chat");
        await page.locator("#testAI").click();
        await page.getByText("З’єднання працює").waitFor();
        await page.locator("#preview input").fill("Тест");
        await page.locator("#preview input").press("Enter");
        await page.getByText(/Демомодель Mriya-Chat/).waitFor();
        await page
          .locator("#keyState")
          .getByText(/Збережено/)
          .waitFor();

        await page.locator("input").first().fill("Windows test");
        await page.locator("#save").click();
        await page.getByText("Зміни збережено").waitFor();
      } else
        assert.equal(
          await page.locator("input").first().inputValue(),
          "Windows test",
        );
      if (i) {
        await page.locator("[data-service=demo]").click();
        await page.locator("#forget").waitFor();
        assert.equal(await page.locator("#catalog").inputValue(), "Mriya-Chat");
        assert.equal(await page.locator("#apiKey").inputValue(), "");
        assert.doesNotMatch(privateData, /demo-relay-123/);
      }
      await page.locator('[data-page="4"]').click();
      const opened = page.waitForEvent("popup");
      await page.locator(".launchDesk").click();
      const desk = await opened;
      await desk.locator("#desk").waitFor({ timeout: 5000 });
      await desk.close();
      assert.deepEqual(errors, []);
      await page.close();
      console.log("Windows launch " + (i + 1) + " passed");
    } finally {
      if (child.exitCode === null) {
        child.kill();
        await once(child, "exit");
      }
    }
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
