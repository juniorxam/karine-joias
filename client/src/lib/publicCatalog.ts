import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "./supabase";
import { type CatalogProduct } from "./catalog";

type PublicRow = {
  id: string;
  owner_id: string;
  product_id: number;
  name: string;
  category: string;
  material: string;
  product_type: string | null;
  finish_color: string | null;
  style: string | null;
  occasions: string[] | null;
  size: string | null;
  tags: string[] | null;
  price: number;
  pix_price: number | null;
  compare_at_price: number | null;
  discount_percent: number | null;
  installment_count: number | null;
  image_url: string | null;
  image_urls: string[] | null;
  featured: boolean;
  is_published: boolean;
  slug: string | null;
  description: string | null;
  stock: number;
  is_new: boolean;
  is_best_seller: boolean;
  sort_order: number;
  sold_quantity: number;
};

const normalizeStoreCategory = (category: string | null | undefined) => {
  if (category === "Joia") return "Joias";
  if (category === "Semi-joia") return "Semi-joias";
  if (category === "Acessório") return "Acessórios";
  return ["Joias", "Semi-joias", "Acessórios"].includes(category || "") ? category! : "Acessórios";
};

  // A vitrine pública não deve reutilizar a sessão persistida da área da proprietária.
  // Uma sessão autenticada antiga pode mudar o JWT enviado ao Supabase e fazer o
  // catálogo parecer vazio, mesmo quando a leitura anônima está funcionando.
const publicClient = isSupabaseConfigured ? createClient(
    import.meta.env.VITE_SUPABASE_URL as string,
    import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  ) : null;

let pendingCatalogLoad: Promise<CatalogProduct[]> | null = null;

// A cart timer, a focus event and the checkout can request the same catalog simultaneously.
// Deduplicate only while the request is running. Never cache stock after it completes.
export function loadPublicCatalog(): Promise<CatalogProduct[]> {
  if (pendingCatalogLoad) return pendingCatalogLoad;
  const request = fetchPublicCatalog();
  pendingCatalogLoad = request;
  void request.then(() => { if (pendingCatalogLoad === request) pendingCatalogLoad = null; }, () => { if (pendingCatalogLoad === request) pendingCatalogLoad = null; });
  return request;
}

async function fetchPublicCatalog(): Promise<CatalogProduct[]> {
  if (!publicClient) {
    try {
      const local = JSON.parse(localStorage.getItem("kj-public-products") || "[]") as CatalogProduct[];
      const published = Array.isArray(local) ? local.filter(item => item?.isPublished) : [];
      return published;
    } catch {
      return [];
    }
  }

  // PostgREST can cap responses at 1000 rows. Fetch bounded pages with a stable
  // tiebreaker so a growing catalog does not silently hide products.
  const rows: PublicRow[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await publicClient
      .from("public_products")
      .select("id,owner_id,product_id,name,category,material,product_type,finish_color,style,occasions,size,tags,price,pix_price,compare_at_price,discount_percent,installment_count,image_url,image_urls,featured,is_published,slug,description,stock,is_new,is_best_seller,sort_order,sold_quantity")
      .eq("store_slug", "violetta")
      .eq("is_published", true)
      .order("featured", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw error;
    const page = (data ?? []) as PublicRow[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  const uniqueRows = Array.from(new Map(rows.map(row => [row.id, row])).values());
  return uniqueRows.map((row) => ({
    id: row.product_id ?? row.id,
    ownerId: row.owner_id,
    name: row.name,
    category: normalizeStoreCategory(row.category),
    material: row.material,
    productType: row.product_type ?? undefined,
    finishColor: row.finish_color ?? undefined,
    style: row.style ?? undefined,
    occasions: Array.isArray(row.occasions) ? row.occasions : [],
    size: row.size ?? undefined,
    tags: Array.isArray(row.tags) ? row.tags : [],
    price: Number(row.price),
    pixPrice: row.pix_price == null ? undefined : Number(row.pix_price),
    compareAtPrice: row.compare_at_price == null ? undefined : Number(row.compare_at_price),
    discountPercent: row.discount_percent == null ? undefined : Number(row.discount_percent),
    installmentCount: row.installment_count == null ? undefined : Number(row.installment_count),
    imageUrl: row.image_url ?? undefined,
    imageUrls: Array.isArray(row.image_urls) ? row.image_urls : (row.image_url ? [row.image_url] : []),
    featured: row.featured,
    isPublished: row.is_published,
    slug: row.slug ?? undefined,
    description: row.description ?? undefined,
    stock: Number(row.stock ?? 0),
    isNew: row.is_new,
    isBestSeller: row.is_best_seller,
    sortOrder: Number(row.sort_order ?? 0),
    soldQuantity: Number(row.sold_quantity ?? 0),
  }));
}
