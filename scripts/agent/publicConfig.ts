/**
 * Built-in defaults for the two public Supabase values the website is built
 * with, so an agent only has to supply MULBERRY_ADMIN_PASSWORD.
 *
 * Neither value is a secret: the anon key is shipped to every visitor in the
 * site's JavaScript bundle. The URL is fixed by the project ref; the anon key
 * is read from the live site's bundle at startup, so it can never go stale
 * after a key rotation. Env vars always win over both.
 */

/** Supabase project ref, also in `supabase/.temp/project-ref`. */
export const DEFAULT_SUPABASE_URL = "https://naemlxqtvwcfjannpoua.supabase.co";

/** The deployed site (GitHub Pages, `base: "/mulberry/"` in vite.config.ts). */
export const PUBLIC_SITE_URL = "https://wayneliuq.github.io/mulberry/";

/** Script bundles referenced by the site's index.html, in page order. */
export function findBundleUrls(indexHtml: string, siteUrl: string): string[] {
  const urls: string[] = [];
  const pattern = /<script[^>]*\bsrc="([^"]+\.js)"/g;
  for (const match of indexHtml.matchAll(pattern)) {
    urls.push(new URL(match[1]!, siteUrl).toString());
  }
  return urls;
}

/**
 * The anon key baked into a Vite bundle: either a legacy anon JWT (whose
 * payload says `"role":"anon"`) or a new-style `sb_publishable_` key.
 */
export function extractAnonKey(bundle: string): string | null {
  const publishable = /sb_publishable_[A-Za-z0-9_-]{10,}/.exec(bundle);
  if (publishable) return publishable[0];

  const jwtPattern = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g;
  for (const match of bundle.matchAll(jwtPattern)) {
    try {
      const payload = JSON.parse(
        Buffer.from(match[0].split(".")[1]!, "base64url").toString("utf8"),
      ) as { role?: string };
      if (payload.role === "anon") return match[0];
    } catch {
      // Not a JWT after all; keep looking.
    }
  }
  return null;
}

/** Fetch the live site and pull the anon key out of its bundle. */
export async function discoverAnonKey(
  siteUrl = PUBLIC_SITE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const index = await fetchImpl(siteUrl);
  if (!index.ok) {
    throw new Error(`${siteUrl} returned ${index.status}`);
  }
  for (const bundleUrl of findBundleUrls(await index.text(), siteUrl)) {
    const bundle = await fetchImpl(bundleUrl);
    if (!bundle.ok) continue;
    const key = extractAnonKey(await bundle.text());
    if (key) return key;
  }
  throw new Error(`no Supabase anon key found in ${siteUrl}`);
}
