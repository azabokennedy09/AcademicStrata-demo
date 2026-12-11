// Admin panel: invite people, resend emails, send password resets.
// The page only shows this to the admin, and the server checks again on every request.
(function () {
  "use strict";

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fmt(d) {
    if (!d) return "Never";
    var x = new Date(d);
    return isNaN(x) ? "Never" : x.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  function status(u) {
    if (u.confirmed) return { text: "Active", cls: "mm-ok" };
    if (u.pending) return { text: "Invitation pending", cls: "mm-wait" };
    return { text: "Email not confirmed", cls: "mm-warn" };
  }

  window.initMembersPanel = function () {
    var root = document.getElementById("members");
    if (!root || root.dataset.ready) return;
    root.dataset.ready = "1";
    var nameIn = document.getElementById("mnm"), emailIn = document.getElementById("mem"),
      goBtn = document.getElementById("mgo"), msg = document.getElementById("mmsg"),
      search = document.getElementById("mq"), refresh = document.getElementById("mref"),
      list = document.getElementById("mlist");
    var users = [], more = false, busy = false;

    function say(text, bad) {
      msg.textContent = text || "";
      msg.className = "mm-msg" + (bad ? " mm-bad" : "");
    }

    async function run(label, fn) {
      if (busy) return;
      busy = true; say(label + "\u2026");
      try { var r = await fn(); say((r && r.message) || "Done."); return r; }
      catch (e) { say((e && e.message) || "That did not work. Try again.", true); }
      finally { busy = false; }
    }

    function button(text, handler) {
      var b = el("button", "btn alt mm-act", text);
      b.type = "button";
      b.onclick = handler;
      return b;
    }

    function render() {
      var q = (search.value || "").trim().toLowerCase();
      var rows = users.filter(function (u) {
        return !q || u.email.toLowerCase().indexOf(q) >= 0 || (u.name || "").toLowerCase().indexOf(q) >= 0;
      });
      list.textContent = "";
      if (!rows.length) {
        list.appendChild(el("p", "mm-empty", users.length ? "No members match your search." : "No members yet."));
        return;
      }
      var wrap = el("div", "mm-scroll"), t = el("table", "mm-table"), head = el("tr");
      ["Member", "Status", "Premium", "Last sign-in", "Actions"].forEach(function (h) { head.appendChild(el("th", null, h)); });
      t.appendChild(head);
      rows.forEach(function (u) {
        var tr = el("tr"), who = el("td"), st = status(u);
        who.appendChild(el("strong", null, u.email));
        if (u.role === "admin") who.appendChild(el("span", "mm-chip mm-admin", "Admin"));
        if (u.name) who.appendChild(el("div", "mm-sub", u.name));
        tr.appendChild(who);
        var s = el("td"); s.appendChild(el("span", "mm-chip " + st.cls, st.text)); tr.appendChild(s);
        tr.appendChild(el("td", null, u.premium ? "Yes" : "\u2014"));
        tr.appendChild(el("td", null, fmt(u.last_sign_in_at)));
        var act = el("td", "mm-actions");
        if (u.confirmed) {
          act.appendChild(button("Send password reset", function () {
            if (!confirm("Send a password reset email to " + u.email + "?")) return;
            run("Sending", function () { return window.SS.admin("POST", "/api/admin/reset", { email: u.email }); });
          }));
        } else {
          var kind = u.pending ? "invite" : "signup";
          act.appendChild(button(u.pending ? "Resend invitation" : "Resend confirmation", function () {
            run("Sending", function () { return window.SS.admin("POST", "/api/admin/resend", { email: u.email, kind: kind, name: u.name }); });
          }));
        }
        tr.appendChild(act);
        t.appendChild(tr);
      });
      wrap.appendChild(t);
      list.appendChild(wrap);
      if (more) list.appendChild(el("p", "mm-empty", "Showing the first 200 members."));
    }

    async function load() {
      list.textContent = ""; list.appendChild(el("p", "mm-empty", "Loading\u2026"));
      try {
        var r = await window.SS.admin("GET", "/api/admin/users");
        users = (r.users || []).slice().sort(function (a, b) { return String(b.created_at || "").localeCompare(String(a.created_at || "")); });
        more = !!r.more; render();
        window.dispatchEvent(new CustomEvent("members-loaded", { detail: users }));
      } catch (e) {
        list.textContent = ""; list.appendChild(el("p", "mm-empty", (e && e.message) || "Could not load the members."));
      }
    }

    goBtn.onclick = async function () {
      var email = (emailIn.value || "").trim(), name = (nameIn.value || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say("Enter a valid email address.", true); return; }
      var r = await run("Sending invitation", function () { return window.SS.admin("POST", "/api/admin/invite", { email: email, name: name }); });
      if (r && r.ok) { emailIn.value = ""; nameIn.value = ""; load(); }
    };
    search.oninput = render;
    refresh.onclick = load;
    load();
  };
})();
