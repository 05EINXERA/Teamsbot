// DEV ONLY: print a one-time login link without sending an email, so the
// Supabase email rate limit doesn't block you. Never deploy or expose this.
//
// Usage:  node --env-file=.env.local scripts/dev-login-link.mjs you@example.com [redirectUrl]
import { createClient } from "@supabase/supabase-js";

const email = (process.argv[2] || "").trim().toLowerCase();
const redirectTo =
  process.argv[3] ||
  `${process.env.NEXT_PUBLIC_PUBLIC_SITE_URL || "http://localhost:3000"}/admin/login/callback`;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!email) {
  console.error("Usage: node --env-file=.env.local scripts/dev-login-link.mjs <email> [redirectUrl]");
  process.exit(1);
}
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (run with --env-file=.env.local).");
  process.exit(1);
}

const allowed = (process.env.SUPER_ADMIN_EMAILS || "")
  .split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

const supabase = createClient(url, key);

if (!allowed.includes(email)) {
  const { data } = await supabase.from("admin_users").select("id").eq("email", email).not("workspace_id", "is", null).maybeSingle();
  if (!data) {
    console.error(`${email} is not in SUPER_ADMIN_EMAILS or admin_users — refusing to create a link.`);
    process.exit(1);
  }
}

const { data, error } = await supabase.auth.admin.generateLink({
  type: "magiclink",
  email,
  options: { redirectTo },
});

if (error) {
  console.error("Failed:", error.message);
  process.exit(1);
}

console.log(`\nOpen this link in your browser (one-time, expires in ~1 hour):\n\n${data.properties.action_link}\n`);
