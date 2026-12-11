// Admin dashboard. Shown to the admin only; the database rules protect the data itself.
(function () {
  "use strict";

  // Names and photos shown for known admins. Add other admins here if you like.
  var ADMINS = { "azabokennedy09@gmail.com": { first: "Kennedy", full: "Mr. Azabo Kennedy", role: "Founder", photo: "/azabo-kennedy.jpg" } };
  var DAY = 86400000, NS = "http://www.w3.org/2000/svg";
  var VIEWS = ["overview", "orders", "members", "messages", "content"];
  var PERIOD = { week: 7, month: 30, year: 365 };
  var ICONS = {
    card: '<rect x="2" y="5" width="20" height="14" rx="2.6"/><path d="M2 10h20M6 15h4"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.2 3.6-7 8-7s8 2.8 8 7"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2.6"/><path d="M3 7l9 6 9-6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function svgEl(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function ico(name) {
    var s = svgEl("svg", { viewBox: "0 0 24 24", "class": "ad-ico", "aria-hidden": "true" });
    s.innerHTML = ICONS[name];
    return s;
  }
  function when(x) { return x.createdAt || x.created || 0; }
  function inRange(list, from, to) {
    return list.filter(function (x) { var t = when(x); return t >= from && t < to; }).length;
  }
  function initial(s) { var m = /[A-Za-z0-9]/.exec(s || ""); return m ? m[0].toUpperCase() : "?"; }
  function shortDate(t) { return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" }); }
  function clock(t) { return new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); }
  function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }

  window.initDashboard = function (user) {
    var root = $("dashbody");
    if (!root || root.dataset.dash) return;
    root.dataset.dash = "1";

    var S = { users: [], orders: [], msgs: [], subs: [], res: [], pend: [] };
    var U = { stat: "week", chart: "week", feed: "today", sort: "desc", mf: "all", ff: "all" };
    var email = ((user && user.email && user.email()) || "").toLowerCase();
    var me = ADMINS[email] || {};
    var first = me.first || (email.split("@")[0] || "Admin").replace(/[^A-Za-z]/g, "") || "Admin";
    first = first.charAt(0).toUpperCase() + first.slice(1);

    // ---- who is signed in
    $("adname").textContent = me.full || first;
    $("adrole").textContent = me.role ? me.role + " \u00b7 Admin" : "Admin";
    var av = $("adme"); av.textContent = "";
    av.appendChild(el("span", null, initial(first)));
    if (me.photo) { var ph = el("img"); ph.alt = ""; ph.src = me.photo; ph.onerror = function () { ph.remove(); }; av.appendChild(ph); }

    // ---- views, menus, toggles
    function show(name) {
      if (VIEWS.indexOf(name) < 0) return;
      VIEWS.forEach(function (v) { $("adv-" + v).hidden = v !== name; });
      [].forEach.call(root.querySelectorAll(".ad-nav [data-go]"), function (b) { b.setAttribute("aria-current", b.dataset.go === name ? "true" : "false"); });
    }
    function openMember(q) {
      var box = $("mq"); if (box) { box.value = q || ""; box.dispatchEvent(new Event("input")); }
      show("members");
    }
    root.addEventListener("click", function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var go = t.closest("[data-go]");
      if (go && root.contains(go)) { e.preventDefault(); show(go.dataset.go); $("admenu").hidden = true; return; }
      var seg = t.closest("[data-v]");
      if (seg && root.contains(seg)) {
        var group = seg.parentNode.dataset.seg; U[group] = seg.dataset.v;
        [].forEach.call(seg.parentNode.children, function (b) { b.setAttribute("aria-pressed", b === seg ? "true" : "false"); });
        if (group === "stat") renderTiles(); else if (group === "chart") renderChart(); else renderFeed();
        return;
      }
      var dots = t.closest("[data-open]");
      if (dots) { openMember(dots.dataset.open); return; }
      if (t.closest("#adsignout, #adsignout2")) { if (window.SS && window.SS.signOut) window.SS.signOut(); return; }
      if (t.closest("#adusr")) { $("admenu").hidden = !$("admenu").hidden; return; }
      if (t.closest("#adcollapse")) { var c = $("adshell").classList.toggle("ad-collapsed"); t.closest("#adcollapse").setAttribute("aria-expanded", c ? "false" : "true"); return; }
      if (!t.closest("#admenu")) $("admenu").hidden = true;
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") $("admenu").hidden = true; });
    $("adsearch").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); openMember(this.value.trim()); } });
    [["adsort", "sort", function () { renderSubjects(); }], ["admf", "mf", function () { renderList(); }], ["adfeedf", "ff", function () { renderFeed(); }]].forEach(function (x) {
      $(x[0]).addEventListener("change", function () { U[x[1]] = this.value; x[2](); });
    });
    show("overview");

    // ---- statistics tiles
    function chip(id, d) {
      var c = $("t" + id + "c");
      c.className = "ad-chip " + (d > 0 ? "up" : d < 0 ? "down" : "flat");
      c.textContent = d > 0 ? "\u2191 " + d : d < 0 ? "\u2193 " + Math.abs(d) : "\u2013";
      c.title = d > 0 ? d + " more than the period before" : d < 0 ? Math.abs(d) + " fewer than the period before" : "Same as the period before";
    }
    function renderTiles() {
      var span = PERIOD[U.stat] * DAY, now = Date.now();
      function diff(list) { return inRange(list, now - span, now + 1) - inRange(list, now - 2 * span, now - span); }
      var waiting = S.orders.filter(function (o) { return o.status === "pending"; }).length;
      $("t1n").textContent = String(waiting); chip(1, diff(S.orders));
      $("t2n").textContent = S.users.length ? String(S.users.length) : "\u2013"; chip(2, S.users.length ? diff(S.users) : 0);
      $("t3n").textContent = String(S.res.length); chip(3, diff(S.res));
      $("t4n").textContent = String(S.msgs.length); chip(4, diff(S.msgs));
      var bell = waiting + S.pend.length;
      $("adbelld").hidden = bell < 1;
      $("adbell").title = waiting + " premium order(s) and " + S.pend.length + " file(s) waiting";
    }

    // ---- resources by subject (vertical bars)
    function renderSubjects() {
      var bars = $("advbars"), leg = $("adleg"); bars.textContent = ""; leg.textContent = "";
      var counts = {}; S.res.forEach(function (r) { var k = String(r.subject || "Other").trim() || "Other"; counts[k] = (counts[k] || 0) + 1; });
      var rows = Object.keys(counts).map(function (k) { return [k, counts[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      if (rows.length > 7) { var rest = rows.slice(6).reduce(function (n, r) { return n + r[1]; }, 0); rows = rows.slice(0, 6).concat([["Other", rest]]); }
      if (U.sort === "asc") rows.reverse();
      else if (U.sort === "az") rows.sort(function (a, b) { return a[0] === "Other" ? 1 : b[0] === "Other" ? -1 : a[0].localeCompare(b[0]); });
      if (!rows.length) { bars.appendChild(el("p", "ad-sub", "No resources yet.")); return; }
      var max = Math.max.apply(null, rows.map(function (r) { return r[1]; })), total = S.res.length;
      rows.forEach(function (r) {
        var pct = Math.round((r[1] / total) * 100), col = el("div", "ad-vb");
        col.title = r[0] + ": " + r[1];
        col.appendChild(el("span", "ad-vl", pct + "%"));
        var fill = el("div", "ad-vf"); fill.style.height = Math.max(8, Math.round((r[1] / max) * 100)) + "%"; col.appendChild(fill);
        bars.appendChild(col);
        var li = el("div", "ad-lg"); li.appendChild(el("span", null, r[0])); li.appendChild(el("b", null, pct + "%")); leg.appendChild(li);
      });
    }

    // ---- activity chart
    var SERIES = [
      { name: "Members", cls: "ad-l1", get: function () { return S.users; } },
      { name: "Messages", cls: "ad-l2", get: function () { return S.msgs; } },
      { name: "Orders", cls: "ad-l3", get: function () { return S.orders; } }
    ];
    function buckets() {
      var out = [], now = new Date(), t0 = dayStart(now.getTime()), i, a, b;
      if (U.chart === "week") {
        for (i = 6; i >= 0; i--) { a = t0 - i * DAY; out.push({ from: a, to: a + DAY, label: new Date(a).toLocaleDateString(undefined, { weekday: "short" }) }); }
      } else if (U.chart === "month") {
        for (i = 9; i >= 0; i--) { a = t0 - (i * 3 + 2) * DAY; out.push({ from: a, to: a + 3 * DAY, label: String(new Date(a).getDate()) }); }
      } else {
        for (i = 11; i >= 0; i--) { a = new Date(now.getFullYear(), now.getMonth() - i, 1); b = new Date(now.getFullYear(), now.getMonth() - i + 1, 1); out.push({ from: a.getTime(), to: b.getTime(), label: a.toLocaleDateString(undefined, { month: "short" }) }); }
      }
      return out;
    }
    function curve(pts) {
      var d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
      for (var i = 0; i < pts.length - 1; i++) {
        var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
        var lo = Math.min(p1[1], p2[1]), hi = Math.max(p1[1], p2[1]);
        var c1y = Math.min(hi, Math.max(lo, p1[1] + (p2[1] - p0[1]) / 6)), c2y = Math.min(hi, Math.max(lo, p2[1] - (p3[1] - p1[1]) / 6));
        d += " C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + " " + c1y.toFixed(1) + " " + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + " " + c2y.toFixed(1) + " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
      }
      return d;
    }
    function renderChart() {
      var box = $("adchart"); box.textContent = "";
      var M = buckets(), W = Math.max(260, Math.round(box.clientWidth) || 340), H = 220, L = 26, R = 8, T = 10, B = 24, cw = W - L - R, ch = H - T - B;
      var data = SERIES.map(function (s) { var list = s.get(); return M.map(function (m) { return inRange(list, m.from, m.to); }); });
      var max = 4; data.forEach(function (r) { r.forEach(function (v) { if (v > max) max = v; }); });
      max = Math.ceil(max / 4) * 4;
      $("adactn").textContent = String(data[0].reduce(function (a, b) { return a + b; }, 0));
      var X = function (i) { return L + (cw * i) / (M.length - 1); }, Y = function (v) { return T + ch - (ch * v) / max; };
      var s = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "New members, messages and orders over time", "class": "ad-svg" });
      for (var g = 0; g <= 4; g++) {
        var v = (max / 4) * g;
        s.appendChild(svgEl("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), "class": "ad-grid-l" }));
        var tx = svgEl("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end", "class": "ad-ax" }); tx.textContent = String(Math.round(v)); s.appendChild(tx);
      }
      M.forEach(function (m, i) { var t = svgEl("text", { x: X(i), y: H - 6, "text-anchor": "middle", "class": "ad-ax" }); t.textContent = m.label; s.appendChild(t); });
      [0, 1].forEach(function (k) {
        var pts = data[k].map(function (val, i) { return [X(i), Y(val)]; });
        s.appendChild(svgEl("path", { d: curve(pts) + " L" + X(M.length - 1).toFixed(1) + " " + Y(0) + " L" + X(0).toFixed(1) + " " + Y(0) + " Z", "class": "ad-area ad-a" + (k + 1) }));
      });
      SERIES.forEach(function (sr, k) { s.appendChild(svgEl("path", { d: curve(data[k].map(function (val, i) { return [X(i), Y(val)]; })), "class": "ad-line " + sr.cls })); });
      var cur = svgEl("line", { y1: T, y2: T + ch, "class": "ad-cur", visibility: "hidden" }); s.appendChild(cur);
      var dots = SERIES.map(function (sr) { var c = svgEl("circle", { r: 4, "class": "ad-dot " + sr.cls, visibility: "hidden" }); s.appendChild(c); return c; });
      var tip = el("div", "ad-tip"); tip.hidden = true;
      function at(ev) {
        var r = s.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W;
        var i = Math.max(0, Math.min(M.length - 1, Math.round(((px - L) / cw) * (M.length - 1))));
        cur.setAttribute("x1", X(i)); cur.setAttribute("x2", X(i)); cur.setAttribute("visibility", "visible");
        dots.forEach(function (c, k) { c.setAttribute("cx", X(i)); c.setAttribute("cy", Y(data[k][i])); c.setAttribute("visibility", "visible"); });
        tip.textContent = ""; tip.appendChild(el("b", null, M[i].label));
        SERIES.forEach(function (sr, k) { tip.appendChild(el("span", null, sr.name + ": " + data[k][i])); });
        tip.hidden = false; tip.style.left = Math.min(Math.max((X(i) / W) * 100, 14), 86) + "%";
      }
      function off() { cur.setAttribute("visibility", "hidden"); dots.forEach(function (c) { c.setAttribute("visibility", "hidden"); }); tip.hidden = true; }
      s.addEventListener("pointermove", at); s.addEventListener("pointerleave", off);
      box.appendChild(s); box.appendChild(tip);
    }

    // ---- members list
    function renderList() {
      var box = $("adlist"); box.textContent = "";
      var rows = S.users.filter(function (u) {
        return U.mf === "all" || (U.mf === "active" && u.confirmed) || (U.mf === "pending" && !u.confirmed) || (U.mf === "premium" && u.premium);
      }).sort(function (a, b) { return when(b) - when(a); });
      $("admc").textContent = String(rows.length);
      if (!rows.length) { box.appendChild(el("p", "ad-sub", S.users.length ? "No members in this group." : "No members yet.")); return; }
      rows.slice(0, 5).forEach(function (u) {
        var row = el("div", "ad-row"); row.appendChild(el("span", "ad-circ", initial(u.name || u.email)));
        var tx = el("div", "ad-rowt"); tx.appendChild(el("b", null, u.name || String(u.email).split("@")[0]));
        var sub = u.confirmed ? (u.last_sign_in_at ? "Active \u00b7 last seen " + shortDate(Date.parse(u.last_sign_in_at)) : "Active \u00b7 never signed in") : u.pending ? "Invitation pending" : "Email not confirmed";
        tx.appendChild(el("small", null, sub + (u.premium ? " \u00b7 Premium" : ""))); row.appendChild(tx);
        var b = el("button", "ad-dots"); b.type = "button"; b.dataset.open = u.email; b.setAttribute("aria-label", "Open " + u.email + " in Members"); b.appendChild(ico("dots")); row.appendChild(b);
        box.appendChild(row);
      });
    }

    // ---- latest activity timeline
    function renderFeed() {
      var box = $("adtl"); box.textContent = "";
      var now = Date.now(), from = U.feed === "today" ? dayStart(now) : now - 7 * DAY, ev = [];
      S.orders.forEach(function (o) { ev.push({ t: when(o), f: "orders", icon: "card", tone: o.status === "pending" ? "gold" : "sage", tag: o.status === "pending" ? "Needs unlock" : "Premium order", title: o.title || "Premium guide", sub: o.email || "" }); });
      S.msgs.forEach(function (m) { ev.push({ t: when(m), f: "messages", icon: "chat", tone: "neutral", tag: "Message", title: m.name || "Visitor", sub: m.email || "" }); });
      S.subs.forEach(function (m) { ev.push({ t: when(m), f: "messages", icon: "mail", tone: "neutral", tag: "Subscriber", title: m.name || m.email || "Subscriber", sub: m.name ? m.email || "" : "" }); });
      S.users.forEach(function (u) { ev.push({ t: when(u), f: "members", icon: "user", tone: "sage", tag: u.pending ? "Invited" : "New member", title: u.name || u.email, sub: u.name ? u.email : u.confirmed ? "Active" : "Waiting to confirm" }); });
      ev = ev.filter(function (x) { return x.t >= from && x.t <= now + 60000 && (U.ff === "all" || x.f === U.ff); }).sort(function (a, b) { return b.t - a.t; }).slice(0, 12);
      $("addate").textContent = (U.feed === "today" ? "Today, " : "Last 7 days, ") + new Date(now).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
      if (U.feed === "today") {
        var nowRow = el("div", "ad-now"); nowRow.appendChild(el("span", "ad-nowp", clock(now))); box.appendChild(nowRow);
      }
      if (!ev.length) { box.appendChild(el("p", "ad-sub", U.feed === "today" ? "Nothing yet today." : "No activity in the last 7 days.")); return; }
      ev.forEach(function (x) {
        var row = el("div", "ad-ev");
        var tl = el("div", "ad-et"); tl.appendChild(el("span", null, U.feed === "today" ? clock(x.t) : shortDate(x.t))); if (U.feed !== "today") tl.appendChild(el("small", null, clock(x.t)));
        row.appendChild(tl);
        var card = el("div", "ad-evc tone-" + x.tone), ic = el("span", "ad-evi"); ic.appendChild(ico(x.icon)); card.appendChild(ic);
        var body = el("div", "ad-evb"); body.appendChild(el("span", "ad-tag", x.tag)); body.appendChild(el("b", null, x.title));
        if (x.sub) body.appendChild(el("small", null, x.sub));
        var ck = el("span", "ad-clk"); ck.appendChild(ico("clock")); ck.appendChild(document.createTextNode(clock(x.t))); body.appendChild(ck);
        card.appendChild(body); row.appendChild(card); box.appendChild(row);
      });
    }

    function renderAll() { renderTiles(); renderSubjects(); renderChart(); renderList(); renderFeed(); }
    var lastW = 0;
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        var w = $("adchart").clientWidth;
        if (w && Math.abs(w - lastW) > 16) { lastW = w; renderChart(); }
      }).observe($("adchart"));
    }
    var queued = false;
    function schedule() { if (queued) return; queued = true; (window.requestAnimationFrame || setTimeout)(function () { queued = false; renderAll(); }); }

    window.addEventListener("members-loaded", function (e) {
      S.users = (e.detail || []).map(function (u) { var o = Object.assign({}, u); o.created = Date.parse(u.created_at) || 0; return o; });
      schedule();
    });
    var db = null;
    try { db = window.claude && window.claude.use ? window.claude.use("db") : null; } catch (e) {}
    Promise.resolve(db).then(function (d) {
      if (!d) return;
      function watch(coll, key) {
        d.collection(coll).onSnapshot(function (snap) {
          S[key] = snap.docs.map(function (x) { var o = Object.assign({}, x.data()); o.id = x.id; o.created = x.created_at ? Date.parse(x.created_at) || 0 : 0; return o; });
          schedule();
        }, function () {});
      }
      watch("resources", "res"); watch("orders", "orders"); watch("messages", "msgs"); watch("subscribers", "subs"); watch("submissions", "pend");
    }).catch(function () {});
    renderAll();
  };
})();
