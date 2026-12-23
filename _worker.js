const DEFAULT_LINK = "https://drive.usercontent.google.com/download?id=1hDYLTw5qohNMTdRvORg0QbYOVAigqTQl&export=download&confirm=t";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); // Harare time
let ready = false;

async function setup(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS stats (k TEXT PRIMARY KEY, v INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS fails (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)")
  ]);
  ready = true;
}
const add = (db, k) => db.prepare("INSERT INTO stats (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1").bind(k).run();
const link = async db => (await db.prepare("SELECT v FROM settings WHERE k = 'link'").first())?.v || DEFAULT_LINK;

async function same(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}
async function denied(request, env) {
  if (!env.ADMIN_PASSWORD) return json({ error: "Set ADMIN_PASSWORD in Cloudflare first." }, 401);
  const ip = request.headers.get("cf-connecting-ip") || "local", now = Date.now();
  const f = await env.DB.prepare("SELECT n, until FROM fails WHERE ip = ?").bind(ip).first();
  if (f && f.until > now && f.n >= 5) return json({ error: "Too many tries. Wait 15 minutes." }, 429);
  if (await same(request.headers.get("x-admin-password") || "", env.ADMIN_PASSWORD)) return null;
  await env.DB.prepare("INSERT INTO fails (ip, n, until) VALUES (?1, 1, ?2) ON CONFLICT(ip) DO UPDATE SET n = CASE WHEN until > ?3 THEN n + 1 ELSE 1 END, until = CASE WHEN until > ?3 THEN until ELSE ?2 END")
    .bind(ip, now + 15 * 60e3, now).run();
  return json({ error: "Wrong password." }, 401);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!env.DB) return json({ error: "Add the D1 database binding named DB." }, 500);
    await setup(env.DB);
    if (path === "/api/config") return json({ link: await link(env.DB) });
    if (path === "/api/track" && request.method === "POST") {
      const { event } = await request.json().catch(() => ({}));
      const key = { visit: "visitors", daily: "day:" + today(), download: "downloads", contact: "contacts" }[event];
      if (key) await add(env.DB, key);
      return json({});
    }
    if (path === "/api/admin/stats") {
      const no = await denied(request, env);
      if (no) return no;
      const { results } = await env.DB.prepare("SELECT k, v FROM stats").all();
      const s = Object.fromEntries(results.map(r => [r.k, r.v]));
      return json({ visitors: s.visitors || 0, downloads: s.downloads || 0, contacts: s.contacts || 0, today: s["day:" + today()] || 0, link: await link(env.DB) });
    }
    if (path === "/api/admin/link" && request.method === "POST") {
      const no = await denied(request, env);
      if (no) return no;
      const body = await request.json().catch(() => ({}));
      if (typeof body.link !== "string" || !/^https:\/\/\S+$/.test(body.link)) return json({ error: "The link must start with https://" }, 400);
      await env.DB.prepare("INSERT INTO settings (k, v) VALUES ('link', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(body.link).run();
      return json({ link: body.link });
    }
    return json({ error: "Not found" }, 404);
  }
};
