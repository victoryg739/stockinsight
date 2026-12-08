// Local-only login bypass, so the app can be exercised on localhost without
// Google OAuth. Start it with `npm run dev:bypass`, then click "Dev login".
//
// It is active only when ALL of these hold:
//  1. NODE_ENV === "development"  (`next dev`; `next build`/Vercel are always "production")
//  2. DEV_AUTH_BYPASS === "true"  (explicit opt-in; set by the dev:bypass script)
//  3. the request's Host header is a loopback address (checked at sign-in)
// dev:bypass also binds the server to 127.0.0.1, so other machines on the
// network cannot reach it at all.
//
// The session email defaults to dev@localhost. Valuations, alerts and
// preferences saved while logged in this way are written to whatever database
// DATABASE_URL points at, under that email. Set DEV_AUTH_EMAIL to act as
// another user (e.g. to see your own saved valuations).

export const DEV_BYPASS_PROVIDER_ID = "dev-bypass";
export const DEV_BYPASS_DEFAULT_EMAIL = "dev@localhost";

type Env = Record<string, string | undefined>;

export function isDevAuthBypassEnabled(env: Env = process.env): boolean {
    return env.NODE_ENV === "development" && env.DEV_AUTH_BYPASS === "true";
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True for a Host header naming this machine, with or without a port. */
export function isLoopbackHost(host: string | null | undefined): boolean {
    if (!host) return false;
    const hostname = host.trim().toLowerCase().replace(/:\d+$/, "");
    return LOOPBACK_HOSTS.has(hostname);
}

export function devBypassEmail(env: Env = process.env): string {
    return env.DEV_AUTH_EMAIL?.trim() || DEV_BYPASS_DEFAULT_EMAIL;
}
