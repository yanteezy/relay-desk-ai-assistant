export const demoKey = "demo-relay-123";
import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  randomUUID,
} from "node:crypto";
import { join } from "node:path";
import { writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";

export function vault(dir, db, providers, read) {
  const path = join(dir, "connections.key");
  db.exec("CREATE TABLE IF NOT EXISTS vault(id TEXT PRIMARY KEY, value BLOB)");
  const ids = () =>
    db
      .prepare("SELECT id FROM vault ORDER BY rowid")
      .all()
      .map((r) => r.id);
  if (!existsSync(path) && !ids().length)
    writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 });
  const key = readFileSync(path);
  function put(id, data) {
    const nonce = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(id));
    const bytes = Buffer.concat([
      cipher.update(JSON.stringify(data)),
      cipher.final(),
    ]);
    db.prepare("INSERT OR REPLACE INTO vault VALUES (?,?)").run(
      id,
      Buffer.concat([nonce, cipher.getAuthTag(), bytes]),
    );
  }
  function get(id) {
    const bytes = db
      .prepare("SELECT value FROM vault WHERE id=?")
      .get(id)?.value;
    if (!bytes) return;
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.slice(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(bytes.slice(12, 28));
    return JSON.parse(
      Buffer.concat([
        cipher.update(bytes.slice(28)),
        cipher.final(),
      ]).toString(),
    );
  }
  const remove = (id) => db.prepare("DELETE FROM vault WHERE id=?").run(id);
  const fixed = structuredClone(providers);
  const managed = Object.keys(fixed).filter((k) => fixed[k].key);
  const saved = () =>
    ids()
      .filter((id) => id.startsWith("ai:"))
      .map((id) => id.slice(3));
  for (const p of saved())
    if (!managed.includes(p)) Object.assign(providers[p], get("ai:" + p));
  function credential({ provider, key, url, clear }, preview = false) {
    if (
      !Object.hasOwn(fixed, provider) ||
      provider === "faq" ||
      managed.includes(provider)
    )
      throw Error();
    const id = "ai:" + provider;
    if (clear && !preview) {
      remove(id);
      providers[provider] = { ...fixed[provider] };
      return;
    }
    if (typeof key !== "string" || key.length > 4096 || /[\r\n]/.test(key))
      throw Error();
    const entry = { key: key.trim() };
    if (["compatible", "ollama"].includes(provider)) {
      const u = new URL(url);
      if (
        u.username ||
        u.password ||
        u.search ||
        u.hash ||
        !(
          u.protocol === "https:" ||
          (u.protocol === "http:" &&
            [
              "127.0.0.1",
              "localhost",
              "[::1]",
              "host.docker.internal",
            ].includes(u.hostname))
        )
      )
        throw Error();
      entry.url = u.href;
    } else if (!entry.key) throw Error();
    if (provider === "demo" && entry.key !== demoKey) throw Error();
    if (preview) return entry;
    put(id, entry);
    Object.assign(providers[provider], entry);
  }
  const summaries = new Map();
  const list = () =>
    db
      .prepare("SELECT id FROM vault WHERE id LIKE 'db:%' ORDER BY rowid")
      .all()
      .map(({ id }) => {
        if (!summaries.has(id)) {
          const { name, type } = get(id);
          summaries.set(id, { name, type });
        }
        const { name, type } = summaries.get(id);
        return { id, name, type };
      });
  async function run(data, mode) {
    if (data.type !== "sqlite") return read(data, mode);
    const path = join(dir, randomUUID() + ".sqlite");
    writeFileSync(path, Buffer.from(data.file, "base64"), {
      flag: "wx",
      mode: 0o600,
    });
    try {
      return await read({ ...data, url: path }, mode);
    } finally {
      unlinkSync(path);
    }
  }
  async function wizard({
    action,
    id,
    type,
    name,
    host,
    port,
    user,
    password,
    database,
    file,
    table,
    question,
    answer,
  }) {
    if (action === "delete") {
      if (typeof id !== "string" || !id.startsWith("db:")) throw Error();
      remove(id);
      summaries.delete(id);
      return {};
    }
    if (!["tables", "columns", "preview", "save"].includes(action))
      throw Error();
    const data = { type, table, question, answer, name };
    if (type === "sqlite") {
      if (
        typeof file !== "string" ||
        !file.startsWith("U1FMaXRlIGZvcm1hdCAzA") ||
        file.length > 14000000
      )
        throw Error();
      data.file = file;
    } else {
      if (
        !["postgres", "mysql", "mariadb", "mongodb"].includes(type) ||
        typeof host !== "string" ||
        !/^[a-zA-Z0-9.-]{1,253}$/.test(host) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        typeof database !== "string" ||
        !/^[\w-]{1,100}$/.test(database) ||
        typeof user !== "string" ||
        !user ||
        typeof password !== "string"
      )
        throw Error();
      data.url =
        (type === "mariadb" ? "mysql" : type) +
        "://" +
        encodeURIComponent(user) +
        ":" +
        encodeURIComponent(password) +
        "@" +
        host +
        ":" +
        port +
        "/" +
        database;
    }
    if (action === "tables" || action === "columns")
      return { items: await run(data, action) };
    if (!question || !answer || question === answer) throw Error();
    const rows = await run(data);
    if (action === "preview")
      return {
        rows: rows
          .slice(0, 5)
          .map(({ q, a }) =>
            [q, a].map((v) => (typeof v === "string" ? v.slice(0, 300) : "—")),
          ),
        more: rows.length > 5,
      };
    if (typeof name !== "string" || !name.trim() || name.length > 80)
      throw Error();
    const newId = "db:" + randomUUID();
    put(newId, data);
    return { id: newId };
  }
  return {
    credential,
    managed,
    saved,
    list,
    wizard,
    load: (id) => {
      if (typeof id !== "string" || !id.startsWith("db:")) throw Error();
      return run(get(id));
    },
  };
}
