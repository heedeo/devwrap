export interface Env {
  DB: D1Database;
  /** "1" lets demo payloads onto the board. Local testing only. */
  ALLOW_DEMO?: string;
  /** Heedeo publishable key (pk_...). The check runs only with both keys. */
  HEEDEO_PUBLIC_KEY?: string;
  /** Heedeo secret key (sk_...). A wrangler secret, never in the repo. */
  HEEDEO_SECRET_KEY?: string;
  /** Overrides for a local Heedeo stub. Not set in production. */
  HEEDEO_API_URL?: string;
  HEEDEO_SCRIPT_ORIGIN?: string;
  /** Secret for share keys: /u/:handle?s=<key> opens the full story. A wrangler secret. */
  SHARE_SECRET?: string;
  /** Salt for hashing client IPs. */
  IP_SALT?: string;
  /** Private plausibility bounds as JSON. A wrangler secret, never in the repo. See integrity.ts. */
  DW_BOUNDS?: string;
  /** Read-only GitHub token for /github/:user. */
  GITHUB_TOKEN?: string;
  /** Override for a local GitHub API stub (navbar stars). Not set in production. */
  GITHUB_API_URL?: string;
}

export const heedeoOn = (env: Env) => !!(env.HEEDEO_PUBLIC_KEY && env.HEEDEO_SECRET_KEY);
