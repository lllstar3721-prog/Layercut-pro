const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.ADMIN_PASSWORD || "";
const DATA = path.join(process.env.DATA_DIR || __dirname, "data.json");
const PUBLIC = path.join(__dirname, "public");
const TYPES = { ".js": "text/javascript", ".html": "text/html; charset=utf-8", ".apk": "application/vnd.android.package-archive", ".png": "image/png" };

let data = { link: "https://drive.usercontent.google.com/download?id=1hDYLTw5qohNMTdRvORg0QbYOVAigqTQl&export=download&confirm=t",
  visitors: 0, downloads: 0, contacts: 0, day: "", today: 0 };
try { data = { ...data, ...JSON.parse(fs.readFileSync(DATA, "utf8")) }; } catch {}
const save = () => fs.writeFile(DATA, JSON.stringify(data), err => err && console.error(err.message));
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); // Harare time
function rollDay() { if (data.day !== today()) { data.day = today(); data.today = 0; } }

const fails = new Map();
const hash = s => crypto.createHash("sha256").update(s).digest();
function send(res, code, body) { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); }
function readBody(req) {
  return new Promise(ok => {
    let s = "";
    req.on("data", c => { s += c; if (s.length > 4000) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(s) || {}); } catch { ok({}); } });
  });
}
function allowed(req, res) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").pop().trim();
  let f = fails.get(ip);
  if (!f || Date.now() > f.until) f = { n: 0, until: Date.now() + 15 * 60e3 };
  if (f.n >= 5) { send(res, 429, { error: "Too many tries. Wait 15 minutes." }); return false; }
  if (PASSWORD && crypto.timingSafeEqual(hash(req.headers["x-admin-password"] || ""), hash(PASSWORD))) return true;
  f.n++; fails.set(ip, f);
  send(res, 401, { error: PASSWORD ? "Wrong password." : "Set ADMIN_PASSWORD on the server first." });
  return false;
}

http.createServer(async (req, res) => {
  const url = req.url.split("?")[0];
  if (url === "/api/config") return send(res, 200, { link: data.link });
  if (url === "/api/track" && req.method === "POST") {
    const { event } = await readBody(req);
    rollDay();
    if (event === "visit") data.visitors++;
    else if (event === "daily") data.today++;
    else if (event === "download") data.downloads++;
    else if (event === "contact") data.contacts++;
    save();
    return send(res, 200, {});
  }
  if (url === "/api/admin/stats") {
    if (!allowed(req, res)) return;
    rollDay();
    return send(res, 200, data);
  }
  if (url === "/api/admin/link" && req.method === "POST") {
    if (!allowed(req, res)) return;
    const { link } = await readBody(req);
    if (typeof link !== "string" || !/^https:\/\/\S+$/.test(link)) return send(res, 400, { error: "The link must start with https://" });
    data.link = link; save();
    return send(res, 200, { link });
  }
  const name = url === "/" ? "index.html" : url === "/admin" ? "admin.html" : path.basename(url);
  const file = path.join(PUBLIC, name);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "content-length": st.size });
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, () => console.log("LayerCut site on port " + PORT));
