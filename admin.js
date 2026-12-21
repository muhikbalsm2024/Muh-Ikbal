// Penyimpan untuk halaman admin. Rahasia hanya ada di Environment Variables Vercel:
//   ADMIN_PASSWORD  kata sandi admin (minimal 10 karakter)
//   GITHUB_TOKEN    token GitHub khusus repo ini, izin "Contents: Read and write"
// GITHUB_REPO ("pemilik/repo") dan GITHUB_BRANCH hanya perlu diisi bila tidak terdeteksi otomatis.
const crypto = require("crypto");
const env = process.env;
const repo = () => env.GITHUB_REPO || `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}`;
const branch = () => env.GITHUB_BRANCH || env.VERCEL_GIT_COMMIT_REF || "main";
const DAYS = 7;

const hash = s => crypto.createHash("sha256").update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));
const sign = exp => crypto.createHmac("sha256", env.ADMIN_PASSWORD + "|" + env.GITHUB_TOKEN).update(String(exp)).digest("hex");
const loggedIn = req => {
  const m = /(?:^|;\s*)sesi=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || "");
  return !!m && +m[1] > Date.now() && same(m[2], sign(m[1]));
};
const cookie = (value, age) => `sesi=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

async function gh(path, body, method) {
  const r = await fetch(`https://api.github.com/repos/${repo()}${path}`, {
    method: method || (body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "portofolio-admin", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!r.ok) { const e = new Error("GitHub " + r.status); e.github = r.status; throw e; }
  return r.json();
}

// Membaca judul, media, dan tanggal dari halaman artikel. Hanya alamat publik.
const okUrl = u => { const x = new URL(u); if (!/^https?:$/.test(x.protocol) || x.port || x.username || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.hostname) || /\.(local|internal|localhost)$/i.test(x.hostname)) throw new Error("url"); return x.href; };
const plain = s => s.replace(/&#(x?)([0-9a-f]+);/gi, (m, x, n) => { try { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); } catch { return ""; } }).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
async function preview(url) {
  const stop = AbortSignal.timeout(7000);
  let u = okUrl(url), r;
  for (let i = 0; ; i++) {
    r = await fetch(u, { redirect: "manual", signal: stop, headers: { "User-Agent": "Mozilla/5.0 (compatible; PortofolioAdmin)", Accept: "text/html" } });
    if (r.status < 300 || r.status > 399) break;
    if (i > 3) throw new Error("redirect");
    u = okUrl(new URL(r.headers.get("location"), u).href);
  }
  if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) throw new Error("bukan halaman");
  let html = ""; const dec = new TextDecoder();
  for await (const part of r.body) { html += dec.decode(part, { stream: true }); if (html.length > 400000) break; }
  const meta = {};
  for (const m of html.match(/<meta\s[^>]*>/gi) || []) {
    const k = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(m), v = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m);
    if (k && v && !(k[1].toLowerCase() in meta)) meta[k[1].toLowerCase()] = plain(v[1] ?? v[2]);
  }
  const date = meta["article:published_time"] || meta.datepublished || meta["content_publishdate"] || (/"datePublished"\s*:\s*"([^"]+)"/.exec(html) || [])[1] || "";
  return { title: (meta["og:title"] || plain((/<title[^>]*>([^<]*)/i.exec(html) || [])[1] || "")).slice(0, 300), site: (meta["og:site_name"] || "").slice(0, 100), summary: (meta["og:description"] || meta.description || "").slice(0, 300), date: (/^\d{4}-\d\d-\d\d/.exec(date) || [""])[0] };
}

module.exports = async (req, res) => {
  const send = (code, obj) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(obj)); };
  try {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 10 || !env.GITHUB_TOKEN)
      return send(500, { error: "ADMIN_PASSWORD (minimal 10 karakter) atau GITHUB_TOKEN belum diisi di Vercel." });

    if (req.method === "GET") {
      if (!loggedIn(req)) return send(401, { error: "Silakan masuk." });
      const f = await gh(`/contents/data.json?ref=${encodeURIComponent(branch())}`);
      return send(200, { sha: f.sha, data: JSON.parse(Buffer.from(f.content, "base64").toString("utf8")) });
    }
    if (req.method !== "POST" || !/^application\/json/.test(req.headers["content-type"] || "")) return send(405, { error: "Permintaan tidak dikenal." });
    const b = req.body || {};

    if (b.action === "login") {
      if (!same(b.password || "", env.ADMIN_PASSWORD)) { await new Promise(r => setTimeout(r, 1200)); return send(401, { error: "Kata sandi salah." }); }
      const exp = Date.now() + DAYS * 864e5;
      res.setHeader("Set-Cookie", cookie(`${exp}.${sign(exp)}`, DAYS * 86400));
      return send(200, { ok: true });
    }
    if (b.action === "logout") { res.setHeader("Set-Cookie", cookie("", 0)); return send(200, { ok: true }); }
    if (b.action === "preview") {
      if (!loggedIn(req)) return send(401, { error: "Sesi berakhir. Silakan masuk lagi." });
      try { return send(200, await preview(String(b.url || ""))); } catch { return send(200, {}); }
    }
    if (b.action !== "save") return send(400, { error: "Permintaan tidak dikenal." });
    if (!loggedIn(req)) return send(401, { error: "Sesi berakhir. Silakan masuk lagi." });

    const text = JSON.stringify(b.data, null, 1), files = b.files || [];
    if (!b.data || !b.data.profile || text.length > 400000) return send(400, { error: "Isi data tidak valid." });
    if (!Array.isArray(files) || files.length > 20 || files.some(f => !/^img\/[a-z0-9-]+\.jpg$/.test(f.path) || !/^\/9j\/[A-Za-z0-9+/=]+$/.test(f.base64)))
      return send(400, { error: "Foto tidak valid." });

    const head = (await gh(`/git/ref/heads/${branch()}`)).object.sha;
    const now = await gh(`/contents/data.json?ref=${head}`);
    if (now.sha !== b.sha) return send(409, { error: "Isi web sudah diubah dari perangkat lain." });
    const tree = [];
    const add = async (path, content, encoding) => { const x = await gh("/git/blobs", { content, encoding }); tree.push({ path, mode: "100644", type: "blob", sha: x.sha }); return x.sha; };
    const sha = await add("data.json", text, "utf-8");
    for (const f of files) await add(f.path, f.base64, "base64");
    const base = await gh(`/git/commits/${head}`);
    const t = await gh("/git/trees", { base_tree: base.tree.sha, tree });
    const c = await gh("/git/commits", { message: "Perbarui isi portofolio lewat admin", tree: t.sha, parents: [head] });
    await gh(`/git/refs/heads/${branch()}`, { sha: c.sha }, "PATCH");
    return send(200, { ok: true, sha });
  } catch (e) {
    console.error(e);
    const why = { 401: "Token GitHub salah atau kedaluwarsa.", 403: "Token GitHub tidak punya izin menulis.", 404: "Repo atau data.json tidak ditemukan. Periksa izin token.", 409: "Ada perubahan bersamaan. Coba simpan lagi.", 422: "Ada perubahan bersamaan. Coba simpan lagi." }[e.github];
    return send(502, { error: why || "Gagal menghubungi GitHub. Coba lagi sebentar." });
  }
};
