import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "relaydesk-"));
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      DATA_DIR: dir,
      HOST: "127.0.0.1",
      PORT: 0,
      ADMIN_TOKEN: "test",
      AI_MODEL: "",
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
  const base =
    "http://127.0.0.1:" + String(data).match(/localhost:(\d+)/)[1] + "/api/";
  const api = (path, token, body) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: "Bearer " + token }),
      },
      body: JSON.stringify(body),
    });
  const ok = async (...args) => {
    const res = await api(...args);
    assert.equal(res.status, 200, args[0]);
    return res.json();
  };
  const { token: operator } = await ok("admin/operator", "test");
  assert.ok(typeof operator === "string" && operator.length >= 32);
  return { api, ok, operator };
}
const question = { message: "Які умови доставки?" };

test("operator key is separate from admin and customer access", async (t) => {
  const { api, ok, operator } = await setup(t);
  const chat = await ok("v1/chat", "", question);
  const route = "operator/chat/" + chat.id;

  assert.notEqual(operator, "test");
  assert.equal((await ok("admin/operator", "test")).token, operator);
  for (const [path, body] of [
    ["admin/settings"],
    ["admin/settings", {}],
    ["admin/chats"],
    ["admin/operator"],
    ["admin/operator", { rotate: true }],
    ["admin/chat/" + chat.id, { message: "Ні" }],
  ])
    assert.equal((await api(path, operator, body)).status, 401, path);
  assert.equal((await api("v1/chat/" + chat.id, operator)).status, 403);

  for (const token of ["", "wrong", chat.token]) {
    assert.equal((await api("operator/chats", token)).status, 401);
    for (const body of [{ message: "Ні" }, { take: true }, { close: true }])
      assert.equal((await api(route, token, body)).status, 401);
  }
  const after = await ok("v1/chat/" + chat.id, chat.token);
  assert.equal(after.status, "bot");
  assert.deepEqual(after.messages, chat.messages);
});

test("rotation replaces the operator key", async (t) => {
  const { api, ok, operator } = await setup(t);
  const { token } = await ok("admin/operator", "test", { rotate: true });
  assert.ok(typeof token === "string" && token.length >= 32);
  assert.notEqual(token, operator);
  assert.equal((await ok("admin/operator", "test")).token, token);
  assert.equal((await api("operator/chats", operator)).status, 401);
  assert.deepEqual(await ok("operator/chats", token), []);
});

test("operator lists, takes, answers and closes a chat", async (t) => {
  const { api, ok, operator } = await setup(t);
  const chat = await ok("v1/chat", "", question);
  const other = await ok("v1/chat", "", question);
  const customer = "v1/chat/" + chat.id;
  const route = "operator/chat/" + chat.id;

  const chats = await ok("operator/chats", operator);
  assert.deepEqual(chats.map((c) => c.id).sort(), [chat.id, other.id].sort());
  const listed = chats.find((c) => c.id === chat.id);
  assert.equal(listed.status, "bot");
  assert.deepEqual(listed.messages, chat.messages);
  for (const c of chats) assert.ok(!("token" in c));
  for (const secret of [chat.token, other.token, operator])
    assert.ok(!JSON.stringify(chats).includes(secret));

  const taken = await ok(route, operator, { take: true });
  assert.ok(!("token" in taken));
  assert.equal((await ok(customer, chat.token)).status, "human");

  // A question the FAQ bot can answer proves the bot stays silent after take.
  const asked = await ok(customer, chat.token, question);
  assert.equal(asked.messages.length, chat.messages.length + 1);
  assert.equal(asked.messages.at(-1).role, "user");

  for (const body of [{}, { message: "  " }, { message: "x".repeat(2001) }])
    assert.equal((await api(route, operator, body)).status, 400);
  await ok(route, operator, { message: "Вітаю" });
  const answered = await ok(customer, chat.token);
  assert.equal(answered.messages.length, asked.messages.length + 1);
  assert.equal(answered.messages.at(-1).role, "operator");
  assert.equal(answered.messages.at(-1).text, "Вітаю");

  await ok(route, operator, { close: true });
  const closed = await ok(customer, chat.token);
  assert.equal(closed.status, "closed");
  assert.deepEqual(closed.messages, answered.messages);
  assert.equal((await api(customer, chat.token, question)).status, 409);
  for (const body of [{ message: "Ще" }, { take: true }])
    assert.equal((await api(route, operator, body)).status, 409);

  const untouched = await ok("v1/chat/" + other.id, other.token);
  assert.equal(untouched.status, "bot");
  assert.deepEqual(untouched.messages, other.messages);
});

test("operator message takes over a waiting chat", async (t) => {
  const { ok, operator } = await setup(t);
  const chat = await ok("v1/chat", "", { message: "оператор" });
  assert.equal(chat.status, "waiting");
  await ok("operator/chat/" + chat.id, operator, { message: "Вітаю" });
  const answered = await ok("v1/chat/" + chat.id, chat.token);
  assert.equal(answered.status, "human");
  assert.equal(answered.messages.at(-1).role, "operator");
});
