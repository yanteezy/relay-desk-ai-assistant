import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { connections, readSource, requestAI } from "./integrations.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";

test("providers, daily reservation and restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  let calls = 0,
    received;
  const mock = createServer(async (req, res) => {
    calls++;
    let raw = "";
    for await (const c of req) raw += c;
    received = { headers: req.headers, body: JSON.parse(raw), url: req.url };
    res.end(
      JSON.stringify(
        req.url === "/messages"
          ? { stop_reason: "end_turn", content: [{ type: "text", text: "OK" }] }
          : {
              choices: [{ finish_reason: "stop", message: { content: "OK" } }],
            },
      ),
    );
  }).listen(0, "127.0.0.1");
  await once(mock, "listening");
  const url = "http://127.0.0.1:" + mock.address().port;
  const db = new DatabaseSync(join(dir, "state.sqlite"));
  t.after(() => {
    db.close();
    mock.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const provider of [
    "openai",
    "claude",
    "gemini",
    "ollama",
    "compatible",
  ]) {
    assert.equal(
      await requestAI(
        { provider, url, key: "private", model: "model" },
        "system",
        [{ role: "user", content: "hi" }],
      ),
      "OK",
    );
    if (provider === "claude") {
      assert.equal(received.headers["x-api-key"], "private");
      assert.equal(received.body.system, "system");
      assert.equal(received.url, "/messages");
    } else {
      assert.equal(received.headers.authorization, "Bearer private");
      assert.equal(received.body.messages[0].role, "system");
      assert.equal(received.url, "/chat/completions");
    }
  }
  for (const k of ["RELAY_CONFIG", "AI_MODEL", "AI_BASE_URL", "AI_KEY"])
    delete process.env[k];
  writeFileSync(
    join(dir, "connections.json"),
    JSON.stringify({ AI_BASE_URL: url, AI_KEY: "secret-value" }),
  );
  db.exec(
    'CREATE TABLE config(k TEXT PRIMARY KEY,v TEXT); INSERT INTO config VALUES ("ai" COLLATE BINARY, NULL)'.replace(
      '"ai"',
      "'ai'",
    ),
  );
  const load = () =>
    connections(
      dir,
      db,
      (_, defaults) =>
        JSON.parse(db.prepare("SELECT v FROM config").get().v) || defaults,
    );
  const ai = load();
  ai.save({ provider: "compatible", model: "model", limit: 1 });
  assert.doesNotMatch(JSON.stringify(ai.info()), /secret-value/);
  assert.deepEqual(await Promise.all([ai.call("hi", []), ai.call("hi", [])]), [
    "OK",
    null,
  ]);
  assert.equal(await load().call("hi", []), null);
  assert.equal(calls, 6);
  const src = {
    type: "sqlite",
    url: join(dir, "state.sqlite"),
    table: "config",
    question: "k",
    answer: "v",
  };
  assert.equal((await readSource(src))[0].q, "ai");
  await assert.rejects(() => readSource({ ...src, table: "bad name" }));
  const reader = new DatabaseSync(src.url, { readOnly: true });
  assert.throws(
    () => reader.exec("INSERT INTO config VALUES ('test','test')"),
    /readonly/,
  );
  reader.close();
});
