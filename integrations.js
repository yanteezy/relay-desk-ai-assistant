import { vault, demoKey } from "./vault.js";
import pg from "pg";
import mysql from "mysql2/promise";
import { MongoClient } from "mongodb";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function connections(dir, db, config) {
  const file = process.env.RELAY_CONFIG || join(dir, "connections.json");
  let local = {};
  if (existsSync(file)) {
    try {
      local = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      if (!local || !Array.isArray(local.sources ?? [])) throw Error();
    } catch {
      throw Error("Invalid connections.json. Check JSON syntax and sources.");
    }
  }
  const env = (k) => process.env[k] || local[k];
  const providers = {
    faq: {},
    demo: {},
    openai: { url: "https://api.openai.com/v1", key: env("OPENAI_API_KEY") },
    claude: {
      url: "https://api.anthropic.com/v1",
      key: env("ANTHROPIC_API_KEY"),
    },
    gemini: {
      url: "https://generativelanguage.googleapis.com/v1beta/openai",
      key: env("GEMINI_API_KEY"),
    },
    ollama: { url: env("OLLAMA_URL") || "http://127.0.0.1:11434/v1" },
    compatible: {
      url: env("AI_BASE_URL") || "http://host.docker.internal:11434/v1",
      key: env("AI_KEY"),
    },
  };
  const store = vault(dir, db, providers, readSource);
  const sources = local.sources || [];
  let ai = config("ai", { provider: "faq", model: "", limit: 100 });
  const current = () =>
    env("AI_MODEL")
      ? { ...ai, provider: "compatible", model: env("AI_MODEL") }
      : ai;
  const day = () => new Date().toISOString().slice(0, 10);
  db.exec("CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY,n INTEGER)");
  function info() {
    return {
      ...current(),
      managed: store.managed,
      saved: store.saved(),
      endpoints: Object.fromEntries(
        ["compatible", "ollama"]
          .filter((p) => !store.managed.includes(p))
          .map((p) => [p, providers[p].url]),
      ),
      locked: !!env("AI_MODEL"),
      used: db.prepare("SELECT n FROM usage WHERE day=?").get(day())?.n || 0,
      ready: Object.keys(providers).filter(
        (k) => providers[k].key || ["faq", "compatible", "ollama"].includes(k),
      ),
      sources: [
        ...sources.map(({ name, type }) => ({ name, type })),
        ...store.list(),
      ],
    };
  }
  function validate({ provider, model, limit }) {
    if (
      !Object.hasOwn(providers, provider) ||
      typeof model !== "string" ||
      model.length > 150 ||
      !Number.isInteger(limit) ||
      limit < 0 ||
      limit > 100000 ||
      (provider !== "faq" && !model.trim())
    )
      throw Error();
    return {
      ...(env("AI_MODEL") ? ai : { provider, model: model.trim() }),
      limit,
    };
  }
  function save(data) {
    const next = validate(data);
    db.prepare("UPDATE config SET v=? WHERE k='ai'").run(JSON.stringify(next));
    ai = next;
  }
  async function call(system, messages, test) {
    const { provider, model, limit } = current();
    if (provider === "demo") {
      if (providers.demo.key !== demoKey || !demoModels.includes(model))
        throw Error();
      if (test) return "OK";
      if (
        /^(привіт|вітаю|тест|hello|test)[!. ]*$/iu.test(
          messages.at(-1)?.content.trim(),
        )
      )
        return (
          "Вітаю! Демомодель " +
          model +
          " працює локально. Спробуйте запитання з FAQ."
        );
      return null;
    }
    if (provider === "faq" || !limit) return null;
    const { url, key } = providers[provider];
    if (!key && !["compatible", "ollama"].includes(provider)) throw Error();
    const used = db
      .prepare(
        "INSERT INTO usage VALUES (?,1) ON CONFLICT(day) DO UPDATE SET n=n+1 WHERE n<? RETURNING n",
      )
      .get(day(), limit);
    if (!used) return null;
    return requestAI({ provider, model, url, key }, system, messages, test);
  }
  return {
    store,
    isDemo: () => current().provider === "demo",
    async models({ provider, key = "", url }) {
      if (!Object.hasOwn(providers, provider) || provider === "faq")
        throw Error();
      const target = providers[provider];
      const draft =
        key.trim() ||
        (["compatible", "ollama"].includes(provider) &&
          url &&
          url !== target.url);
      const options = draft
        ? store.credential({ provider, key, url: url || target.url }, true)
        : target;
      if (!options.key && !["compatible", "ollama"].includes(provider))
        throw Error();
      return listModels({
        provider,
        url: options.url || target.url,
        key: options.key,
      });
    },
    info,
    save,
    call,
    read: (index) => readSource(sources[index]),
  };
}

const demoModels = ["Mriya-Mini", "Mriya-Chat", "Mriya-Pro"];
export async function listModels({ provider, url, key }) {
  if (provider === "demo") {
    if (key !== demoKey) throw Error();
    return [...demoModels];
  }
  const gemini = provider === "gemini",
    claude = provider === "claude";
  const endpoint = new URL(
    (gemini ? url.replace(/\/openai\/?$/, "") : url.replace(/\/$/, "")) +
      "/models",
  );
  const headers = {};
  if (claude)
    Object.assign(headers, {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    });
  else if (gemini) headers["x-goog-api-key"] = key;
  else if (key) headers.Authorization = "Bearer " + key;
  const models = new Set(),
    pages = new Set(),
    signal = AbortSignal.timeout(12000);
  for (let i = 0; i < 25; i++) {
    const res = await fetch(endpoint, { headers, redirect: "error", signal });
    if (!res.ok)
      throw Object.assign(Error(), { auth: [401, 403].includes(res.status) });
    const data = await res.json();
    for (const item of (gemini ? data.models : data.data) ?? []) {
      if (
        gemini &&
        !item.supportedGenerationMethods?.includes("generateContent")
      )
        continue;
      const id = gemini ? item.name?.replace(/^models\//, "") : item.id;
      if (typeof id === "string" && id.trim() && id.length <= 150)
        models.add(id);
    }
    const cursor = gemini ? data.nextPageToken : data.has_more && data.last_id;
    if (!cursor || pages.has(cursor)) break;
    pages.add(cursor);
    endpoint.searchParams.set(
      gemini ? "pageToken" : claude ? "after_id" : "after",
      cursor,
    );
  }
  return [...models];
}
export async function requestAI(
  { provider, model, url, key },
  system,
  messages,
  test = false,
) {
  const claude = provider === "claude";
  const headers = { "Content-Type": "application/json" };
  if (claude)
    Object.assign(headers, {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    });
  else if (key) headers.Authorization = "Bearer " + key;
  const body = claude
    ? { model, system, messages, max_tokens: test ? 128 : 1024 }
    : { model, messages: [{ role: "system", content: system }, ...messages] };
  const res = await fetch(
    url.replace(/\/$/, "") + (claude ? "/messages" : "/chat/completions"),
    {
      method: "POST",
      redirect: "error",
      headers,
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw Error();
  const data = await res.json();
  const choice = data.choices?.[0];
  if (
    claude
      ? data.stop_reason !== "end_turn"
      : choice?.finish_reason && choice.finish_reason !== "stop"
  )
    throw Error();
  const text = claude
    ? data.content.find((b) => b.type === "text")?.text
    : choice?.message?.content;
  if (!text?.trim()) throw Error();
  return text.trim();
}

export async function readSource(
  { type, url, table, question = "question", answer = "answer" },
  mode,
) {
  if (
    mode !== "tables" &&
    !(mode === "columns" ? [table] : [question, answer, table]).every(
      (k) => typeof k === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(k),
    )
  )
    throw Error();
  const tick = ["mysql", "mariadb"].includes(type)
    ? String.fromCharCode(96)
    : '"';
  const id = (s) => tick + s + tick;
  let sql =
    "SELECT " +
    id(question) +
    " AS q, " +
    id(answer) +
    " AS a FROM " +
    id(table) +
    " LIMIT 101";

  const identifier = (k) => /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(k);
  if (mode === "tables")
    sql =
      type === "sqlite"
        ? "SELECT name AS item FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 500"
        : "SELECT table_name AS item FROM information_schema.tables WHERE table_schema=" +
          (type === "postgres" ? "current_schema()" : "DATABASE()") +
          " ORDER BY table_name LIMIT 500";
  if (mode === "columns")
    sql =
      type === "sqlite"
        ? "SELECT name AS item FROM pragma_table_info('" + table + "')"
        : "SELECT column_name AS item FROM information_schema.columns WHERE table_schema=" +
          (type === "postgres" ? "current_schema()" : "DATABASE()") +
          " AND table_name='" +
          table +
          "' ORDER BY ordinal_position";
  const result = (rows) =>
    mode ? rows.map((r) => r.item).filter(identifier) : rows;
  if (type === "sqlite") {
    const source = new DatabaseSync(url, { readOnly: true, timeout: 3000 });
    try {
      source.exec("PRAGMA trusted_schema=OFF");
      return result(source.prepare(sql).all());
    } finally {
      source.close();
    }
  }
  const remote = !["127.0.0.1", "localhost", "[::1]"].includes(
    new URL(url).hostname,
  );
  if (type === "postgres") {
    if (new URL(url).search) throw Error();
    const client = new pg.Client({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
      ssl: remote,
    });
    try {
      await client.connect();
      await client.query("BEGIN READ ONLY");
      return result((await client.query(sql)).rows);
    } finally {
      await client.end();
    }
  }
  if (["mysql", "mariadb"].includes(type)) {
    const u = new URL(url);
    const conn = await mysql.createConnection({
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.slice(1)),
      connectTimeout: 5000,
      ssl: remote
        ? { rejectUnauthorized: true, verifyIdentity: true }
        : undefined,
    });
    try {
      await conn.query({ sql: "START TRANSACTION READ ONLY", timeout: 5000 });
      return result((await conn.query({ sql, timeout: 5000 }))[0]);
    } finally {
      conn.destroy();
    }
  }
  if (type === "mongodb") {
    const client = new MongoClient(url, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 6000,
      ...(remote ? { tls: true } : {}),
    });
    try {
      if (mode === "tables")
        return (
          await client.db().listCollections({}, { nameOnly: true }).toArray()
        )
          .map((r) => r.name)
          .filter(identifier);
      if (mode === "columns")
        return Object.keys(
          (await client.db().collection(table).findOne({})) || {},
        ).filter(identifier);
      return (
        await client
          .db()
          .collection(table)
          .find(
            {},
            {
              projection: { [question]: 1, [answer]: 1 },
              limit: 101,
              maxTimeMS: 5000,
            },
          )
          .toArray()
      ).map((r) => ({ q: r[question], a: r[answer] }));
    } finally {
      await client.close();
    }
  }
  throw Error();
}
