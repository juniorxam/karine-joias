const ORIGIN = "https://violetta.com.br";
const PAGE_SIZE = 100;
const MAX_PRODUCTS = 49_999;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const XML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const xml = (value: string) => value.replace(/[&<>"']/g, character => XML_ENTITIES[character] ?? character);

type ResponseLike = {
  status(code: number): ResponseLike;
  setHeader(name: string, value: string): unknown;
  end(body?: string): unknown;
};

export default async function sitemap(req: { method?: string }, res: ResponseLike) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end();
  }

  const urls = new Set([ORIGIN + "/loja", ORIGIN + "/entregas.html", ORIGIN + "/privacidade.html"]);
  try {
    const projectUrl = process.env.VITE_SUPABASE_URL?.trim();
    const publicKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
    if (!projectUrl || !publicKey) throw new Error("Public catalog is not configured");
    const endpoint = new URL("/rest/v1/public_products", projectUrl);
    if (endpoint.protocol !== "https:") throw new Error("Invalid catalog origin");
    endpoint.search = new URLSearchParams({
      select: "slug",
      store_slug: "eq.violetta",
      is_published: "eq.true",
      order: "id.asc",
    }).toString();
    const signal = AbortSignal.timeout(6_000);
    for (let offset = 0; offset < MAX_PRODUCTS; offset += PAGE_SIZE) {
      const limit = Math.min(PAGE_SIZE, MAX_PRODUCTS - offset);
      endpoint.searchParams.set("limit", String(limit));
      endpoint.searchParams.set("offset", String(offset));
      const response = await fetch(endpoint, { headers: { apikey: publicKey, Accept: "application/json" }, signal });
      if (!response.ok) throw new Error("Catalog returned " + response.status);
      const rows: unknown = await response.json();
      if (!Array.isArray(rows) || rows.length > limit) throw new Error("Unexpected catalog response");
      for (const row of rows) {
        const slug = row?.slug;
        if (typeof slug === "string" && SLUG.test(slug)) urls.add(ORIGIN + "/loja/produto/" + encodeURIComponent(slug));
      }
      if (rows.length < limit) break;
    }
  } catch {
    // Do not publish an incomplete sitemap when the public catalog is temporarily unavailable.
    res.setHeader("Retry-After", "60");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.status(503).end(req.method === "HEAD" ? undefined : "Sitemap temporarily unavailable.");
  }
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + [...urls].map(url => "  <url><loc>" + xml(url) + "</loc></url>").join("\n")
    + "\n</urlset>\n";
  return res.status(200).end(req.method === "HEAD" ? undefined : body);
}
