import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { listModels } from "./integrations.js";

const key = "demo-relay-123";
const ids = ["model-a", "model-b", "model-c"];

async function mock(t, handler) {
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    requests.push({
      method: req.method,
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
    });
    const { status = 200, body } = handler(url);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { base: "http://127.0.0.1:" + server.address().port, requests };
}

for (const provider of ["openai", "compatible", "ollama"])
  test(provider + ": lists models with optional Bearer key", async (t) => {
    const { base, requests } = await mock(t, () => ({
      body: { object: "list", data: ids.map((id) => ({ id })) },
    }));
    const url = base + "/v1";
    assert.deepEqual(await listModels({ provider, url, key }), ids);
    assert.deepEqual(await listModels({ provider, url }), ids);
    assert.equal(requests.length, 2);
    for (const r of requests) {
      assert.equal(r.method, "GET");
      assert.equal(r.path, "/v1/models");
    }
    assert.equal(requests[0].headers.authorization, "Bearer " + key);
    assert.equal(requests[1].headers.authorization, undefined);
  });

test("claude: headers and after_id pagination", async (t) => {
  const { base, requests } = await mock(t, (url) => ({
    body:
      url.searchParams.get("after_id") === ids[1]
        ? { data: [{ id: ids[2] }], has_more: false, last_id: ids[2] }
        : {
            data: ids.slice(0, 2).map((id) => ({ id })),
            has_more: requests.length < 5, // stops a client that never paginates
            last_id: ids[1],
          },
  }));
  assert.deepEqual(
    await listModels({ provider: "claude", url: base + "/v1", key }),
    ids,
  );
  assert.equal(requests.length, 2);
  assert.equal(requests[0].query.has("after_id"), false);
  for (const r of requests) {
    assert.equal(r.method, "GET");
    assert.equal(r.path, "/v1/models");
    assert.equal(r.headers["x-api-key"], key);
    assert.equal(r.headers["anthropic-version"], "2023-06-01");
    assert.equal(r.headers.authorization, undefined);
  }
});

test("gemini: native endpoint, pageToken, filter and prefix", async (t) => {
  const token = "next+/=&page"; // must survive URL encoding
  const model = (id, ...supportedGenerationMethods) => ({
    name: "models/" + id,
    supportedGenerationMethods,
  });
  const { base, requests } = await mock(t, (url) => ({
    body:
      url.searchParams.get("pageToken") === token
        ? { models: [model(ids[2], "generateContent")] }
        : {
            models: [
              model(ids[0], "generateContent", "countTokens"),
              model("embedding", "embedContent"),
              { name: "models/no-methods" },
              model(ids[1], "generateContent"),
            ],
            ...(requests.length < 5 && { nextPageToken: token }),
          },
  }));
  assert.deepEqual(
    await listModels({
      provider: "gemini",
      url: base + "/v1beta/openai",
      key,
    }),
    ids,
  );
  assert.equal(requests.length, 2);
  assert.equal(requests[0].query.has("pageToken"), false);
  for (const r of requests) {
    assert.equal(r.method, "GET");
    assert.equal(r.path, "/v1beta/models");
    assert.equal(r.headers["x-goog-api-key"], key);
    assert.equal(r.query.has("key"), false);
  }
});

for (const provider of ["openai", "compatible", "ollama", "claude", "gemini"])
  test(provider + ": rejects unsuccessful HTTP", async (t) => {
    // The body is a valid list, so only the status can cause the rejection.
    const { base, requests } = await mock(t, () => ({
      status: 401,
      body: { data: [], models: [], has_more: false },
    }));
    const url = base + (provider === "gemini" ? "/v1beta/openai" : "/v1");
    await assert.rejects(listModels({ provider, url, key }));
    assert.ok(requests.length > 0);
  });

test("demo: three local models, only with the demo key", async () => {
  const models = await listModels({ provider: "demo", key });
  assert.equal(models.length, 3);
  assert.equal(new Set(models).size, 3);
  assert.ok(models.every((id) => typeof id === "string" && id));
  await assert.rejects(listModels({ provider: "demo", key: "wrong" }));
  await assert.rejects(listModels({ provider: "demo" }));
});
