// Cloudflare Worker for academicstrata.com
// Runs in front of the static files. It redirects the default workers.dev
// address, blocks files that should never be public, allows only safe request
// methods, and makes sure the security headers are always present.

const CANONICAL_HOST = "academicstrata.com";

// Paths that must never be served, even if they end up in the upload folder.
const BLOCKED = [
  /^\/\./,                                   // dotfiles such as /.env or /.git
  /^\/(readme|security)\.md$/i,
  /^\/(setup|update-[0-9a-z-]+)\.sql$/i,     // database scripts
  /^\/(wrangler\.jsonc?|worker\.js|package(-lock)?\.json)$/i,
  /^\/check\.(html|js)$/i,                   // connection check page
  /^\/version\.txt$/i,
  /^\/(node_modules|\.github)(\/|$)/i,
];

// Used only when a response does not already carry the header (the _headers
// file stays the main place to edit these).
const FALLBACK_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-Permitted-Cross-Domain-Policies": "none",
};

function withSecurityHeaders(response) {
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(FALLBACK_HEADERS)) {
    if (!out.headers.has(name)) out.headers.set(name, value);
  }
  return out;
}

function plain(status, text, extra) {
  return withSecurityHeaders(
    new Response(text, {
      status,
      headers: Object.assign({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }, extra || {}),
    })
  );
}


// ---------------------------------------------------------------------------
// Admin API: invite people, resend emails, send password resets.
// These actions need Supabase's secret key, which must never reach the browser,
// so they run here. Every call is checked three ways before anything happens:
//   1. the caller is signed in (their token is verified with Supabase),
//   2. their confirmed email is on the ADMIN_EMAILS list,
//   3. their profile row says role = 'admin'.
// Secret needed (Cloudflare > Worker > Settings > Variables and Secrets):
//   SUPABASE_SERVICE_ROLE_KEY  (type: Secret)
// ---------------------------------------------------------------------------
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function json(status, body) {
  return withSecurityHeaders(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    })
  );
}

function cleanText(v, max) {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, max) : "";
}

async function sb(env, path, opts) {
  const o = opts || {};
  const key = o.service ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_ANON_KEY;
  const headers = { apikey: key, Authorization: "Bearer " + (o.token || key) };
  if (o.body) headers["Content-Type"] = "application/json";
  return fetch(env.SUPABASE_URL + path, {
    method: o.method || "GET",
    headers,
    body: o.body ? JSON.stringify(o.body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
}

async function requireAdmin(request, env) {
  if (!/^https:\/\//.test(env.SUPABASE_URL || "") || !env.SUPABASE_ANON_KEY) {
    return { error: json(503, { error: "The admin tools are not set up yet." }) };
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    return { error: json(503, { error: "The admin tools need the SUPABASE_SERVICE_ROLE_KEY secret to be added in Cloudflare." }) };
  }
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { error: json(403, { error: "Not allowed." }) };
  }
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get("Authorization") || "");
  if (!m) return { error: json(401, { error: "Please sign in again." }) };
  const token = m[1];

  let user;
  try {
    const r = await sb(env, "/auth/v1/user", { token });
    if (!r.ok) return { error: json(401, { error: "Please sign in again." }) };
    user = await r.json();
  } catch (e) {
    return { error: json(502, { error: "Could not reach the database. Try again." }) };
  }
  const email = String((user && user.email) || "").toLowerCase();
  const allowed = String(env.ADMIN_EMAILS || "azabokennedy09@gmail.com")
    .toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  const confirmed = !!(user && (user.email_confirmed_at || user.confirmed_at));
  if (!user || !user.id || !email || !confirmed || !allowed.includes(email)) {
    return { error: json(403, { error: "Only the site admin can do this." }) };
  }
  try {
    const r = await sb(env, "/rest/v1/profiles?select=role&limit=1&id=eq." + encodeURIComponent(user.id), { token });
    const rows = r.ok ? await r.json() : [];
    if (!rows[0] || rows[0].role !== "admin") {
      return { error: json(403, { error: "Only the site admin can do this." }) };
    }
  } catch (e) {
    return { error: json(502, { error: "Could not reach the database. Try again." }) };
  }
  return { admin: email };
}

async function readJson(request) {
  if (!/^application\/json/i.test(request.headers.get("Content-Type") || "")) return null;
  const text = await request.text();
  if (text.length > 2048) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch (e) {
    return null;
  }
}

// Turns Supabase's answer into a short, safe message.
async function mailResult(r, okText) {
  if (r.ok) return json(200, { ok: true, message: okText });
  let msg = "";
  let code = "";
  try {
    const j = await r.json();
    msg = cleanText(j.msg || j.message || j.error_description || "", 160);
    code = String(j.error_code || j.code || "");
  } catch (e) {}
  if (r.status === 429 || /rate_limit/.test(code)) {
    return json(429, { error: "Too many emails were sent recently. Wait a while and try again." });
  }
  if (r.status === 422 && /exists|registered/i.test(code + " " + msg)) {
    return json(409, { error: "That email already has an account. Use Send password reset instead." });
  }
  return json(502, { error: "The email could not be sent." + (msg ? " (" + msg + ")" : "") });
}

async function handleAdmin(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const site = (env.SITE_URL || "https://academicstrata.com").replace(/\/+$/, "");
  const redirect = "?redirect_to=" + encodeURIComponent(site);

  const routes = { "/api/admin/users": "GET", "/api/admin/invite": "POST", "/api/admin/resend": "POST", "/api/admin/reset": "POST" };
  if (!routes[path]) return json(404, { error: "Not found." });
  if (request.method !== routes[path]) return json(405, { error: "Method not allowed." });

  const gate = await requireAdmin(request, env);
  if (gate.error) return gate.error;

  try {
    if (path === "/api/admin/users") {
      const [ur, pr] = await Promise.all([
        sb(env, "/auth/v1/admin/users?page=1&per_page=200", { service: true }),
        sb(env, "/rest/v1/profiles?select=id,role,premium&limit=1000", { service: true }),
      ]);
      if (!ur.ok) return json(502, { error: "Could not load the member list." });
      const list = ((await ur.json()).users || []);
      const profiles = {};
      if (pr.ok) for (const p of await pr.json()) profiles[p.id] = p;
      const users = list.map((u) => {
        const confirmed = !!(u.email_confirmed_at || u.confirmed_at);
        const p = profiles[u.id] || {};
        return {
          id: u.id,
          email: cleanText(u.email, 254),
          name: cleanText(u.user_metadata && u.user_metadata.full_name, 120),
          confirmed,
          pending: !confirmed && !!u.invited_at,
          created_at: u.created_at || null,
          last_sign_in_at: u.last_sign_in_at || null,
          role: p.role === "admin" ? "admin" : "member",
          premium: !!p.premium,
        };
      });
      return json(200, { users, more: list.length >= 200 });
    }

    const body = await readJson(request);
    if (!body) return json(400, { error: "Invalid request." });
    const email = cleanText(body.email, 254).toLowerCase();
    if (email.length < 3 || !EMAIL_RE.test(email)) return json(400, { error: "Enter a valid email address." });

    let result;
    let action = path.split("/").pop();
    if (path === "/api/admin/invite" || (path === "/api/admin/resend" && body.kind === "invite")) {
      const name = cleanText(body.name, 120);
      const r = await sb(env, "/auth/v1/invite" + redirect, {
        service: true, method: "POST",
        body: name ? { email, data: { full_name: name } } : { email },
      });
      result = await mailResult(r, "Invitation sent to " + email + ". They will get an email with a link to confirm and choose a password.");
    } else if (path === "/api/admin/resend") {
      if (body.kind !== "signup") return json(400, { error: "Invalid request." });
      const r = await sb(env, "/auth/v1/resend" + redirect, { method: "POST", body: { type: "signup", email } });
      result = await mailResult(r, "Confirmation email sent to " + email + ".");
    } else {
      const r = await sb(env, "/auth/v1/recover" + redirect, { method: "POST", body: { email } });
      result = await mailResult(r, "Password reset email sent to " + email + ".");
    }
    console.log(JSON.stringify({ t: new Date().toISOString(), admin: gate.admin, action, target: email, status: result.status }));
    return result;
  } catch (e) {
    return json(502, { error: "Something went wrong. Try again." });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Redirect the default Cloudflare address and www to the real domain.
    if (url.hostname.endsWith(".workers.dev") || url.hostname === "www." + CANONICAL_HOST) {
      url.hostname = CANONICAL_HOST;
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }

    // 2a. Admin API (everything else under /api/ does not exist).
    if (url.pathname.startsWith("/api/")) {
      return url.pathname.startsWith("/api/admin/") ? handleAdmin(request, env) : json(404, { error: "Not found." });
    }

    // 2. A static website only needs GET and HEAD.
    if (request.method !== "GET" && request.method !== "HEAD") {
      return plain(405, "Method not allowed", { Allow: "GET, HEAD" });
    }

    // 3. Never serve private or internal files.
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch (e) {
      return plain(400, "Bad request");
    }
    if (path.includes("..") || path.includes("\\") || path.includes("\0")) {
      return plain(400, "Bad request");
    }
    if (BLOCKED.some((re) => re.test(path))) {
      return plain(404, "Not found");
    }

    // 4. Serve the website normally, with security headers guaranteed.
    return withSecurityHeaders(await env.ASSETS.fetch(request));
  },
};
