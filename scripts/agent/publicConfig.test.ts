import { discoverAnonKey, extractAnonKey, findBundleUrls } from "./publicConfig.ts";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (payload: object) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.c2lnbmF0dXJlLXNpZ25hdHVyZS1zaWduYXR1cmU`;

describe("public config discovery", () => {
  it("finds the site's script bundles", () => {
    const html = `<script type="module" crossorigin src="/mulberry/assets/index-abc.js"></script>`;
    expect(findBundleUrls(html, "https://example.github.io/mulberry/")).toEqual([
      "https://example.github.io/mulberry/assets/index-abc.js",
    ]);
  });

  it("extracts the anon JWT and skips other JWTs", () => {
    const service = jwt({ role: "service_role", iss: "supabase" });
    const anon = jwt({ role: "anon", iss: "supabase" });
    expect(extractAnonKey(`a="${service}";b="${anon}"`)).toBe(anon);
    expect(extractAnonKey(`a="${service}"`)).toBeNull();
  });

  it("extracts a publishable key", () => {
    expect(extractAnonKey(`k="sb_publishable_AbC123xyz_456"`)).toBe("sb_publishable_AbC123xyz_456");
  });

  it("reads the key from the live site via fetch", async () => {
    const anon = jwt({ role: "anon" });
    const pages: Record<string, string> = {
      "https://site.test/mulberry/": `<script type="module" src="/mulberry/assets/index-1.js"></script>`,
      "https://site.test/mulberry/assets/index-1.js": `createClient("https://x.supabase.co","${anon}")`,
    };
    const fakeFetch = (async (url: string) =>
      new Response(pages[url] ?? "", { status: pages[url] ? 200 : 404 })) as unknown as typeof fetch;
    await expect(discoverAnonKey("https://site.test/mulberry/", fakeFetch)).resolves.toBe(anon);
  });
});
