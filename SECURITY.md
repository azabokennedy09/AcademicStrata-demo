# Security notes for Academic Strata

## Order of deployment
1. Supabase > SQL Editor: run `update-3-security.sql` once (safe to repeat).
2. Push the code to GitHub; Cloudflare redeploys it.
3. Open the site, press F12 > Console, and check there is no red "Refused to load ... Content Security Policy" message
   (the site also shows a red bar at the bottom if something is blocked). If a script is blocked, put the old
   `script-src` line back in `_headers` and tell the developer.

## What the code and database now enforce
- Only GET/HEAD requests reach the site; private files (SQL, README, config files, dotfiles) return 404.
- Security headers are added by the Worker even if `_headers` is missing; the CSP only allows the two exact
  script files from jsDelivr (both also pinned by SRI hashes) instead of the whole CDN.
- Nobody can change a role through the API. Make admins only in the Supabase SQL editor:
  `update public.profiles set role = 'admin' where email = '...';`
- Contact and subscribe forms: size limits, format checks, 5 sends per hour per visitor address.
  Visitor addresses are stored only as a one-way hash and deleted after 24 hours (mention this in the privacy page).
- Orders must belong to the signed-in member, be "pending", and name a real guide (20 per day).
- Uploads: own folder only, safe file name (`uuid.pdf` / `uuid.docx`), at most 25 files per member.
- A file that has been approved as a resource can no longer be deleted or swapped by the uploader.
- A submission can only point to a file the sender uploaded; the Approve button re-checks this, and "Open file"
  now opens a short-lived signed link instead of a link typed by the sender.

## Steps only you can do (dashboards)
Cloudflare: turn on 2FA; SSL/TLS mode "Full (strict)"; "Always Use HTTPS"; Minimum TLS 1.2; Bot Fight Mode;
one WAF rate-limit rule (for example 100 requests per 10 seconds per IP); DNSSEC; keep API tokens scoped and out of the repo.
Supabase: turn on "Confirm email"; set Auth > URL Configuration so Site URL and Redirect URLs list only
https://academicstrata.com (no wildcards, no localhost); minimum password length 10 or more; disable sign-in
providers you do not use; check backups for your plan and export data regularly. Optional next step: Auth >
Attack Protection > enable CAPTCHA (Cloudflare Turnstile) and add the widget to the sign-up and sign-in forms.
GitHub: turn on 2FA, secret scanning with push protection, and branch protection for `main`. Delete or disable GitHub
Pages (Settings > Pages) because the site is hosted on Cloudflare and a second copy would have no security headers.
Gmail and PayPal: 2FA on both. Confirm payments inside PayPal itself, never from an email or screenshot.

## Known gaps
- `download_counts` and `bump_download` are used by the site but are not defined in `setup.sql`. Check in the SQL
  editor that RLS is on for that table and that the function only increments a counter.
- `style-src` still allows 'unsafe-inline' because the pages use about 70 inline style attributes.
- Admin login has no second factor inside the site; protect the admin email account with 2FA.

## Admin tools: invite people and reset passwords
The dashboard has a "Members and invitations" panel (visible only to the admin). It can:
- Invite someone by email. They get a link that confirms their address and lets them choose their own password. The admin never sees or sets a password.
- Resend an invitation or a sign-up confirmation.
- Send a password reset email to an active member.

These actions need Supabase's secret key, so they run in the Cloudflare Worker (`worker.js`), never in the browser. Before doing anything the Worker checks that the caller is signed in, that their confirmed email is on the `ADMIN_EMAILS` list (set in `wrangler.jsonc`), and that their profile role is `admin`. Roles can still only be changed in the Supabase SQL editor.

One-time setup (all in dashboards):
1. **Secret key.** Supabase > Project Settings > API Keys > copy the secret key (starts with `sb_secret_`). In Cloudflare open Workers & Pages > `academicstrata` > Settings > Variables and Secrets > Add. Choose type **Secret**, name `SUPABASE_SERVICE_ROLE_KEY`, paste the key, save and deploy. Never put this key in GitHub, `config.js` or a chat.
2. **Redirect URL.** Supabase > Authentication > URL Configuration. Make sure `https://academicstrata.com` is in the Redirect URLs list.
3. **Custom email sender.** Supabase > Authentication > Emails > SMTP Settings. Without custom SMTP, Supabase only sends to addresses on your own Supabase team and only about 2 emails per hour, so invitations to other people will fail with "Email address not authorized". Use a provider such as Brevo or Resend, verify your sending domain, then raise the email rate limit under Authentication > Rate Limits.
4. **Invitation email text.** After step 3, edit Authentication > Emails > Templates > "Invite user" so it says Academic Strata. Keep the `{{ .ConfirmationURL }}` link.
5. **Test.** Invite one of your own other email addresses and open the link. You should be asked to choose a password.

To allow a second admin, add their email to `ADMIN_EMAILS` (comma separated) and make them admin in the SQL editor. Both are required.
