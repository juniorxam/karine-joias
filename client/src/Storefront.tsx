import { formatCPF, isValidCPF } from "./lib/cpf";
import "./cart-stock.css";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { toast } from "sonner";
import { ArrowRight, ArrowLeft, CalendarDays, Check, CreditCard, Gem, Heart, Instagram, Menu, Search, ShoppingBag, ShoppingCart, Sparkles, X, User, Truck, Tag, ShieldCheck, Star, MessageCircle } from "lucide-react";
import { formatMoney, type CatalogProduct } from "./lib/catalog";
type ShippingDistanceRule = { min_km:number; max_km:number|null; price:number };
import { merchandiseDiscount, interestFreeLimit, type AppliedCoupon } from "./lib/commercialRules";
type ProductReview = { id:string; product_id:number; rating:number; comment:string; display_name:string; created_at:string };
type StorefrontSettings = { layout_config?:{theme?:string;primary?:string;background?:string;font?:string;decorations?:boolean;banner_mode?:"auto"|"fixed"|"hover";banner_interval_seconds?:number;fixed_banner_id?:string;banner_arrows?:boolean;banners?:Array<{id:string;url:string;mobile_url?:string;title?:string;enabled:boolean}>}; quick_categories?:string[]; home_section_order?:string[]; hero_title:string; hero_subtitle:string; hero_image_url?:string|null; hero_cta:string; featured_title:string; featured_enabled:boolean; latest_enabled:boolean; category_enabled:boolean; collection_enabled:boolean; collection_title:string; collection_subtitle:string; collection_image_url?:string|null; collection_cta:string; shipping_palmas_enabled:boolean; shipping_palmas_min_subtotal:number; shipping_palmas_free_above:number; shipping_palmas_pickup_enabled:boolean; shipping_origin_postal_code:string; shipping_origin_draft_street?:string; shipping_origin_draft_number?:string; shipping_origin_draft_neighborhood?:string; shipping_origin_draft_city?:string; shipping_origin_draft_state?:string; shipping_palmas_distance_rules:ShippingDistanceRule[]; top_banner_enabled:boolean; top_banner_text:string; top_banner_message:string; top_banner_cta:string; top_banner_cta_url:string };
import { loadPublicCatalog } from "./lib/publicCatalog";
import { supabase, customerSupabase } from "./lib/supabase";
import { recordViolettaPageView } from "./lib/visitorAnalytics";
import {recordViolettaFunnel} from "./lib/funnelAnalytics";
import CustomerAccount from "./CustomerAccount";
import ProductShippingEstimate from "./ProductShippingEstimate";
import { catalogThumbnail } from "./lib/catalogThumbnail";
import CartGiftProgress, { type GiftMission } from "./CartGiftProgress";
import { useReservationCountdown } from "./lib/reservation";
import { DELIVERY_POLICY_TEXT, deliveryMessage } from "./lib/deliveryEstimate";

const categories = ["Joias", "Semi-joias", "Acessórios"];
const productTypeDefinitions = [
  { key: "anel", label: "Anéis", terms: ["anel"] },
  { key: "brinco", label: "Brincos", terms: ["brinco"] },
  { key: "colar", label: "Colares", terms: ["colar", "choker"] },
  { key: "pulseira", label: "Pulseiras", terms: ["pulseira"] },
  { key: "bracelete", label: "Braceletes", terms: ["bracelete"] },
  { key: "conjunto", label: "Conjuntos", terms: ["conjunto", "kit", "trio"] },
  { key: "tornozeleira", label: "Tornozeleiras", terms: ["tornozeleira"] },
  { key: "pingente", label: "Pingentes", terms: ["pingente"] },
] as const;
const normalizeCatalogText = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const matchesCatalogCategory = (product: CatalogProduct, category: string) =>
  category === "Todas" || (category === "Prata 925"
    ? /\bprata[\s-]*925\b/.test(normalizeCatalogText(product.material || ""))
    : product.category === category);
const getProductType = (product: CatalogProduct) => {
  if (product.productType) {
    const structured = normalizeCatalogText(product.productType);
    const direct = productTypeDefinitions.find(type => normalizeCatalogText(type.label) === structured || type.key === structured);
    if (direct) return direct.key;
  }
  const name = normalizeCatalogText(product.name);
  return productTypeDefinitions.find(type => type.terms.some(term => name.includes(term)))?.key;
};
const storeWhatsApp = "556399945488";
const storeInstagram = (import.meta.env.VITE_STORE_INSTAGRAM as string | undefined)?.trim() || "https://www.instagram.com/violettapratasesemijoias/";
const logoSrc = "/logo-violetta.jpeg";

async function getFunctionErrorMessage(error: unknown, data?: unknown, fallback = "Não foi possível concluir a operação.") {
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") return data.error;
  const context = error && typeof error === "object" && "context" in error ? error.context : null;
  if (context && typeof context === "object" && "clone" in context && typeof context.clone === "function") {
    try {
      const body = await context.clone().json() as { error?: string; message?: string };
      if (body?.error) return body.error;
      if (body?.message) return body.message;
    } catch { /* A resposta pode não ser JSON. */ }
  }
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return fallback;
}

import { useCustomerCart, type CartItem } from "./lib/customerCart";

function cartStockNotice(item: CartItem) {
  if (item.isPublished === false) return "Produto indisponível";
  if (item.stock === 0) return "Produto esgotado";
  if (item.stock != null && item.quantity > item.stock) {
    return item.stock === 1 ? "Só resta 1 unidade. Ajuste a quantidade." : `Só restam ${item.stock} unidades. Ajuste a quantidade.`;
  }
  return null;
}
const cartFingerprint = (items: CartItem[]) => items.map(item => `${item.id}:${item.quantity}`).sort().join("|");
type Customer = { name: string; email: string; phone: string; recipient_code: string };
type ShippingOption = { id: number | string; company: string; service: string; price: number; delivery_time: number };
type Shipping = { postal_code: string; address: string; number: string; complement: string; neighborhood: string; city: string; state: string; shipping_option?: ShippingOption; shipping_quote_id?: string };

function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}
function formatPhone(value: string) {
  const digits = normalizePhone(value).slice(0, 11);
  if (digits.length <= 10) return digits.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3").replace(/-$/, "");
  return digits.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3").replace(/-$/, "");
}

// Manage focus and background interaction for both storefront overlays.
function readableTextColor(background: string | undefined): string {
  const match = background?.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!match) return "#fff";
  const hex = match.length === 3 ? match.split("").map(c => c + c).join("") : match;
  const linear = (i: number) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : Math.pow((channel + .055) / 1.055, 2.4);
  };
  const luminance = .2126 * linear(0) + .7152 * linear(2) + .0722 * linear(4);
  return 1.05 / (luminance + .05) >= (luminance + .05) / .05 ? "#fff" : "#000";
}

function useStoreDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(node => node.tabIndex >= 0 && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden");
    const focusFirst = () => (focusable()[0] || dialog).focus({ preventScroll: true });
    // Make sibling content inert while keeping the overlay itself interactive.
    const backdrop = dialog.parentElement;
    const siblings = Array.from(backdrop?.parentElement?.children || []).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== backdrop);
    const inertStates = siblings.map(node => ({ node, previous: node.inert }));
    for (const { node } of inertStates) node.inert = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusFirst();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      } else if (event.key === "Tab") {
        const nodes = focusable();
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (!first || !last) {
          event.preventDefault();
          dialog.focus({ preventScroll: true });
        } else if (!dialog.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      for (const { node, previous } of inertStates) node.inert = previous;
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && !previousFocus.closest("[inert]")) previousFocus.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

const checkoutDraftKey = "kj-checkout-draft";
const checkoutDraftTtlMs = 2 * 60 * 60 * 1000;

function emptyCheckoutDraft(): { customer: Customer; shipping: Shipping; couponCode: string } {
  return {
    customer: { name: "", email: "", phone: "", recipient_code: "" },
    shipping: { postal_code: "", address: "", number: "", complement: "", neighborhood: "", city: "", state: "" },
    couponCode: ""
  };
}

function clearCheckoutDraft() {
  try { sessionStorage.removeItem(checkoutDraftKey); } catch { /* Storage may be blocked. */ }
  try { localStorage.removeItem(checkoutDraftKey); } catch { /* Remove legacy persistent draft where possible. */ }
}

function readCheckoutDraft(): { customer: Customer; shipping: Shipping; couponCode: string } {
  const empty = emptyCheckoutDraft();
  try { localStorage.removeItem(checkoutDraftKey); } catch { /* Remove obsolete persistent PII. */ }
  try {
    const saved = JSON.parse(sessionStorage.getItem(checkoutDraftKey) || "null");
    if (!saved || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      clearCheckoutDraft();
      return empty;
    }
    const { recipient_code: _ignored, ...safeShipping } = saved.shipping || {};
    return {
      customer: { ...empty.customer, ...saved.customer, recipient_code: "" },
      shipping: { ...empty.shipping, ...safeShipping },
      couponCode: typeof saved.couponCode === "string" ? saved.couponCode : ""
    };
  } catch { clearCheckoutDraft(); return empty; }
}


function FirstPurchaseNotice() {
  return <div className="store-welcome-notice">
    <Tag size={16} aria-hidden="true"/>
    <p><strong>Benefício de primeira compra</strong><span>Consulte a oferta vigente com CPF e WhatsApp em Minha conta.</span></p>
    <a href="/minha-conta">Consultar meu benefício <ArrowRight size={14} aria-hidden="true"/></a>
  </div>;
}
export default function Storefront() {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [giftMissions, setGiftMissions] = useState<GiftMission[]>([]);
  useEffect(() => {
    let mounted = true;
    supabase?.rpc("violetta_cart_gifts").then(({ data }) => {
      if (mounted && data) setGiftMissions(data);
    });
    return () => { mounted = false; };
  }, []);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas");
  const [typeFilter, setTypeFilter] = useState("todos");
  const [sort, setSort] = useState("relevancia");
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const cartDialogRef = useStoreDialog(cartOpen, () => setCartOpen(false));
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  const [storefrontSettings, setStorefrontSettings] = useState<StorefrontSettings | null>(null);
  const [bannerIndex,setBannerIndex]=useState(0);
  const [bannerPaused,setBannerPaused]=useState(false);
  const [bannerHovered,setBannerHovered]=useState(false);
  const [bannerFocused,setBannerFocused]=useState(false);
  const [reducedMotion,setReducedMotion]=useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);
  const bannerTouchStart=useRef<number|null>(null);
  const layout=storefrontSettings?.layout_config;
  const activeBanners=(Array.isArray(layout?.banners)?layout.banners:[]).filter(b=>b.enabled&&/^https:\/\//.test(b.url));
  const bannerMode=layout?.banner_mode||"auto";
  const bannerInterval=Math.min(30,Math.max(1,Math.round(Number(layout?.banner_interval_seconds)||6)));
  const fixedIndex=activeBanners.findIndex(b=>b.id===layout?.fixed_banner_id);
  const currentIndex=bannerIndex%Math.max(activeBanners.length,1);
  const currentBanner=activeBanners[currentIndex];
  const advanceBanner=(step:number)=>setBannerIndex(i=>(i+step+activeBanners.length)%activeBanners.length);
  useEffect(()=>{
    if(bannerMode!=="auto"||activeBanners.length<2||bannerPaused||bannerHovered||bannerFocused||reducedMotion)return;
    const timer=window.setInterval(()=>setBannerIndex(i=>(i+1)%activeBanners.length),bannerInterval*1000);
    return()=>window.clearInterval(timer);
  },[bannerMode,bannerInterval,activeBanners.length,bannerPaused,bannerHovered,bannerFocused,reducedMotion]);
  useEffect(()=>{setBannerIndex(bannerMode==="fixed"&&fixedIndex>=0?fixedIndex:0);},[layout?.fixed_banner_id,bannerMode,activeBanners.length]);

  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogLoadError, setCatalogLoadError] = useState(false);
  const catalogRequest = useRef(0);
  const refreshPublicCatalog = async () => {
    const request = ++catalogRequest.current;
    try {
      const latest = await loadPublicCatalog();
      if (request === catalogRequest.current) {
        setProducts(latest);
        setCatalogReady(true);
        setCatalogLoadError(false);
      }
      return latest;
    } catch (error) {
      if (request === catalogRequest.current) setCatalogLoadError(true);
      console.error("Falha ao sincronizar catálogo público", error);
    }
  };

  const retryCatalog = () => {
    setCatalogLoadError(false);
    void refreshPublicCatalog();
  };

  const refreshStorefrontSettings = async (): Promise<StorefrontSettings | null> => {
    if (!supabase) {
      console.error("Cliente Supabase indisponível ao carregar configurações da vitrine.");
      return null;
    }
    const { data, error } = await supabase.from("storefront_settings")
      .select("hero_title,hero_subtitle,hero_image_url,hero_cta,featured_title,featured_enabled,latest_enabled,category_enabled,collection_enabled,collection_title,collection_subtitle,collection_image_url,collection_cta,shipping_palmas_enabled,shipping_palmas_min_subtotal,shipping_palmas_free_above,shipping_palmas_pickup_enabled,shipping_origin_postal_code,shipping_origin_draft_street,shipping_origin_draft_number,shipping_origin_draft_neighborhood,shipping_origin_draft_city,shipping_origin_draft_state,shipping_palmas_distance_rules,top_banner_enabled,top_banner_text,top_banner_message,top_banner_cta,top_banner_cta_url,layout_config")
      .eq("store_slug","violetta")
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error("Falha ao sincronizar configurações da vitrine", error);
      return null;
    }
    if (data) {
      const settings = data as StorefrontSettings;
      setStorefrontSettings(settings);
      return settings;
    }
    console.error("Nenhuma configuração pública encontrada para a loja Violetta.");
    return null;
  };

  useEffect(() => {
    void refreshStorefrontSettings();
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;

    // Sincronização em tempo real: qualquer alteração feita no painel em
    // public_products ou storefront_settings atualiza a vitrine aberta.
    const catalogChannel = client
      .channel("violetta-public-catalog")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "public_products", filter: "store_slug=eq.violetta" },
        () => { void refreshPublicCatalog(); },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") console.info("[Violetta] Catálogo em tempo real conectado.");
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.warn("[Violetta] Realtime do catálogo indisponível; o fallback periódico continuará ativo.");
      });

    const settingsChannel = client
      .channel("violetta-storefront-settings")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "storefront_settings", filter: "store_slug=eq.violetta" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE" || payload.eventType === "DELETE") {
            void refreshStorefrontSettings();
          }
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") console.info("[Violetta] Configurações em tempo real conectadas.");
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.warn("[Violetta] Realtime das configurações indisponível; o fallback periódico continuará ativo.");
      });

    // Fallback: se uma conexão WebSocket cair, a loja ainda se sincroniza
    // automaticamente sem depender de o cliente apertar F5.
    const fallbackTimer = window.setInterval(() => {
      void refreshPublicCatalog();
      void refreshStorefrontSettings();
    }, 120000);

    return () => {
      window.clearInterval(fallbackTimer);
      void client.removeChannel(catalogChannel);
      void client.removeChannel(settingsChannel);
    };
  }, []);

  const [checkoutDraft, setCheckoutDraft] = useState(readCheckoutDraft);
  const returnParams = new URLSearchParams(window.location.search);
  const returnedOrder = returnParams.get("order");
  const [view, setView] = useState<"store" | "checkout" | "success" | "product" | "account">(
    window.location.pathname.includes("/checkout") ? "checkout" : window.location.pathname.includes("/pedido") ? "success" : window.location.pathname.includes("/produto/") ? "product" : window.location.pathname.includes("/minha-conta") ? "account" : "store"
  );
  useEffect(() => {
    // Conta acessos à vitrine e aos produtos; não contabiliza páginas de conta ou checkout.
    if (view === "store" || view === "product") {
      void recordViolettaPageView();
      void recordViolettaFunnel("visit");
    }
  }, [view]);

  const [order, setOrder] = useState<{ order_number: string; total_amount: number; created_at?: string; payment_status?: string; payment_url?: string; status?: string; shipment?: { carrier?: string | null; service?: string | null; tracking_code?: string | null; tracking_url?: string | null; shipping_status?: string | null } | null; items?: Array<{ id:string; product_id:number; product_name:string; quantity:number; unit_price:number; total_price:number }>; reviews?: Array<{ order_item_id:string; status:string }> } | null>(
    returnedOrder ? { order_number: returnedOrder, total_amount: 0, payment_status: returnParams.get("status") || "success" } : null
  );
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [redirectingToPayment, setRedirectingToPayment] = useState(false);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [customerUser, setCustomerUser] = useState<SupabaseUser | null>(null);
  const [customerAuthResolved, setCustomerAuthResolved] = useState(!customerSupabase);
  const { items: savedCart, edit: setCart, removePurchased, ready: cartReady, error: cartSyncError, refresh: refreshCart, isWriting: cartUpdating } =
    useCustomerCart(customerUser?.id, customerAuthResolved);
  const cart = useMemo(() => {
    const catalog = new Map(products.map(product => [String(product.id), product]));
    return savedCart.map(item => {
      const product = catalog.get(String(item.id));
      return product ? { ...item, ...product, quantity: item.quantity } : { ...item, stock: catalogReady ? 0 : undefined, isPublished: catalogReady ? false : undefined };
    });
  }, [savedCart, products, catalogReady]);
  const customerSignedIn = Boolean(customerUser);
  const customerName = String(customerUser?.user_metadata?.full_name || "").trim();
  const [hasMadeFirstPurchase, setHasMadeFirstPurchase] = useState(() => localStorage.getItem("violetta-first-purchase-made") === "true");
  const [firstPurchaseCheckComplete, setFirstPurchaseCheckComplete] = useState(false);
  const [googleReturnToCheckout] = useState(() => {
    if(!window.location.pathname.startsWith("/minha-conta"))return false;
    try{const resume=sessionStorage.getItem("violetta-google-return-checkout")==="1";sessionStorage.removeItem("violetta-google-return-checkout");return resume;}catch{return false;}
  });
  const returnToCheckoutRef = useRef(googleReturnToCheckout);
  const checkoutIdempotencyKey = useRef<string | null>(null);
  const checkoutReservation = useRef<{ fingerprint: string; expiresAt: number; account?: string } | null>(null);
  const checkoutFingerprint = cartFingerprint(cart);
  const reservedCheckout = checkoutReservation.current;
  const ownsCurrentReservation = reservedCheckout?.account === customerUser?.id &&
    reservedCheckout?.fingerprint === checkoutFingerprint && reservedCheckout.expiresAt > Date.now();
  const cartHasStockIssue = cart.some(item => cartStockNotice(item));
  const checkoutBlocked = !cartReady || !catalogReady || (cartHasStockIssue && !ownsCurrentReservation);
  const productSlug = decodeURIComponent(window.location.pathname.split("/produto/")[1] || "");
  const selectedProduct = view === "product" ? products.find(product => (product.slug || String(product.id)) === productSlug || String(product.id) === productSlug) : null;
  useEffect(()=>{if(view==="product"&&selectedProduct)void recordViolettaFunnel("product",selectedProduct.id);},[view,selectedProduct?.id]);
  useEffect(()=>{if((view==="store"||view==="product"||view==="checkout")&&cartReady&&cart.length>0){void recordViolettaFunnel("cart");if(view==="checkout")void recordViolettaFunnel("checkout");}},[view,cartReady,cart.length]);

  useEffect(() => {
    void refreshPublicCatalog();
  }, []);

  useEffect(() => {
    if (!customerSupabase) return;
    const { data: { subscription } } = customerSupabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") { clearCheckoutDraft(); setCheckoutDraft(emptyCheckoutDraft()); }
      setCustomerUser(session?.user ?? null);
      setCustomerAuthResolved(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const syncViewWithUrl = () => {
      const pathname = window.location.pathname;
      setView(pathname.includes("/checkout") ? "checkout" : pathname.includes("/pedido") ? "success" : pathname.includes("/produto/") ? "product" : pathname.includes("/minha-conta") ? "account" : "store");
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("popstate", syncViewWithUrl);
    return () => window.removeEventListener("popstate", syncViewWithUrl);
  }, []);

  useEffect(() => {
    if (view === "product" && !catalogReady && !selectedProduct) return;
    const title = view === "checkout"
      ? "Finalizar pedido · Violetta"
      : view === "product" && selectedProduct
        ? selectedProduct.name + " · Violetta"
        : view === "success"
          ? "Acompanhamento do pedido · Violetta"
          : "Violetta Joias e Semijoias | Prata 925 em Palmas";
    const description = view === "product" && selectedProduct
      ? selectedProduct.name + ", " + selectedProduct.material + ", na Violetta. Veja detalhes e compre online."
      : "Compre joias em Prata 925, semijoias e acessórios da Violetta. Confira as condições de entrega em Palmas.";
    document.title = title;
    document.documentElement.lang = "pt-BR";

    const upsertMeta = (name: string, content: string, property = false) => {
      const attribute = property ? "property" : "name";
      let tag = document.head.querySelector<HTMLMetaElement>("meta[" + attribute + "=\"" + name + "\"]");
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute(attribute, name);
        document.head.appendChild(tag);
      }
      tag.content = content;
    };
    upsertMeta("description", description);
    upsertMeta("robots", view === "success" || view === "checkout" || view === "account" || (view === "product" && catalogReady && !selectedProduct) ? "noindex,nofollow" : "index,follow");
    upsertMeta("og:title", title, true);
    upsertMeta("og:description", description, true);
    upsertMeta("og:type", view === "product" && selectedProduct ? "product" : "website", true);
    const productPhoto = selectedProduct?.imageUrls?.[0] || selectedProduct?.imageUrl;
    upsertMeta("og:image", view === "product" && productPhoto ? productPhoto : "https://violetta.com.br/logo-violetta.jpeg", true);
    upsertMeta("og:locale", "pt_BR", true);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = view === "product" && selectedProduct ? "https://violetta.com.br/loja/produto/" + encodeURIComponent(selectedProduct.slug || String(selectedProduct.id)) : view === "store" ? "https://violetta.com.br/loja" : "https://violetta.com.br" + window.location.pathname.replace(/\/$/, "");
    upsertMeta("og:url", canonical.href, true);

    document.getElementById("violetta-store-schema")?.remove();
    if (view === "store" || view === "product") {
      const schema = document.createElement("script");
      schema.id = "violetta-store-schema";
      schema.type = "application/ld+json";
      schema.textContent = JSON.stringify(view === "product" && selectedProduct ? {
        "@context": "https://schema.org",
        "@type": "Product",
        name: selectedProduct.name,
        description: selectedProduct.description || description,
        category: selectedProduct.category,
        material: selectedProduct.material,
        image: (selectedProduct.imageUrls?.length ? selectedProduct.imageUrls : (selectedProduct.imageUrl ? [selectedProduct.imageUrl] : undefined)),
        offers: { "@type": "Offer", priceCurrency: "BRL", price: selectedProduct.price.toFixed(2), availability: Number(selectedProduct.stock ?? 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" }
      } : {
        "@context": "https://schema.org",
        "@type": "Store",
        name: "Violetta",
        url: "https://violetta.com.br/loja",
        description
      });
      document.head.appendChild(schema);
    }
  }, [view, selectedProduct?.id, selectedProduct?.slug, selectedProduct?.name, selectedProduct?.material, selectedProduct?.description, selectedProduct?.price, selectedProduct?.stock, selectedProduct?.imageUrl, catalogReady]);

  useEffect(() => {
    let active = true;
    const checkPreviousOrder = async () => {
      setFirstPurchaseCheckComplete(false);
      if (localStorage.getItem("violetta-first-purchase-made") === "true") {
        if (active) { setHasMadeFirstPurchase(true); setFirstPurchaseCheckComplete(true); }
        return;
      }
      const orderNumber = localStorage.getItem("kj-last-order-number");
      const token = localStorage.getItem("kj-last-order-token");
      if (!supabase || !orderNumber || !token) {
        if (active) setFirstPurchaseCheckComplete(true);
        return;
      }
      try {
        const { data } = await supabase.functions.invoke("order-status", { body: { order_number: orderNumber, token } });
        const paymentStatus = String(data?.order?.payment_status || "").toUpperCase();
        if (["PAID", "APPROVED"].includes(paymentStatus) && active) {
          localStorage.setItem("violetta-first-purchase-made", "true");
          setHasMadeFirstPurchase(true);
        }
      } catch {}
      if (active) setFirstPurchaseCheckComplete(true);
    };
    void checkPreviousOrder();
    return () => { active = false; };
  }, [customerSignedIn]);

  useEffect(() => {
    if (view !== "success" || !returnedOrder || !supabase) return;
    const token = localStorage.getItem("kj-last-order-token");
    if (!token) return;
    supabase.functions.invoke("order-status", {
      body: { order_number: returnedOrder, token },
    }).then(({ data }) => {
      if (data?.order) {
        const paymentStatus = String(data.order.payment_status || "").toUpperCase();
        if (["PAID", "APPROVED"].includes(paymentStatus)) {
          localStorage.setItem("violetta-first-purchase-made", "true");
          setHasMadeFirstPurchase(true);
        }
        setOrder({
          order_number: data.order.order_number,
          total_amount: Number(data.order.total_amount),
          created_at: data.order.created_at,
          payment_status: data.order.payment_status,
          status: data.order.status,
          shipment: data.shipment || null,
          items: data.items || [],
          reviews: data.reviews || [],
        });      }
    });
  }, [view, returnedOrder]);

  useEffect(() => {
    if (!cartOpen && view !== "checkout") return;
    const refresh = () => { if (!document.hidden) void refreshPublicCatalog(); };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [cartOpen, view]);

  useEffect(() => {
    if (view !== "checkout") return;
    try {
      sessionStorage.setItem(checkoutDraftKey, JSON.stringify({
        expiresAt: Date.now() + checkoutDraftTtlMs,
        couponCode: checkoutDraft.couponCode,
        customer: { ...checkoutDraft.customer, recipient_code: undefined },
        shipping: { ...checkoutDraft.shipping, recipient_code: undefined },
      }));
    } catch { /* In-memory draft stays available when storage is blocked. */ }
  }, [checkoutDraft, view]);

  const availableCategories = useMemo(() => ["Todas", ...["Prata 925", ...categories].filter(item => products.some(product => matchesCatalogCategory(product, item)))], [products]);
  const availableProductTypes = useMemo(
    () => productTypeDefinitions.filter(type => products.some(product => getProductType(product) === type.key)),
    [products],
  );

  const filtered = useMemo(() => {
    const matchingProducts = products.filter((product) => {
      const matchesCategory = matchesCatalogCategory(product, category);
      const matchesType = typeFilter === "todos" || getProductType(product) === typeFilter;
      const text = normalizeCatalogText(`${product.name} ${product.material} ${product.category}`);
      return matchesCategory && matchesType && text.includes(normalizeCatalogText(query.trim()));
    });

    // “Relevância” preserva a ordem já definida pelo catálogo público.
    if (sort === "relevancia") return matchingProducts;

    const sortedProducts = [...matchingProducts];
    const numericValue = (value: number | undefined) => Number.isFinite(Number(value)) ? Number(value) : 0;
    const tieBreak = (a: CatalogProduct, b: CatalogProduct) =>
      numericValue(a.sortOrder) - numericValue(b.sortOrder) || String(a.name).localeCompare(String(b.name), "pt-BR");

    sortedProducts.sort((a, b) => {
      if (sort === "novidades") {
        return (Number(Boolean(b.isNew)) - Number(Boolean(a.isNew))) || tieBreak(a, b);
      }
      if (sort === "menor-preco") {
        return numericValue(a.price) - numericValue(b.price) || tieBreak(a, b);
      }
      if (sort === "maior-preco") {
        return numericValue(b.price) - numericValue(a.price) || tieBreak(a, b);
      }
      if (sort === "estoque") {
        return numericValue(b.stock) - numericValue(a.stock) || tieBreak(a, b);
      }
      return 0;
    });
    return sortedProducts;
  }, [category, products, query, sort, typeFilter]);

  const topSoldQuantity = Math.max(0, ...products.map(product => product.soldQuantity ?? 0));
  // Na fase inicial, evite repetir as mesmas peças em várias vitrines da página inicial.
  const launches = [...products].filter(product => product.isNew).sort((a,b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).slice(0, 8);
  const launchIds = new Set(launches.map(product => String(product.id)));
  const bestSellers = [...products].filter(product => !launchIds.has(String(product.id)) && (product.isBestSeller || (product.soldQuantity ?? 0) > 0)).sort((a,b) => (b.soldQuantity ?? 0) - (a.soldQuantity ?? 0)).slice(0, 8);
  const bestSellerIds = new Set(bestSellers.map(product => String(product.id)));
  const featured = products.filter(product => product.featured && !launchIds.has(String(product.id)) && !bestSellerIds.has(String(product.id))).sort((a,b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).slice(0, 4);
  const featuredIds = new Set((bestSellers.length ? [] : featured).map(product => String(product.id)));
  const gifts = [...products].filter(product => /presente|kit|mix|conjunto/i.test(product.name) && !launchIds.has(String(product.id)) && !bestSellerIds.has(String(product.id)) && !featuredIds.has(String(product.id))).slice(0, 8);
  const giftProducts = gifts;
  const giftIds = new Set(giftProducts.map(product => String(product.id)));
  const usedHomeProductIds = new Set([...Array.from(launchIds), ...Array.from(bestSellerIds), ...Array.from(featuredIds), ...Array.from(giftIds)]);
  const latest = [...products].filter(product => !usedHomeProductIds.has(String(product.id))).sort((a,b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).slice(0, 8);
  const categoryIcons: Record<string, string> = { "Prata 925": "✦", "Joias": "✧", "Semi-joias": "◇", "Acessórios": "◌" };
  const categoryCards = availableCategories.slice(1).map(name => ({
    name, label: name, icon: categoryIcons[name],
    imageUrl: products.find(product => matchesCatalogCategory(product, name) && product.imageUrl)?.imageUrl,
  }));
  const showCategories = (storefrontSettings?.category_enabled ?? true) && categoryCards.length > 0;
  const freeShippingThreshold = Number(storefrontSettings?.shipping_palmas_free_above);
  const quickSubcategories = Array.isArray(storefrontSettings?.quick_categories) && storefrontSettings.quick_categories.length ? storefrontSettings.quick_categories : ["Anéis", "Brincos", "Colares", "Pulseiras", "Conjuntos", "Presentes"];
  const homeSectionOrder = Array.isArray(storefrontSettings?.home_section_order) && storefrontSettings.home_section_order.length ? storefrontSettings.home_section_order : ["launches", "quick_categories", "best_sellers", "collection_banner", "latest", "gifts"];
  const sectionStyle = (key: string) => ({ order: Math.max(0, homeSectionOrder.indexOf(key)) });
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cart.reduce((sum, item) => sum + (cartStockNotice(item) && !ownsCurrentReservation ? 0 : item.price * item.quantity), 0);

  const addToCart = (product: CatalogProduct) => {
    const available = Math.min(20, Number(product.stock ?? 0));
    if (available <= 0) return toast.error("Produto indisponível", { description: product.name });
    const changed = setCart(items => {
      const current = items.find(item => String(item.id) === String(product.id));
      if (current && current.quantity >= available) {
        toast.error("Limite de estoque atingido", { description: `Há ${available} unidade(s) disponível(is).` });
        return items;
      }
      return current
        ? items.map(item => String(item.id) === String(product.id) ? { ...item, quantity: Math.min(available, item.quantity + 1) } : item)
        : [...items, { ...product, quantity: 1 }];
    });
    if (changed && !customerUser) toast.success("Produto adicionado ao carrinho", { description: product.name });
  };

  const addToCartQuantity = (product: CatalogProduct, quantity: number) => {
    const available = Math.min(20, Number(product.stock ?? 0));
    const requested = Math.max(1, Math.min(available, Math.floor(quantity || 1)));
    if (available <= 0) return toast.error("Produto indisponível", { description: product.name });
    const changed = setCart(items => {
      const current = items.find(item => String(item.id) === String(product.id));
      const nextQuantity = Math.min(available, (current?.quantity || 0) + requested);
      if (current && nextQuantity === current.quantity) {
        toast.error("Limite de estoque atingido", { description: `Há ${available} unidade(s) disponível(is).` });
        return items;
      }
      return current
        ? items.map(item => String(item.id) === String(product.id) ? { ...item, quantity: nextQuantity } : item)
        : [...items, { ...product, quantity: requested }];
    });
    if (changed && !customerUser) toast.success(requested > 1 ? `${requested} unidades adicionadas ao carrinho` : "Produto adicionado ao carrinho", { description: product.name });
  };

  const buyNowQuantity = (product: CatalogProduct, quantity: number) => {
    const available = Math.min(20, Number(product.stock ?? 0));
    const requested = Math.max(1, Math.min(available, Math.floor(quantity || 1)));
    if (available <= 0) return toast.error("Produto indisponível", { description: product.name });
    const changed = setCart(items => {
      const current = items.find(item => String(item.id) === String(product.id));
      return current
        ? items.map(item => String(item.id) === String(product.id) ? { ...item, quantity: requested } : item)
        : [...items, { ...product, quantity: requested }];
    });
    if (!changed) return;
    window.history.pushState({}, "", "/loja/checkout");
    setView("checkout");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const buyNow = (product: CatalogProduct) => buyNowQuantity(product, 1);

  const changeQty = (id: CatalogProduct["id"], delta: number) => {
    setCart(items => items.flatMap(item => {
      if (String(item.id) !== String(id)) return [item];
      const stock = products.find(product => String(product.id) === String(id))?.stock ?? 0;
      if (delta > 0 && item.quantity >= Math.min(20, stock)) return [item];
      const quantity = item.quantity + delta;
      return quantity > 0 ? [{ ...item, quantity }] : [];
    }), "delta");
  };

  const askAbout = (product: CatalogProduct) => {
    const message = customerName
      ? `Olá! Meu nome é ${customerName} e me interessei pelo produto ${product.name} (${formatMoney(product.price)}). Gostaria de saber mais detalhes.`
      : `Olá! Me interessei pelo produto ${product.name} (${formatMoney(product.price)}). Gostaria de saber mais detalhes.`;
    if (storeWhatsApp) {
      window.open(`https://wa.me/${storeWhatsApp}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    } else {
      navigator.clipboard?.writeText(message);
      toast.success("Mensagem preparada");
    }
  };

  const askAboutCart = (items: CartItem[], nameOverride?: string) => {
    const name = String(nameOverride || customerName).trim();
    const productsText = items.map(item => `${item.quantity}x ${item.name} (${formatMoney(item.price * item.quantity)})`).join(", ");
    const message = name
      ? `Olá! Meu nome é ${name} e me interessei por estes produtos: ${productsText}. Gostaria de saber mais detalhes sobre a compra.`
      : `Olá! Me interessei por estes produtos: ${productsText}. Gostaria de saber mais detalhes sobre a compra.`;
    if (storeWhatsApp) {
      window.open(`https://wa.me/${storeWhatsApp}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    } else {
      navigator.clipboard?.writeText(message);
      toast.success("Mensagem preparada");
    }
  };

  const openProduct = (product: CatalogProduct) => {
    const slug = product.slug || String(product.id);
    window.history.pushState({}, "", `/loja/produto/${encodeURIComponent(slug)}`);
    setView("product");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const removeFromCart = (id: CartItem["id"]) => setCart(items => items.filter(item => String(item.id) !== String(id)));
  const openCart = () => { void refreshCart(); setCartOpen(true); };

  const goCheckout = () => {
    if (!cart.length) return toast.error("Seu carrinho está vazio");
    if (checkoutBlocked || cartUpdating()) return toast.error("Confira os itens disponíveis antes de finalizar.");
    window.history.pushState({}, "", "/loja/checkout");
    setView("checkout");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const backToStore = () => {
    window.history.pushState({}, "", "/loja");
    setView("store");
  };

  const submitReview = async (orderItemId: string, rating: number, comment: string) => {
    if (!supabase || !order?.order_number) throw new Error("Pedido não disponível.");
    const token = localStorage.getItem("kj-last-order-token") || "";
    if (!token) throw new Error("Token de acompanhamento não encontrado.");
    const { data, error } = await supabase.functions.invoke("submit-product-review", {
      body: { order_number: order.order_number, token, order_item_id: orderItemId, rating, comment },
    });
    if (error || data?.error) throw new Error(await getFunctionErrorMessage(error, data, "Não foi possível enviar a avaliação."));
    setOrder(current => current ? { ...current, reviews: [...(current.reviews || []).filter((review:any) => review.order_item_id !== orderItemId), { order_item_id: orderItemId, status: data.review?.status || "PENDING" }] } : current);
  };

  const finishOrder = async (customer: Customer, shipping: Shipping, couponCode = "") => {
    if (!customerSupabase) {
      toast.error("A loja ainda não está conectada ao Supabase.");
      return;
    }
    if (!cartReady || !cart.length || cartUpdating()) {
      toast.error("Aguarde a atualização do carrinho.");
      return;
    }
    const previous = checkoutReservation.current;
    const account = customerUser?.id;
    if (account) {
      const current = await refreshCart();
      if (!current || cartFingerprint(current) !== checkoutFingerprint) {
        toast.error("O carrinho foi atualizado. Confira os itens antes de finalizar.");
        return;
      }
    }
    if (previous && previous.expiresAt > Date.now() && previous.account === account && previous.fingerprint !== checkoutFingerprint) {
      toast.error("Já existe um pedido reservado deste carrinho. Restaure os itens originais ou aguarde o fim da reserva.");
      return;
    }
    if (!ownsCurrentReservation) {
      if (previous) checkoutIdempotencyKey.current = null;
      const latest = await refreshPublicCatalog();
      if (!latest) { toast.error("Não foi possível confirmar o estoque. Tente novamente."); return; }
      const inventory = new Map(latest.map(product => [String(product.id), Number(product.stock ?? 0)]));
      if (cart.some(item => (inventory.get(String(item.id)) ?? 0) < item.quantity)) {
        toast.error("O estoque mudou. Confira os itens sinalizados no carrinho.");
        return;
      }
    }
    const idempotencyKey = checkoutIdempotencyKey.current ?? (checkoutIdempotencyKey.current = crypto.randomUUID());
    const { data, error } = await customerSupabase.functions.invoke("create-order", {
      body: {
        customer,
        shipping: { ...shipping, recipient_code: customer.recipient_code },
        items: cart.map(item => ({ product_id: Number(item.id), quantity: item.quantity })),
        coupon_code: couponCode || undefined,
        idempotency_key: idempotencyKey,
      },
    });
    if (error || data?.error) {
      const message = await getFunctionErrorMessage(error, data, "Não foi possível criar o pedido.");
      void refreshPublicCatalog();
      toast.error("Não foi possível criar o pedido", { description: message });
      return;
    }
    if (data.status === "CANCELLED" || (data.created_at && Date.now() >= Date.parse(data.created_at) + 7200000)) {
      checkoutIdempotencyKey.current = null;
      toast.error("A reserva expirou. Confirme o carrinho para criar um novo pedido.");
      return;
    }
    const deadline = Date.parse(data.created_at) + 7200000;
    checkoutReservation.current = { fingerprint: checkoutFingerprint, expiresAt: Number.isFinite(deadline) ? deadline : Date.now() + 7200000, account };
    setOrder(data);
    void recordViolettaFunnel("order");
    localStorage.setItem("kj-last-order-email", customer.email.trim().toLowerCase());
    localStorage.setItem("kj-last-order-number", data.order_number);
    if (data.tracking_token) localStorage.setItem("kj-last-order-token", data.tracking_token);
    setRedirectingToPayment(true);
    const payment = await customerSupabase.functions.invoke("create-infinitepay-payment", { body: { order_number: data.order_number, email: customer.email, token: data.tracking_token || idempotencyKey } });
    if (payment.data?.url) {
      const removed = await removePurchased(cart);
      if (!removed) toast.error("Pedido criado. A lista do carrinho poderá levar um instante para atualizar.");
      checkoutReservation.current = null;
      setAppliedCoupon(null);
      clearCheckoutDraft();
      setCheckoutDraft(emptyCheckoutDraft());
      checkoutIdempotencyKey.current = null;
      window.location.assign(payment.data.url);
      return;
    }
    setRedirectingToPayment(false);
    if (payment.error || payment.data?.error) {
      const message = await getFunctionErrorMessage(payment.error, payment.data, "Verifique a configuração do InfinitePay no Supabase.");
      toast.error("Pedido criado, mas o pagamento não foi gerado", { description: message });
    } else {
      toast.success("Pedido criado", { description: "Você já pode acompanhar o pedido e tentar o pagamento novamente." });
    }
    // Keep the checkout visible and preserve the cart when the payment provider fails.
    // The idempotency key allows a retry without creating another order.
    setView("checkout");
  };

  const freeShippingGap = Math.max(0, Math.round(freeShippingThreshold * 100) - Math.round(subtotal * 100)) / 100;
  const cartDrawer = (cartOpen && <div className="store-cart-backdrop" onClick={() => setCartOpen(false)}><div ref={cartDialogRef} className="store-cart-drawer" role="dialog" aria-modal="true" aria-labelledby="store-cart-title" tabIndex={-1} onClick={e => e.stopPropagation()}>
      <div className="store-cart-drawer-head"><div><p className="store-kicker">SEU PEDIDO</p><h2 id="store-cart-title">Carrinho</h2></div><button type="button" onClick={() => setCartOpen(false)} aria-label="Fechar carrinho"><X size={19}/></button></div>
      {!cartReady ? <div className="store-cart-empty" role="status">
        <p>{cartSyncError ? "Não foi possível sincronizar o carrinho." : "Sincronizando carrinho…"}</p>
        {cartSyncError && <button className="store-primary-cta" type="button" onClick={() => void refreshCart()}>Tentar novamente</button>}
      </div> : cart.length ? <>
        <div className="store-cart-items">{cart.map(item => <div className="store-cart-item" key={item.id}>
          <button type="button" className="store-cart-thumb" aria-label={`Ver ${item.name}`} onClick={() => { setCartOpen(false); openProduct(item); }} style={item.imageUrl ? {backgroundImage:`url(${item.imageUrl})`} : undefined}>{!item.imageUrl && <Gem size={24}/>}</button>
          <div className="store-cart-item-copy"><button onClick={() => { setCartOpen(false); openProduct(item); }}><strong>{item.name}</strong></button><small>{item.material}</small>{!ownsCurrentReservation && cartStockNotice(item) && <p className="cart-stock-notice" role="status">{cartStockNotice(item)}</p>}<div className="store-cart-item-row"><div className="qty-controls"><button onClick={() => changeQty(item.id,-1)} aria-label="Diminuir">−</button><span>{item.quantity}</span><button onClick={() => changeQty(item.id,1)} aria-label="Aumentar" disabled={item.quantity >= Math.min(item.stock ?? 0, 20)}>+</button></div><b>{!ownsCurrentReservation && cartStockNotice(item) ? "Fora do subtotal" : formatMoney(item.price * item.quantity)}</b></div><button type="button" className="store-cart-remove" aria-label={`Remover ${item.name}`} onClick={() => removeFromCart(item.id)}>Remover</button></div>
        </div>)}</div>
        <div className="store-cart-summary"><div><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></div><small>Frete e descontos são confirmados no checkout.</small>
          {storefrontSettings?.shipping_palmas_enabled && freeShippingThreshold > 0 && <p className="store-shipping-progress">
            <Truck size={16} aria-hidden="true"/>
            <span><strong>Frete grátis em Palmas</strong><br/>{freeShippingGap > 0 ? `Faltam ${formatMoney(freeShippingGap)} no subtotal.` : "Seu subtotal atingiu o mínimo."} Confirme se o endereço é atendido no checkout.</span>
          </p>}<small><strong>Entrega em Palmas:</strong> até 11h, previsão para o mesmo dia útil; após 11h, próximo dia útil, sujeita à confirmação do pagamento.</small><CartGiftProgress missions={giftMissions} netSubtotal={subtotal - merchandiseDiscount(subtotal, appliedCoupon)} products={products} contribution={price => price - merchandiseDiscount(subtotal + price, appliedCoupon) + merchandiseDiscount(subtotal, appliedCoupon)} cartIds={new Set(cart.map(item => String(item.id)))} onAdd={addToCart} />{cartHasStockIssue && !ownsCurrentReservation && <p className="cart-stock-notice">Remova os itens indisponíveis ou ajuste as quantidades para finalizar.</p>}<button className="store-primary-cta" disabled={checkoutBlocked} onClick={() => { setCartOpen(false); goCheckout(); }}>Finalizar compra <ArrowRight size={16}/></button><button className="store-cart-whatsapp" onClick={() => askAboutCart(cart)}><MessageCircle size={14}/> Falar sobre o pedido</button><button className="store-cart-continue" onClick={() => setCartOpen(false)}>Continuar comprando</button></div>
      </> : <div className="store-cart-empty"><ShoppingBag size={30}/><h3>Seu carrinho está vazio.</h3><p>Escolha uma peça especial para começar.</p><button className="store-primary-cta" onClick={() => { setCartOpen(false); if (view !== "store") backToStore(); }}>Ver coleção <ArrowRight size={15}/></button></div>}
    </div></div>);

  if (view === "account") {
    return <CustomerAccount returnToCheckout={returnToCheckoutRef.current} onBack={() => {
      if (returnToCheckoutRef.current) {
        returnToCheckoutRef.current = false;
        window.history.pushState({}, "", "/loja/checkout");
        setView("checkout");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else backToStore();
    }} />;
  }

  if (redirectingToPayment) {
    return <div className="storefront success-page"><main className="success-card payment-redirect-card" role="status" aria-live="polite"><div className="success-icon"><CreditCard size={30}/></div><p className="store-kicker">PAGAMENTO SEGURO</p><h1>Redirecionando para o InfinitePay…</h1><p>Seu pedido já foi registrado e estamos abrindo o ambiente seguro para você concluir o pagamento.</p><div className="payment-redirect-loader" aria-hidden="true"><span/><span/><span/></div><small>Não feche esta janela. Se o InfinitePay não abrir, aguarde alguns segundos e tente novamente.</small></main></div>;
  }

  if (view === "product") {
    if (!catalogReady) return <div className="storefront success-page">
      <main className="success-card" aria-busy={!catalogLoadError}>
        {catalogLoadError
          ? <><h1>Não foi possível carregar esta peça.</h1><button className="store-primary-cta" onClick={retryCatalog}>Tentar novamente</button></>
          : <h1 role="status">Carregando a peça…</h1>}
        <button className="store-text-link" onClick={backToStore}>Voltar para a loja <ArrowRight size={15}/></button>
      </main>
    </div>;
    if (!selectedProduct) return <div className="storefront success-page"><main className="success-card"><p className="store-kicker">PEÇA NÃO ENCONTRADA</p><h1>Essa peça não está disponível.</h1><button className="store-primary-cta" onClick={backToStore}>Voltar para a loja <ArrowRight size={16}/></button></main></div>;
    return <ProductDetail key={String(selectedProduct.id)} product={selectedProduct} relatedProducts={[...products.filter(product => String(product.id) !== String(selectedProduct.id) && product.category === selectedProduct.category), ...products.filter(product => String(product.id) !== String(selectedProduct.id) && product.category !== selectedProduct.category)].slice(0, 4)} onBack={backToStore} onAdd={(quantity) => addToCartQuantity(selectedProduct, quantity)} onBuyNow={(quantity) => buyNowQuantity(selectedProduct, quantity)} onCheckout={goCheckout} onCart={openCart} onAsk={askAbout} onRelatedOpen={openProduct} onRelatedAdd={addToCart} onRelatedBuyNow={buyNow} onRelatedAsk={askAbout} cartCount={cartCount} cartDrawer={cartDrawer} shippingSettings={storefrontSettings} />;
  }

  if (view === "checkout" && !cart.length) {
    return <div className="storefront success-page"><main className="success-card"><div className="success-icon"><ShoppingBag size={30}/></div><p className="store-kicker">SEU CARRINHO</p><h1>Seu carrinho está vazio.</h1><p>Escolha uma peça para continuar sua compra.</p><button className="store-primary-cta" onClick={backToStore}>Voltar para a loja <ArrowRight size={16}/></button></main></div>;
  }

  if (view === "checkout") {
    return <Checkout checkoutBlocked={checkoutBlocked} ownsCurrentReservation={Boolean(ownsCurrentReservation)} onRemove={removeFromCart} onCouponChange={setAppliedCoupon} giftMissions={giftMissions} products={products} onAddProduct={addToCart} customerUser={customerUser} customerAuthResolved={customerAuthResolved} cart={cart} subtotal={subtotal} draft={checkoutDraft} onDraftChange={setCheckoutDraft} onBack={backToStore} onLogin={() => { returnToCheckoutRef.current = true; window.history.pushState({}, "", "/minha-conta"); setView("account"); window.scrollTo({ top: 0, behavior: "smooth" }); }} onCpfProfile={() => {
      returnToCheckoutRef.current = true;
      window.history.pushState({}, "", "/minha-conta?aba=perfil");
      setView("account");
      window.scrollTo({ top: 0 });
    }} onFinish={finishOrder} onChangeQty={changeQty} onAskWhatsApp={askAboutCart} storefrontSettings={storefrontSettings} />;
  }

  if (view === "success" && order) {
    return <OrderSuccess order={order} onStore={backToStore} onTrack={async () => {
      if (!supabase || !order.order_number) return;
      const token = localStorage.getItem("kj-last-order-token") || "";
      if (!token) return toast.error("Token de acompanhamento não encontrado", { description: "Este pedido só pode ser consultado pelo link recebido após a compra." });
      setTrackingLoading(true);
      const { data, error } = await supabase.functions.invoke("order-status", { body: { order_number: order.order_number, token } });
      setTrackingLoading(false);
      if (error || !data?.order) return toast.error("Não foi possível consultar o pedido", { description: error?.message || data?.error || "Tente novamente." });
      setOrder({ ...order, ...data.order, shipment: data.shipment || null, items: data.items || [], reviews: data.reviews || [] });
    }} onPay={async () => {
      if (!customerSupabase || !order.order_number || paymentLoading) return;
      setPaymentLoading(true);
      const matchesStoredOrder = localStorage.getItem("kj-last-order-number") === order.order_number;
      const token = matchesStoredOrder ? localStorage.getItem("kj-last-order-token") || "" : "";
      // Keep email in the payload during the rollout for compatibility with the
      // previous Edge Function. The new endpoint does not use it to authorize.
      const email = (matchesStoredOrder ? localStorage.getItem("kj-last-order-email") : "") || customerUser?.email || "";
      if (!token && !customerUser) {
        toast.error("Não encontramos o token deste pedido", { description: "Abra o pedido no aparelho em que comprou ou entre em Minha Conta." });
        setPaymentLoading(false);
        return;
      }
      setRedirectingToPayment(true);
      const payment = await customerSupabase.functions.invoke("create-infinitepay-payment", { body: { order_number: order.order_number, email, token } });
      setPaymentLoading(false);
      if (payment.data?.url) window.location.href = payment.data.url;
      else {
        setRedirectingToPayment(false);
        const message = await getFunctionErrorMessage(payment.error, payment.data, "Verifique a configuração do InfinitePay no Supabase.");
        toast.error("Não foi possível gerar o pagamento", { description: message });
      }
    }} onReview={submitReview} paymentLoading={paymentLoading} trackingLoading={trackingLoading} />;
  }

  return <div className={`storefront violetta-theme-${layout?.decorations!==false&&["christmas","newyear","romantic"].includes(layout?.theme||"")?layout?.theme:"original"}`} style={{...(layout?.background?{"--violetta-bg":layout.background}:{}),...(layout?.primary?{"--violetta-primary":layout.primary,"--violetta-cta-text":readableTextColor(layout.primary)}:{}),fontFamily:layout?.font==="modern"?"Arial, sans-serif":layout?.font==="soft"?"Trebuchet MS, sans-serif":undefined} as React.CSSProperties}>
    <a href="#main-content" className="store-skip-link">Pular para o conteúdo</a>
    <header className="store-header">
      <a className="store-logo" href="/loja" onClick={(e) => { e.preventDefault(); backToStore(); }}>
        <img className="store-logo-image" src={logoSrc} alt="Violetta Prata 925 e Semijoias" />
        <span><strong>Violetta</strong><small>PRATA 925 · SEMIJOIAS</small></span>
      </a>
      <nav id="store-main-nav" aria-label="Navegação principal" className={menuOpen ? "store-nav open" : "store-nav"}>
        <a href="#novidades" onClick={() => setMenuOpen(false)}>Novidades</a>
        <a href="#mais-vendidos" onClick={() => setMenuOpen(false)}>Mais vendidos</a>
        {showCategories && <a href="#categorias" onClick={() => setMenuOpen(false)}>Categorias</a>}
        <a href="#presentes" onClick={() => setMenuOpen(false)}>Presentes</a>
        <a href="#contato" onClick={() => setMenuOpen(false)}>Atendimento</a>
      </nav>      <div className="store-header-actions">
        <a className="store-admin-link" href="/minha-conta" title={customerSignedIn ? "Abrir minha conta" : "Entrar ou criar uma conta"} onClick={(e) => { e.preventDefault(); window.history.pushState({}, "", "/minha-conta"); setView("account"); setMenuOpen(false); window.scrollTo({top:0,behavior:"smooth"}); }}><User size={15}/><span>{customerSignedIn ? (customerName ? `Olá, ${customerName.split(/\s+/)[0]}` : "Minha conta") : "Entrar"}</span></a>
        
        <button className="store-header-search" onClick={() => document.getElementById("colecao")?.scrollIntoView({behavior:"smooth"})} aria-label="Buscar peças"><Search size={17}/></button>
        <button className="store-cart-button" onClick={openCart} aria-haspopup="dialog" aria-expanded={cartOpen} aria-label={cartCount ? `Abrir carrinho com ${cartCount} ${cartCount === 1 ? "item" : "itens"}` : "Abrir carrinho"}><ShoppingBag size={18}/>{cartCount > 0 && <b>{cartCount > 99 ? "99+" : cartCount}</b>}</button>
        <button ref={menuButtonRef} className="store-menu-button" aria-label={menuOpen ? "Fechar menu" : "Abrir menu"} aria-expanded={menuOpen} aria-controls="store-main-nav" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
      </div>
    </header>

    {cartDrawer}
    <main id="main-content" tabIndex={-1}>
      {storefrontSettings?.top_banner_enabled && <div className="store-promo-bar"><span><Truck size={14}/> {storefrontSettings.top_banner_text}</span><b>{storefrontSettings.top_banner_message}</b>{storefrontSettings.top_banner_cta && <a href={storefrontSettings.top_banner_cta_url || "#novidades"}>{storefrontSettings.top_banner_cta} <ArrowRight size={12}/></a>}</div>}

      {customerAuthResolved && !customerSignedIn && firstPurchaseCheckComplete && !hasMadeFirstPurchase && <FirstPurchaseNotice/>}

      {layout?.decorations!==false && layout?.theme==="christmas"&&<div className="violetta-seasonal" aria-label="Decoração de Natal">✦ ✨ 🎄 Natal Encantado ✨ ✦</div>}
      {layout?.decorations!==false && layout?.theme==="newyear"&&<div className="violetta-seasonal" aria-label="Decoração de Ano-Novo">✦ ✨ Celebre um novo ano ✨ ✦</div>}
      {layout?.decorations!==false && layout?.theme==="romantic"&&<div className="violetta-seasonal" aria-label="Decoração romântica">♡ ✨ Celebre o amor ✨ ♡</div>}
      <section className="store-hero" id="inicio">
        <div className="store-hero-copy">
          <p className="store-kicker"><Sparkles size={13} /> NOVA COLEÇÃO VIOLETTA JOIAS</p>
          <h1>{storefrontSettings?.hero_title?.trim() || "Violetta Joias"}</h1>
          <p className="store-hero-text">{storefrontSettings?.hero_subtitle || "Descubra peças escolhidas para valorizar cada detalhe. Elegância, delicadeza e personalidade em uma só vitrine."}</p>
          <div className="store-hero-actions"><a className="store-primary-cta" href={launches.length ? "#lancamentos" : catalogReady && !products.length ? "#em-breve" : "#colecao"}>{catalogReady && !products.length ? "Em breve" : catalogReady ? (storefrontSettings?.hero_cta || "Comprar agora") : "Ver coleção"} <ArrowRight size={16} /></a>{showCategories && <a className="store-text-link" href="#categorias">Ver categorias</a>}</div>
        </div>
        <div className="store-hero-art" onMouseEnter={()=>{setBannerHovered(true);if(bannerMode==="hover"&&!reducedMotion&&activeBanners.length>1)advanceBanner(1);}} onMouseLeave={()=>setBannerHovered(false)} onFocusCapture={()=>setBannerFocused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setBannerFocused(false);}} onTouchStart={e=>{bannerTouchStart.current=e.touches[0]?.clientX??null;}} onTouchEnd={e=>{if(bannerTouchStart.current===null||activeBanners.length<2)return;const delta=e.changedTouches[0].clientX-bannerTouchStart.current;bannerTouchStart.current=null;if(Math.abs(delta)>45)advanceBanner(delta<0?1:-1);}} style={currentBanner ? undefined : storefrontSettings?.hero_image_url ? { backgroundImage: `linear-gradient(90deg, #332e2a22, transparent), url(${storefrontSettings.hero_image_url})` } : (latest[0]?.imageUrl || launches[0]?.imageUrl) ? { backgroundImage: `linear-gradient(90deg, #332e2a22, transparent), url(${latest[0]?.imageUrl || launches[0]?.imageUrl})` } : undefined}>
          {currentBanner&&<picture className="violetta-banner-picture">{currentBanner.mobile_url&&<source media="(max-width: 700px)" srcSet={currentBanner.mobile_url}/>}<img src={currentBanner.url} alt={currentBanner.title||"Banner da Violetta"} loading="eager" fetchPriority="high"/></picture>}
          {!currentBanner && !storefrontSettings?.hero_image_url && !latest[0]?.imageUrl && <><div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-gem"><Gem size={82} strokeWidth={1} /></div></>}
          {currentBanner && activeBanners.length>1 && <>
           {layout?.banner_arrows!==false&&<div style={{position:"absolute",inset:"50% 10px auto",transform:"translateY(-50%)",zIndex:4,display:"flex",justifyContent:"space-between",pointerEvents:"none"}}>
             <button type="button" aria-label="Banner anterior" onClick={()=>advanceBanner(-1)} style={{pointerEvents:"auto",border:0,borderRadius:"50%",background:"rgba(255,255,255,.88)",color:"#40332e",width:44,height:44,cursor:"pointer"}}><ArrowLeft size={19}/></button>
             <button type="button" aria-label="Próximo banner" onClick={()=>advanceBanner(1)} style={{pointerEvents:"auto",border:0,borderRadius:"50%",background:"rgba(255,255,255,.88)",color:"#40332e",width:44,height:44,cursor:"pointer"}}><ArrowRight size={19}/></button>
           </div>}
           <div className="violetta-banner-controls" role="group" aria-label="Escolher banner">{bannerMode==="auto"&&!reducedMotion&&<button type="button" className="banner-pause" aria-label={bannerPaused?"Retomar passagem automática dos banners":"Pausar passagem automática dos banners"} onClick={()=>setBannerPaused(value=>!value)}>{bannerPaused?"▶":"Ⅱ"}</button>}{activeBanners.map((b,i)=><button type="button" key={b.id} className={i===currentIndex?"selected":""} aria-label={`Banner ${i+1}: ${b.title || "Coleção Violetta"}`} aria-current={i===currentIndex?"true":undefined} onClick={()=>setBannerIndex(i)}/>)}</div>
          </>}
          <span className="hero-stamp"><Heart size={18} strokeWidth={1.5} /><strong>Violetta</strong><b>PRATA 925 · SEMIJOIAS</b></span>
        </div>
      </section>

      <section className="store-catalog" id="colecao" aria-busy={!catalogReady && !catalogLoadError}>
        <div className="store-section-heading catalog-heading"><div><p className="store-kicker">A COLEÇÃO</p><h2>Encontre o seu brilho.</h2><p className="catalog-intro">Explore joias, semi-joias e acessórios escolhidos para você.</p></div>{catalogReady && <span>{filtered.length} {filtered.length === 1 ? "peça" : "peças"}</span>}</div>
        {catalogReady && products.length > 0 && <div className="catalog-toolbar">
          <div className="catalog-search"><Search size={17} /><input aria-label="Buscar produtos" placeholder="Buscar uma peça..." value={query} onChange={event => setQuery(event.target.value)} /><button className="catalog-clear" onClick={() => setQuery("")} aria-label="Limpar busca" disabled={!query}><X size={14}/></button></div>
          {(query || category !== "Todas" || typeFilter !== "todos") && <button className="catalog-clear-filters" onClick={() => { setQuery(""); setCategory("Todas"); setTypeFilter("todos"); }}>Limpar filtros</button>}<div className="catalog-toolbar-row"><div className="category-list">{availableCategories.map(item => <button aria-pressed={category === item} className={category === item ? "selected" : ""} key={item} onClick={() => setCategory(item)}>{item}</button>)}</div><div className="catalog-toolbar-actions"><label className="catalog-sort">Ordenar<select value={sort} onChange={event => setSort(event.target.value)}><option value="relevancia">Relevância</option><option value="novidades">Novidades</option><option value="menor-preco">Menor preço</option><option value="maior-preco">Maior preço</option><option value="estoque">Disponibilidade</option></select></label><span className="catalog-result-count" role="status" aria-live="polite" aria-atomic="true">{filtered.length} {filtered.length === 1 ? "peça encontrada" : "peças encontradas"}</span></div></div><div className="catalog-type-filter" role="group" aria-label="Filtrar por tipo de peça"><span>Tipo de peça</span><div className="category-list"><button aria-pressed={typeFilter === "todos"} className={typeFilter === "todos" ? "selected" : ""} onClick={() => setTypeFilter("todos")}>Todos</button>{availableProductTypes.map(type => <button aria-pressed={typeFilter === type.key} className={typeFilter === type.key ? "selected" : ""} key={type.key} onClick={() => setTypeFilter(type.key)}>{type.label}</button>)}</div></div>
        </div>}
        {!catalogReady ? (catalogLoadError
          ? <div className="empty-catalog"><h3>Não foi possível carregar as peças.</h3><p>Tente novamente para ver a coleção.</p><button type="button" onClick={retryCatalog}>Tentar novamente</button></div>
          : <div className="empty-catalog" role="status"><Sparkles size={28} aria-hidden="true"/><p>Carregando a coleção…</p></div>)
        : filtered.length ? <div className="store-product-grid">{filtered.map(product => <ProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={buyNow} onAsk={askAbout} onOpen={openProduct} />)}</div> : products.length ? <div className="empty-catalog"><Gem size={28} /><h3>Nenhuma peça encontrada.</h3><p>Tente outro termo ou volte para todas as categorias.</p><button onClick={() => { setQuery(""); setCategory("Todas"); setTypeFilter("todos"); }}>Limpar busca</button></div> : <div className="empty-catalog"><Sparkles size={28} /><h3>Em breve, novidades da Violetta.</h3><p>O catálogo está sendo preparado com carinho. Em breve teremos novas peças para você.</p></div>}
      </section>

      <section className="store-values" id="essencia">
        <div><span>01</span><strong>Curadoria especial</strong><p>Peças selecionadas para combinar com diferentes estilos e momentos.</p></div>
        <div><span>02</span><strong>Compra segura</strong><p>Finalize seu pedido online com pagamento processado pelo InfinitePay.</p></div>
        <div><span>03</span><strong>Atendimento próximo</strong><p>Fale diretamente com a nossa equipe sempre que precisar.</p></div><div><span>04</span><strong>Entrega acompanhada</strong><p>Após o envio, você recebe o código para acompanhar seu pedido.</p></div>
      </section>

      <section className="store-editorial">
        <div className="store-editorial-copy">
          <p className="store-kicker">A ESSÊNCIA VIOLETTA</p>
          <h2>Detalhes que transformam um look.</h2>
          <p>Escolha uma peça para marcar um momento, presentear alguém especial ou simplesmente celebrar você.</p>
          <a className="store-text-link" href="#colecao">Explorar a coleção <ArrowRight size={14}/></a>
        </div>
        <div className="store-editorial-art">
          <div className="editorial-ring"><Gem size={54} strokeWidth={1}/></div>
          <span>VIOLETTA<br/><b>ESSENCIAL</b></span>
        </div>
      </section>

      {showCategories ? (<section className="store-category-strip" id="categorias">
        <div className="store-section-heading"><div><p className="store-kicker">ENCONTRE SEU ESTILO</p><h2>Compre por categoria</h2></div></div>
        <div className="category-cards">{categoryCards.map(item => <button key={item.name} onClick={() => { setQuery(""); setTypeFilter("todos"); setCategory(item.name); document.getElementById("colecao")?.scrollIntoView({ behavior: "smooth" }); }} style={item.imageUrl ? { backgroundImage: `linear-gradient(180deg, rgba(40,32,26,.02), rgba(40,32,26,.72)), url(${item.imageUrl})` } : undefined}><span>{item.icon}</span><strong>{item.label}</strong><small>Ver peças <ArrowRight size={13} /></small></button>)}</div>
      </section>) : null}

      <div className="store-home-sections">
      {products.length ? <>
      {(storefrontSettings?.latest_enabled ?? true) && launches.length > 0 ? (<section className="store-latest" id="lancamentos" style={sectionStyle("launches")}>
        <div className="store-section-heading"><div><p className="store-kicker">COLEÇÃO EM DESTAQUE</p><h2>Lançamentos</h2></div><a href="#colecao">Ver todos <ArrowRight size={15} /></a></div>
        <div className="store-product-grid">{launches.map(product => <ProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={buyNow} onAsk={askAbout} onOpen={openProduct} isTopSeller={topSoldQuantity > 0 && (product.soldQuantity ?? 0) === topSoldQuantity} />)}</div>
      </section>) : null}

      <section className="store-quick-categories" aria-labelledby="subcategorias-title" style={sectionStyle("quick_categories")}>
        <div className="store-section-heading"><div><p className="store-kicker">NAVEGUE POR SUBCATEGORIAS</p><h2 id="subcategorias-title">Encontre sua próxima peça</h2></div></div>
        <div className="quick-category-list">{quickSubcategories.map(item => <button key={item} onClick={() => { setQuery(item); setCategory("Todas"); document.getElementById("colecao")?.scrollIntoView({ behavior: "smooth" }); }}>{item}<ArrowRight size={13} /></button>)}</div>
      </section>

      {(storefrontSettings?.featured_enabled ?? true) && (bestSellers.length > 0 || featured.length > 0) ? (<section className="store-featured" id="mais-vendidos" style={sectionStyle("best_sellers")}>
        <div className="store-section-heading"><div><p className="store-kicker">DESTAQUES VIOLETTA</p><h2>{storefrontSettings?.featured_title || "Mais vendidos"}</h2></div><a href="#colecao">Ver todos <ArrowRight size={15} /></a></div>
        <div className="featured-grid">{(bestSellers.length ? bestSellers : featured).map(product => <ProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={buyNow} onAsk={askAbout} onOpen={openProduct} featured isTopSeller={topSoldQuantity > 0 && (product.soldQuantity ?? 0) === topSoldQuantity} />)}</div>
      </section>) : null}

      {(storefrontSettings?.collection_enabled ?? true) ? (<section className="store-collection-banner" id="colecao-banner" style={{ ...sectionStyle("collection_banner"), ...(storefrontSettings?.collection_image_url ? { backgroundImage: `linear-gradient(90deg, rgba(42,36,31,.88), rgba(42,36,31,.25)), url(${storefrontSettings.collection_image_url})` } : {}) }}>
        <div className="store-collection-copy"><p className="store-kicker">COLEÇÃO VIOLETTA</p><h2>{storefrontSettings?.collection_title || "Uma coleção para guardar."}</h2><p>{storefrontSettings?.collection_subtitle || "Detalhes delicados para acompanhar você em todos os momentos."}</p><a href="#colecao" className="store-primary-cta">{storefrontSettings?.collection_cta || "Conhecer coleção"} <ArrowRight size={16}/></a></div>
        {!storefrontSettings?.collection_image_url && <div className="collection-art"><Gem size={88} strokeWidth={1}/></div>}
      </section>) : null}

      {(storefrontSettings?.latest_enabled ?? true) && latest.length > 0 ? (<section className="store-latest store-latest-after-promo" id="novidades" style={sectionStyle("latest")}>
        <div className="store-section-heading"><div><p className="store-kicker">MAIS PARA DESCOBRIR</p><h2>Explore mais peças</h2></div><a href="#colecao">Ver todos <ArrowRight size={15} /></a></div>
        <div className="store-product-grid">{latest.map(product => <ProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={buyNow} onAsk={askAbout} onOpen={openProduct} isTopSeller={topSoldQuantity > 0 && (product.soldQuantity ?? 0) === topSoldQuantity} />)}</div>
      </section>) : null}

      {giftProducts.length > 0 ? (<section className="store-gifts" id="presentes" style={sectionStyle("gifts")}>
        <div className="store-section-heading"><div><p className="store-kicker">PARA PRESENTEAR</p><h2>Escolhas especiais para presentear</h2></div><a href="#colecao">Ver opções <ArrowRight size={15} /></a></div>
        <div className="store-product-grid">{giftProducts.map(product => <ProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={buyNow} onAsk={askAbout} onOpen={openProduct} isTopSeller={false} />)}</div>
      </section>) : null}
      </> : catalogReady && <section className="store-empty-state" id="em-breve" aria-live="polite">
        <div className="store-empty-icon"><Sparkles size={27} strokeWidth={1.2} /></div>
        <p className="store-kicker">A VIOLETTA ESTÁ PREPARANDO ALGO ESPECIAL</p>
        <h2>Em breve, novidades para você.</h2>
        <p>Estamos selecionando cada detalhe da nossa próxima coleção. Volte em breve para descobrir peças feitas para marcar seus momentos.</p>
        <a className="store-text-link" href={`https://wa.me/${storeWhatsApp}`} target="_blank" rel="noreferrer">Fale com a nossa equipe <ArrowRight size={14}/></a>
      </section>}
      </div>

    </main>

    <footer className="store-footer" id="contato">
      <h2 className="store-visually-hidden">Informações e atendimento</h2>
      <div className="footer-main">
        <section className="footer-column">
          <h3>Departamentos</h3>
          <a href="#inicio">Início</a>
          <a href="#novidades">Novidades</a>
          <a href="#mais-vendidos">Mais vendidos</a>
          <a href="#colecao">Produtos</a>
          {showCategories && <a href="#categorias">Categorias</a>}
        </section>
        <section className="footer-column">
          <h3>Entre em contato</h3>
          <a href={`https://wa.me/${storeWhatsApp}`} target="_blank" rel="noreferrer">Fale com a nossa equipe</a>
          {storeInstagram ? <a href={storeInstagram} target="_blank" rel="noreferrer">Instagram Violetta</a> : null}
          <p>Atendimento próximo para ajudar você a escolher sua peça.</p>
        </section>
        <section className="footer-column footer-newsletter">
          <h3>Acompanhe as novidades</h3>
          <p>Veja lançamentos, inspirações e novidades da Violetta.</p>
          {storeInstagram ? <a className="footer-newsletter-link" href={storeInstagram} target="_blank" rel="noreferrer"><Instagram size={15}/> Seguir no Instagram</a> : <a className="footer-newsletter-link" href={`https://wa.me/${storeWhatsApp}`} target="_blank" rel="noreferrer"><MessageCircle size={15}/> Falar no WhatsApp</a>}
        </section>
      </div>
      <div className="footer-payment">
        <div className="footer-payment-group">
          <p className="footer-payment-title">Bandeiras de cartão aceitas</p>
          <div className="footer-card-brands">
            <img className="payment-mark" src="/payment-marks/visa.svg" alt="Visa" width={60} height={39} />
            <img className="payment-mark" src="/payment-marks/mc.svg" alt="Mastercard" width={60} height={39} />
            <img className="payment-mark" src="/payment-marks/elo.svg" alt="Elo" width={60} height={39} />
            <img className="payment-mark payment-mark-amex" src="/payment-marks/amex.png" alt="American Express" width={60} height={39} />
          </div>
        </div>
        <div className="footer-payment-group footer-digital-payments">
          <p className="footer-payment-title">Meios de pagamento digitais</p>
          <div className="footer-card-brands">
            <img className="payment-mark" src="/payment-marks/pix.svg" alt="Pix" width={60} height={39} />
            <img className="payment-mark" src="/payment-marks/applepay.svg" alt="Apple Pay" width={60} height={39} />
            <img className="payment-mark" src="/payment-marks/googlepay.svg" alt="Google Pay" width={60} height={39} />
          </div>
        </div>
        <small className="footer-payment-note">Pagamentos processados com segurança pela InfinitePay.</small>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Violetta Joias · Prata 925 e semijoias</span>
        <span className="footer-policy-links"><a href="/entregas.html" style={{color:"inherit",textDecoration:"underline"}}>Entregas e frete</a> · <a href="/privacidade.html" style={{color:"inherit",textDecoration:"underline"}}>Política de Privacidade</a></span>
        <span>Feito para brilhar.</span>
      </div>
    </footer>
  </div>;
}

export function ProductCard({ product, onAdd, onBuyNow, onAsk, onOpen, featured = false, isTopSeller = false }: { product: CatalogProduct; onAdd: (product: CatalogProduct) => void; onBuyNow: (product: CatalogProduct) => void; onAsk: (product: CatalogProduct) => void; onOpen: (product: CatalogProduct) => void; featured?: boolean; isTopSeller?: boolean }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [requestedSecondaryImage, setRequestedSecondaryImage] = useState<string | undefined>();
  const [loadedSecondaryImage, setLoadedSecondaryImage] = useState<string | undefined>();
  const badges = product.isBestSeller || isTopSeller ? ["MAIS VENDIDO"] : product.isNew ? ["NOVO"] : [];
  const compareAtPrice = Number(product.compareAtPrice ?? 0);
  const hasDiscount = compareAtPrice > product.price;
  const discountPercent = Number(product.discountPercent ?? (hasDiscount ? Math.round((1 - product.price / compareAtPrice) * 100) : 0));
  const maxNoInterestInstallments = interestFreeLimit(product.price);
  const pixDisplayPrice = Number(product.pixPrice || (Number(product.price) * 0.95));
  const installmentNote = `Até ${maxNoInterestInstallments}x sem juros`;
  const primaryImage = product.imageUrls?.[0] || product.imageUrl;
  const thumbnail = catalogThumbnail(primaryImage);
  const secondaryImage = product.imageUrls?.[1];
  const requestSecondaryImage = () => {
    if (secondaryImage && requestedSecondaryImage !== secondaryImage) setRequestedSecondaryImage(secondaryImage);
  };
  const productHref = `/loja/produto/${encodeURIComponent(product.slug || String(product.id))}`;
  return <article className={featured ? "store-product-card featured-card" : "store-product-card"} onClick={() => onOpen(product)}>
    <a className="store-product-art" href={productHref} onClick={event => {
      event.stopPropagation();
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onOpen(product);
    }} onMouseEnter={() => { setHovered(true); requestSecondaryImage(); }} onMouseLeave={() => setHovered(false)} onFocus={() => { setFocused(true); requestSecondaryImage(); }} onBlur={() => setFocused(false)} aria-label={`Ver ${product.name}`}>
      {primaryImage && <img className="product-image-layer product-image-primary" src={thumbnail || primaryImage} srcSet={thumbnail ? thumbnail + " 1x, " + primaryImage + " 2x" : undefined} alt={product.name} loading="lazy" decoding="async" onError={e=>{if(thumbnail&&e.currentTarget.getAttribute("src")===thumbnail){e.currentTarget.removeAttribute("srcset");e.currentTarget.src=primaryImage;}}} />}
      {secondaryImage && requestedSecondaryImage === secondaryImage && <img key={secondaryImage} className={`product-image-layer product-image-secondary${(hovered || focused) && loadedSecondaryImage === secondaryImage ? " is-visible" : ""}`} src={secondaryImage} alt="" decoding="async" onLoad={() => setLoadedSecondaryImage(secondaryImage)} />}
      {!primaryImage && <div className="product-art-glow"><Gem size={featured ? 39 : 31} strokeWidth={1.1} /></div>}
      {badges.length > 0 && <span className="product-badge">{badges[0]}</span>}
      <span className="product-category-tag">{featured ? "DESTAQUE" : product.category}</span>
      <span className="product-quick-view"><Search size={14}/> Ver detalhes</span>
    </a>
    <div className="store-product-info">
      <p className="product-material">{product.material}</p>
      <h3>{product.name}</h3>
      <div className="store-product-bottom">
        <div className="product-price-stack">
          {hasDiscount && <span className="product-compare-price">{formatMoney(compareAtPrice)}</span>}
          <strong>{formatMoney(product.price)} <small>preço da peça</small></strong>
          <span className="product-installments" title="Conforme condições do checkout no InfinitePay">{installmentNote}</span><span className="product-installments">No Pix: <b>{formatMoney(pixDisplayPrice)}</b> (5% de desconto)</span>
          {hasDiscount && <span className="product-discount">-{discountPercent}% OFF</span>}
        </div>
        
        <div className="product-actions" onClick={event => event.stopPropagation()}>
          <button className="product-buy-now" onClick={() => onBuyNow(product)} disabled={Number(product.stock ?? 0) <= 0}>{Number(product.stock ?? 0) > 0 ? "Comprar agora" : "Indisponível"}</button>
          <button className="product-add-cart" onClick={() => onAdd(product)} aria-label={`Adicionar ${product.name} ao carrinho`} title="Adicionar ao carrinho" disabled={Number(product.stock ?? 0) <= 0}>{Number(product.stock ?? 0) > 0 ? <ShoppingCart size={22} aria-hidden="true" /> : "Esgotado"}</button>
          <button className="product-interest" onClick={() => onAsk(product)} title="WhatsApp" aria-label={`Tenho interesse em ${product.name} pelo WhatsApp`}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.65 15L2 22l5.13-1.32A10 10 0 1 0 12 2Zm0 18.2a8.17 8.17 0 0 1-4.17-1.14l-.32-.19-2.91.75.77-2.82-.21-.33A8.2 8.2 0 1 1 12 20.2Zm4.52-6.13c-.25-.12-1.47-.72-1.7-.8-.22-.09-.39-.13-.55.12-.17.25-.64.8-.78.97-.14.16-.29.18-.53.06-.25-.12-1.05-.38-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.1-.5.11-.11.25-.29.37-.43.12-.14.16-.25.25-.41.08-.17.04-.31-.02-.43-.07-.12-.56-1.35-.77-1.85-.2-.48-.4-.41-.55-.42h-.47c-.16 0-.43.06-.66.31-.22.25-.86.85-.86 2.08s.89 2.41 1.02 2.58c.12.16 1.75 2.67 4.24 3.74.59.25 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.17.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29Z"/></svg></button>
        </div>
      </div>
    </div>
  </article>;
}

export function ProductDetail({ product, relatedProducts, onBack, onAdd, onBuyNow, onCheckout, onCart, onAsk, onRelatedOpen, onRelatedAdd, onRelatedBuyNow, onRelatedAsk, cartCount = 0, cartDrawer, preview = false, shippingSettings = null }: { cartCount?: number; cartDrawer?: React.ReactNode; preview?: boolean; shippingSettings?: StorefrontSettings | null; product: CatalogProduct; relatedProducts: CatalogProduct[]; onBack: () => void; onAdd: (quantity: number) => void; onBuyNow: (quantity: number) => void; onCheckout: () => void; onCart: () => void; onAsk: (product: CatalogProduct) => void; onRelatedOpen: (product: CatalogProduct) => void; onRelatedAdd: (product: CatalogProduct) => void; onRelatedBuyNow: (product: CatalogProduct) => void; onRelatedAsk: (product: CatalogProduct) => void }) {
  const available = Number(product.stock ?? 0) > 0;
  const maxQuantity = Math.max(1, Math.min(20, Number(product.stock ?? 0)));
  const gallery = Array.from(new Set([...(product.imageUrls || []), ...(product.imageUrl ? [product.imageUrl] : [])])).slice(0, 5);
  const [activeImage, setActiveImage] = useState(0);
   const [imageZoomed, setImageZoomed] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const productSize = product.size?.trim() || product.name.match(/\b\d+(?:[,.]\d+)?\s*(?:mm|cm)\b/i)?.[0];
  const adjustQuantity = (delta: number) => setQuantity(current => Math.min(maxQuantity, Math.max(1, current + delta)));
  return <div className="storefront checkout-page">
    {!preview && <a href="#main-content" className="store-skip-link">Pular para o conteúdo</a>}
    <header className="store-header"><button className="checkout-back" onClick={onBack}><ArrowLeft size={16}/> Voltar para a loja</button><a className="store-logo" href="/loja" onClick={event => { event.preventDefault(); onBack(); }}><img className="store-logo-image" src={logoSrc} alt="Violetta Prata 925 e Semijoias" /><span><strong>Violetta</strong><small>PRATA 925 · SEMIJOIAS</small></span></a><button className="store-cart-button" onClick={onCart} aria-haspopup="dialog" aria-label={cartCount ? `Abrir carrinho com ${cartCount} ${cartCount === 1 ? "item" : "itens"}` : "Abrir carrinho"}><ShoppingBag size={18}/>{cartCount > 0 && <b>{cartCount > 99 ? "99+" : cartCount}</b>}</button></header>
    {cartDrawer}
    <div className="product-detail-promo"><span>VIOLETTA JOIAS E SEMIJOIAS</span><b>Detalhes escolhidos para acompanhar seus momentos.</b></div>
    <main id={preview ? undefined : "main-content"} tabIndex={preview ? undefined : -1} className="product-detail-page">
      <div className="product-detail-image-wrap">
        <button className="product-detail-back" onClick={onBack}><ArrowLeft size={15}/> Voltar para a coleção</button>
        <div className={`product-detail-image${imageZoomed ? " is-zoomed" : ""}`}>{gallery[activeImage] ? <><img className="product-detail-main-photo" src={gallery[activeImage]} alt={`${product.name} — ${product.material || product.category}, foto ${activeImage+1}`} loading="eager" decoding="async" fetchPriority={preview ? "auto" : "high"} /><button type="button" className="product-detail-zoom-button" aria-pressed={imageZoomed} aria-label={imageZoomed ? "Reduzir foto do produto" : "Ampliar foto do produto"} onClick={()=>setImageZoomed(value=>!value)}>{imageZoomed ? "Reduzir foto" : "Ampliar foto"}</button></> : <Gem size={80} strokeWidth={1} aria-hidden="true"/>}<span className="product-detail-category">{product.category}</span></div>{gallery.length > 1 && <div className="product-detail-thumbnails" role="group" aria-label="Fotos do produto">{gallery.map((url,index)=><button type="button" key={url+index} className={activeImage===index ? "active" : ""} onClick={()=>{setActiveImage(index);setImageZoomed(false);}} aria-pressed={activeImage===index} aria-label={`Ver foto ${index+1} de ${gallery.length}`}><img src={url} alt="" loading="lazy" decoding="async" /></button>)}</div>}
      </div>
      <div className="product-detail-copy">
        <p className="store-kicker">{product.category}</p><p className="product-material">{product.material}</p><h1>{product.name}</h1>
        <strong className="product-detail-price">{formatMoney(product.price)}</strong><span className="product-installment-note">No Pix: <b>{formatMoney(Number(product.pixPrice || (Number(product.price) * 0.95)))}</b> (5% de desconto)</span><span className="product-installment-note">Até {interestFreeLimit(product.price)}x sem juros, conforme o total do pedido no InfinitePay</span><span className="product-detail-payment-note"><ShieldCheck size={14}/> Pagamento seguro pelo InfinitePay</span><span className={available ? "product-stock-note" : "product-stock-note sold-out"}>{available ? "Disponível para envio" : "Produto temporariamente esgotado"}</span>
        <div className="checkout-final-note"><Truck size={16}/><span><strong>Entrega em Palmas:</strong> {DELIVERY_POLICY_TEXT}</span></div>{product.description?.trim() && <p className="product-detail-description">{product.description}</p>}
        <div className="product-detail-meta">
          <div><Gem size={17}/><span><b>Material</b><small>{product.material}</small></span></div>
          {productSize && <div><Tag size={17}/><span><b>Medida</b><small>{productSize}</small></span></div>}
          {product.finishColor?.trim() && <div><Sparkles size={17}/><span><b>Cor ou acabamento</b><small>{product.finishColor}</small></span></div>}
          <div><Check size={17}/><span><b>Disponibilidade</b><small>{Number(product.stock ?? 0) > 0 ? "Em estoque" : "Esgotado"}</small></span></div>
        </div>
        <div className="product-detail-quantity" aria-label="Quantidade">
          <span>Quantidade</span>
          <div className="qty-controls">
            <button type="button" onClick={() => adjustQuantity(-1)} disabled={!available || quantity <= 1} aria-label="Diminuir quantidade">−</button>
            <strong>{quantity}</strong>
            <button type="button" onClick={() => adjustQuantity(1)} disabled={!available || quantity >= maxQuantity} aria-label="Aumentar quantidade">+</button>
          </div>
        </div>
        {!preview && available && <ProductShippingEstimate settings={shippingSettings} subtotal={Math.round(Number(product.price) * Math.min(quantity, maxQuantity) * 100) / 100} />}
        <div className="product-detail-actions"><div className="product-detail-buy-actions"><button className="product-detail-add" onClick={() => onAdd(quantity)} disabled={Number(product.stock ?? 0) <= 0}>{Number(product.stock ?? 0) > 0 ? "Adicionar ao carrinho" : "Produto esgotado"}</button><button className="product-detail-buy-now" onClick={() => onBuyNow(quantity)} disabled={Number(product.stock ?? 0) <= 0}>{Number(product.stock ?? 0) > 0 ? "Comprar agora" : "Indisponível"}</button></div><button className="product-detail-whatsapp" onClick={() => onAsk(product)} disabled={!storeWhatsApp}>Tenho interesse <ArrowRight size={15}/></button></div>
        <div className="product-detail-benefits"><span><ShieldCheck size={15}/> Compra segura</span><span><Truck size={15}/> Envio calculado no checkout</span></div><button className="store-primary-cta" onClick={onCart}>Ver carrinho <ArrowRight size={16}/></button>
        <p className="product-detail-note">Pagamento online processado pelo InfinitePay. Consulte as opções de entrega no checkout.</p>
        {!preview && <a className="store-text-link" href={`https://wa.me/${storeWhatsApp}?text=${encodeURIComponent(`Olá! Gostaria de saber sobre medidas, fecho, garantia ou trocas da peça ${product.name}.`)}`} target="_blank" rel="noopener noreferrer">Dúvidas sobre a peça, garantia ou trocas? <MessageCircle size={15} aria-hidden="true"/></a>}
      </div>
    </main>
    {!preview && <ProductReviews productId={Number(product.id)} />}
    {relatedProducts.length > 0 && <section className="product-related-section"><div className="product-detail-section-heading"><div><p className="store-kicker">VOCÊ TAMBÉM PODE GOSTAR</p><h2>Produtos relacionados</h2><p>Mais peças da categoria {product.category} para completar sua escolha.</p></div><button className="store-text-link product-related-back" onClick={onBack}>Ver toda a coleção <ArrowRight size={14} /></button></div><div className="store-product-grid product-related-grid">{relatedProducts.map(related => <ProductCard key={related.id} product={related} onAdd={onRelatedAdd} onBuyNow={onRelatedBuyNow} onAsk={onRelatedAsk} onOpen={onRelatedOpen} />)}</div></section>}
  </div>;
}

function ProductReviews({ productId }: { productId: number }) {
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  useEffect(() => {
    if (!supabase || !Number.isFinite(productId)) return;
    supabase.from("product_reviews").select("id,product_id,rating,comment,display_name,created_at").eq("product_id", productId).eq("status", "PUBLISHED").order("created_at", { ascending: false }).limit(20)
      .then(({ data }) => setReviews((data || []) as ProductReview[]));
  }, [productId]);
  const average = reviews.length ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length : 0;
  return <section className="product-detail-social-proof">
    <div className="product-detail-section-heading"><div><p className="store-kicker">EXPERIÊNCIAS VIOLETTA</p><h2>Avaliações de clientes</h2><p>{reviews.length ? `${average.toFixed(1).replace(".", ",")} de 5 · ${reviews.length} avaliação${reviews.length === 1 ? "" : "s"} verificadas` : "Ainda não há avaliações publicadas para esta peça."}</p></div></div>
    {reviews.length ? <div className="product-review-grid">{reviews.map(review => <article className="product-review-card" key={review.id}><div className="product-review-stars">{[1,2,3,4,5].map(star => <Star key={star} size={15} fill={star <= Number(review.rating) ? "currentColor" : "none"} />)}</div><strong>{review.display_name}</strong><p>{review.comment || "Cliente avaliou esta peça."}</p><small>Compra verificada · {new Date(review.created_at).toLocaleDateString("pt-BR")}</small></article>)}</div> : <div className="product-review-grid"><article className="product-review-card product-review-empty"><MessageCircle size={22}/><strong>Seja a primeira a avaliar</strong><p>As avaliações são liberadas somente para clientes que receberam o pedido.</p></article></div>}
  </section>;
}

function Checkout({ checkoutBlocked, ownsCurrentReservation, onRemove, onCouponChange, giftMissions, products, onAddProduct, customerUser, customerAuthResolved, cart, subtotal, draft, onDraftChange, onBack, onLogin, onCpfProfile, onFinish, onChangeQty, onAskWhatsApp, storefrontSettings }: { checkoutBlocked: boolean; ownsCurrentReservation: boolean; onRemove: (id: CartItem["id"]) => void; onCouponChange: (coupon: AppliedCoupon | null) => void; giftMissions: GiftMission[]; products: CatalogProduct[]; onAddProduct: (product: CatalogProduct) => void; customerUser: SupabaseUser | null; customerAuthResolved: boolean; cart: CartItem[]; subtotal: number; draft: { customer: Customer; shipping: Shipping; couponCode: string }; onDraftChange: Dispatch<SetStateAction<{ customer: Customer; shipping: Shipping; couponCode: string }>>; onBack: () => void; onLogin: () => void; onCpfProfile: () => void; onFinish: (customer: Customer, shipping: Shipping, couponCode?: string) => Promise<void>; onChangeQty: (id: CatalogProduct["id"], delta: number) => void; onAskWhatsApp: (items: CartItem[], name?: string) => void; storefrontSettings: StorefrontSettings | null }) {
  const [customerDetails, setCustomer] = useState<Customer>(draft.customer);
  const cpfOwner = customerUser?.id ?? null;
  const [orderCpf, setOrderCpf] = useState<{ owner: string | null; value: string }>();
  const [cpfLookup, setCpfLookup] = useState<{ owner: string; error: boolean }>();
  const [cpfRetry, setCpfRetry] = useState(0);
  const customer = { ...customerDetails, recipient_code: orderCpf?.owner === cpfOwner ? orderCpf.value : "" };

  useEffect(() => {
    if (!customerAuthResolved || !cpfOwner || !customerSupabase) return;
    let active = true;
    customerSupabase.from("customer_tax_ids").select("cpf").eq("customer_id", cpfOwner).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      setCpfLookup({ owner: cpfOwner, error: Boolean(error) });
      if (!data?.cpf) return;
      setOrderCpf(current => current?.owner === cpfOwner ? current : { owner: cpfOwner, value: formatCPF(data.cpf) });
    });
    return () => { active = false; };
  }, [cpfOwner, customerAuthResolved, cpfRetry]);
  const [shipping, setShipping] = useState<Shipping>(draft.shipping);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [saveCheckoutAddress, setSaveCheckoutAddress] = useState(false);
  const [busy, setBusy] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const zipRequest = useRef(0);
  const [couponCode, setCouponCode] = useState(draft.couponCode || (() => { try { return localStorage.getItem("kj-first-purchase-coupon") || ""; } catch { return ""; } })());
  const [couponBusy, setCouponBusy] = useState(false);
  const [firstPurchaseBusy,setFirstPurchaseBusy]=useState(false);
  const [firstPurchaseNotice,setFirstPurchaseNotice]=useState("");
  const firstPurchaseRequested=useRef("");
  const [couponError, setCouponError] = useState("");
  const couponRequest = useRef(0);
  const [couponType, setCouponType] = useState("");
  const [couponValue, setCouponValue] = useState(0);
  const [couponDiscount, setCouponDiscount] = useState(0); const [couponApplied, setCouponApplied] = useState(false); const [couponGiftDescription, setCouponGiftDescription] = useState("");
  const [quickPurchaseOpen, setQuickPurchaseOpen] = useState(false);
  const quickPurchaseDialogRef = useStoreDialog(quickPurchaseOpen, () => setQuickPurchaseOpen(false));
  const [quickPurchaseBusy, setQuickPurchaseBusy] = useState(false);
  const [quickPurchase, setQuickPurchase] = useState({ name: draft.customer.name || "", phone: draft.customer.phone || "", address: "" });
  useEffect(() => {
    const user = customerUser;
    if (!user) {
      setSavedAddresses([]);
      return;
    }
    setCustomer(current => ({
      ...current,
      email: current.email || user.email || "",
      name: current.name || String(user.user_metadata?.full_name || ""),
      phone: current.phone || String(user.user_metadata?.phone || ""),
    }));
    const saved = Array.isArray(user.user_metadata?.saved_addresses) ? user.user_metadata.saved_addresses : [];
    setSavedAddresses(saved);
    const preferred = saved.find((address: any) => address?.is_default) || saved[0];
    if (preferred) {
      setShipping(current => {
        const hasExistingAddress = Boolean(current.postal_code || current.address || current.number || current.neighborhood || current.city);
        if (hasExistingAddress) return current;
        return {
          ...current,
          postal_code: String(preferred.postal_code || ""),
          address: String(preferred.address || ""),
          number: String(preferred.number || ""),
          complement: String(preferred.complement || ""),
          neighborhood: String(preferred.neighborhood || ""),
          city: String(preferred.city || ""),
          state: String(preferred.state || ""),
        };
      });
    }
  }, [customerUser]);
  const [quotedKm, setDistanceKmValue] = useState<number|null>(null);
  const [distanceLoading, setDistanceLoading] = useState(false);
  const [distanceRequest, setDistanceRequest] = useState(0);
  const [quotedError, setDistanceError] = useState("");
  const [quote, setServerShippingQuote] = useState<{ shipping_price: number | null; serviceable: boolean; service?: string; precision?: "lot" | "cep" | "address" } | null>(null);
  const handleCalculateShipping = async () => {
    const cep = shipping.postal_code.replace(/\D/g, "");
    if (cep.length !== 8 || !shipping.address.trim() || !shipping.number.trim() || !shipping.neighborhood.trim() || !shipping.city.trim() || !shipping.state.trim()) {
      setDistanceKmValue(null);
      setDistanceLoading(false);
      setDistanceError("Preencha CEP, endereço, número, bairro, cidade e UF antes de calcular o frete.");
      return;
    }
    if (!isPalmas) {
      setDistanceKmValue(null);
      setDistanceLoading(false);
      setDistanceError("O cálculo automático por distância está disponível para endereços em Palmas/TO. Para outras cidades, o frete será combinado com a loja.");
      return;
    }

    setDistanceKmValue(null);
    setDistanceError("");
    setDistanceLoading(true);

    try {
      const settings = storefrontSettings;
      if (!settings) {
        setDistanceError("As configurações da loja ainda estão carregando. Aguarde alguns segundos e clique em Calcular frete novamente.");
        return;
      }
      if (!settings.shipping_palmas_enabled) {
        setDistanceError("O cálculo automático de frete para Palmas está desativado nas configurações da loja. Confira a opção de entrega em Palmas no painel de gestão.");
        return;
      }
      setDistanceRequest(value => value + 1);
    } catch (error) {
      setDistanceError(error instanceof Error ? error.message : "Não foi possível iniciar o cálculo do frete. Tente novamente.");
    } finally {
      // O efeito assume o carregamento quando a consulta é iniciada.
      if (!storefrontSettings) setDistanceLoading(false);
    }
  };
  useEffect(() => { onDraftChange(v => ({ ...v, customer: customerDetails, shipping, couponCode })); }, [customerDetails, shipping, couponCode, onDraftChange]);
  const cartSignature = cart.map(item => item.id + ":" + item.quantity).sort().join("|");

  const updateCustomer = (field: keyof Customer, value: string) => {
    if (field === "recipient_code") { if (!cpfOwner) setOrderCpf({ owner: null, value }); }
    else setCustomer(current => ({ ...current, [field]: value }));
  };
  const updateShipping = (field: keyof Shipping, value: string) => setShipping(v => ({ ...v, [field]: value }));
  const chooseSavedAddress = (id: string) => {
    const address = savedAddresses.find(item => item.id === id);
    if (!address) return;
    setShipping(current => ({
      ...current,
      postal_code: String(address.postal_code || ""),
      address: String(address.address || ""),
      number: String(address.number || ""),
      complement: String(address.complement || ""),
      neighborhood: String(address.neighborhood || ""),
      city: String(address.city || ""),
      state: String(address.state || ""),
      shipping_option: undefined,
      shipping_quote_id: undefined,
    }));
    toast.success("Endereço de entrega atualizado");
  };
  const fetchZip = async (value: string) => {
    const postal_code = value.replace(/\D/g, "").slice(0, 8);
    const request = ++zipRequest.current;
    updateShipping("postal_code", postal_code);
    if (postal_code.length !== 8) { setZipLoading(false); return; }
    setZipLoading(true);
    try {
      const response = await fetch("https://viacep.com.br/ws/" + postal_code + "/json/");
      const data = await response.json();
      if (data.erro) throw new Error("CEP não encontrado");
      if (request !== zipRequest.current) return;
      setShipping(v => v.postal_code.replace(/\D/g, "") !== postal_code ? v : ({ ...v, postal_code, address: data.logradouro || v.address, neighborhood: data.bairro || v.neighborhood, city: data.localidade || v.city, state: data.uf || v.state }));
    } catch { if (request === zipRequest.current) toast.error("Não foi possível localizar o CEP"); }
    finally { if (request === zipRequest.current) setZipLoading(false); }
  };
  const isPalmas = shipping.city.trim().toLowerCase() === "palmas" && shipping.state.trim().toUpperCase() === "TO";
  const quoteKey = JSON.stringify([shipping.postal_code, shipping.address, shipping.number, shipping.neighborhood,
    shipping.city, shipping.state, storefrontSettings?.shipping_origin_postal_code, subtotal, distanceRequest, zipLoading]);
  const [resolvedQuoteKey, setResolvedQuoteKey] = useState("");
  const quoteCurrent = resolvedQuoteKey === quoteKey;
  const serverShippingQuote = quoteCurrent ? quote : null;
  const distanceKmValue = quoteCurrent ? quotedKm : null;
  const distanceError = quoteCurrent ? quotedError : "";

  useEffect(() => {
    let cancelled = false;
    const calculate = async () => {
      const cep = shipping.postal_code.replace(/\D/g, "");
      if (zipLoading || !isPalmas || cep.length !== 8 || !storefrontSettings?.shipping_palmas_enabled) {
        setDistanceKmValue(null);
        setServerShippingQuote(null);
        setDistanceError("");
        setDistanceLoading(false);
        return;
      }
      if (!shipping.address.trim() || !shipping.number.trim() || !shipping.neighborhood.trim() || !shipping.city.trim() || !shipping.state.trim()) {
        setDistanceKmValue(null);
        setServerShippingQuote(null);
        setDistanceError("");
        setDistanceLoading(false);
        return;
      }
      if (!supabase) {
        setDistanceKmValue(null);
        setServerShippingQuote(null);
        setDistanceError("Serviço de cálculo de rota indisponível no momento");
        setResolvedQuoteKey(quoteKey);
        return;
      }
      setDistanceLoading(true);
      setServerShippingQuote(null);
      setDistanceError("");
      try {
        const invokeStartedAt = Date.now();
        console.info("[Violetta frete] Iniciando cálculo de distância", { city: shipping.city, state: shipping.state, cep: cep.slice(0, 5) + "***" });
        const invokePromise = supabase.functions.invoke("calculate-shipping", {
          body: {
            subtotal,
            origin_postal_code: storefrontSettings.shipping_origin_postal_code,
            shipping: {
              postal_code: cep,
              address: shipping.address,
              number: shipping.number,
              complement: shipping.complement,
              neighborhood: shipping.neighborhood,
              city: shipping.city,
              state: shipping.state,
            },
          },
        });
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        let data: any;
        let error: any;
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error("O cálculo de frete demorou mais de 25 segundos. Confira sua conexão e tente novamente.")), 25_000);
          });
          ({ data, error } = await Promise.race([invokePromise, timeoutPromise]));
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
        console.info("[Violetta frete] Resposta do cálculo recebida", { durationMs: Date.now() - invokeStartedAt, hasError: Boolean(error), hasData: Boolean(data) });
        if (error) throw new Error(await getFunctionErrorMessage(error, data, "Não foi possível calcular a rota"));
        if (data?.error) throw new Error(data.error);
        const km = Number(data?.distance_km);
        if (!Number.isFinite(km) || km <= 0) throw new Error("O serviço de rotas retornou uma distância inválida");
        if (!cancelled) {
          setResolvedQuoteKey(quoteKey);
          setDistanceKmValue(km);
          setServerShippingQuote({ shipping_price: data.shipping_price === null ? null : Number(data.shipping_price), serviceable: data.serviceable === true, service: String(data.service || ""), precision: data.distance_precision });
        }
      } catch (error) {
        const message = await getFunctionErrorMessage(
          error,
          undefined,
          "Não foi possível calcular a rota pelas ruas. Confira o CEP e o endereço."
        );
        console.error("[Violetta frete] Falha no cálculo da distância", { message });
        if (!cancelled) {
          setDistanceKmValue(null);
          setServerShippingQuote(null);
          setResolvedQuoteKey(quoteKey);
          setDistanceError(message);
        }
      } finally {
        if (!cancelled) setDistanceLoading(false);
      }
    };
    // Aguarda o usuário terminar de editar o endereço antes de consultar a API externa.
    const debounceTimer = setTimeout(() => { void calculate(); }, 700);
    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
      // Se o endereço mudar durante a consulta, libera o botão para permitir nova tentativa.
      setDistanceLoading(false);
    };
  }, [isPalmas, shipping.postal_code, shipping.address, shipping.number, shipping.neighborhood, shipping.city, shipping.state, storefrontSettings?.shipping_palmas_enabled, storefrontSettings?.shipping_origin_postal_code, distanceRequest, subtotal, quoteKey]);
  const hasCompleteShippingAddress = shipping.postal_code.replace(/\D/g, "").length === 8 && Boolean(shipping.address.trim() && shipping.number.trim() && shipping.neighborhood.trim() && shipping.city.trim() && shipping.state.trim());
  const quotePending = hasCompleteShippingAddress && isPalmas && Boolean(storefrontSettings?.shipping_palmas_enabled) && !quoteCurrent;
  const shippingOptions: ShippingOption[] = hasCompleteShippingAddress && !zipLoading ? (isPalmas ? [
    ...(storefrontSettings?.shipping_palmas_enabled && serverShippingQuote?.serviceable && serverShippingQuote.shipping_price !== null ? [{id:"palmas-server-quote",company:"Violetta",service:serverShippingQuote.service || (serverShippingQuote.shipping_price === 0 ? "Entrega em Palmas · frete grátis" : "Entrega em Palmas · "+distanceKmValue!.toFixed(1)+" km"),price:Number(serverShippingQuote.shipping_price),delivery_time:0}] : []),
    ...((!storefrontSettings?.shipping_palmas_enabled || serverShippingQuote?.serviceable === false || Boolean(distanceError)) ? [{id:"palmas-combine",company:"Violetta",service:"Frete a combinar",price:0,delivery_time:0}] : []),
  ] : [{id:"outside-palmas",company:"Violetta",service:"Frete a combinar",price:0,delivery_time:0}]) : [];
  const shippingOption: ShippingOption | null = shippingOptions.find(option => String(option.id) === String(shipping.shipping_option?.id)) || shippingOptions[0] || null;
  const shippingPrice=shippingOption?.price||0;
  const beyondDeliveryRadius=isPalmas&&serverShippingQuote?.serviceable===false;
  const appliedCoupon = couponApplied ? { type: couponType, value: couponValue } : null;
  const productDiscount = merchandiseDiscount(subtotal, appliedCoupon);
  const shippingDiscount = couponApplied && couponType === "FREIGHT"
    ? (couponValue > 0 ? Math.min(shippingPrice, couponValue) : shippingPrice) : 0;
  const orderTotal=Math.max(0,subtotal-productDiscount+shippingPrice-shippingDiscount);
  const pickupSelected = false; // Retirada no local desativada temporariamente para a loja Violetta.
  const applyCoupon = async (notify = true) => {
    const code = couponCode.trim().toUpperCase();
    if (!code) return toast.error("Informe o código do cupom");
    if (!supabase) return toast.error("A loja ainda não está conectada ao Supabase.");
    const request = ++couponRequest.current;
    setCouponBusy(true); setCouponError("");
    try {
      const { data, error } = await (customerSupabase ?? supabase).functions.invoke("validate-coupon", { body: { code, phone: customer.phone, email: customer.email, cpf: customer.recipient_code, items: cart.map(item => ({ product_id: Number(item.id), quantity: item.quantity })), shipping_amount: shippingPrice } });
      if (error || !data?.valid) throw new Error(await getFunctionErrorMessage(error, data, "Cupom inválido"));
      if (request !== couponRequest.current) return;
      onCouponChange({ type: data.discount_type, value: Number(data.discount_value) || 0 });
      setCouponType(data.discount_type); setCouponValue(Number(data.discount_value) || 0);
      setCouponDiscount(Number(data.discount_amount) || 0); setCouponCode(data.code || code); setCouponApplied(true); setCouponGiftDescription(data.gift_description || "");
      if (notify) toast.success("Cupom aplicado", { description: data.discount_type === "GIFT" ? (data.gift_description || "Brinde de primeira compra") : data.discount_type === "FREIGHT" ? "Frete grátis" : "Desconto de " + formatMoney(Number(data.discount_amount) || 0) });
    } catch (e) {
      if (request !== couponRequest.current) return;
      onCouponChange(null);
      setCouponDiscount(0); setCouponApplied(false); setCouponGiftDescription("");
      const message = e instanceof Error ? e.message : "Cupom inválido";
      setCouponError(message);
      if (notify) toast.error("Cupom não aplicado", { description: message });
    } finally {
      if (request === couponRequest.current) setCouponBusy(false);
    }
  };
  useEffect(() => {
    if (!couponCode.trim() || !cart.length) return;
    ++couponRequest.current;
    setCouponBusy(true);
    const timer = window.setTimeout(() => { void applyCoupon(false); }, 300);
    return () => window.clearTimeout(timer);
  }, [cartSignature, shippingPrice, customer.email, customer.phone, customer.recipient_code, couponCode]);
  const claimFirstPurchase=async(silent=false)=>{
    const name=customer.name.trim();
    const phone=normalizePhone(customer.phone);
    if(name.length<2||phone.length<10||phone.length>11){
      if(!silent)toast.info("Informe seu nome e WhatsApp para liberar o cupom de primeira compra.");
      return;
    }
    if(!customerUser){if(!silent)window.location.assign("/minha-conta");return;}
    if(!supabase)return;
    setFirstPurchaseBusy(true);
    try{
      const {data,error}=await (customerSupabase??supabase).functions.invoke("customer-welcome-coupon",{body:{}});
      if(error||!data?.ready||!data?.coupon_code)throw new Error(data?.message||await getFunctionErrorMessage(error,data,"Complete seu CPF e WhatsApp em Minha conta para liberar o cupom."));
      const code=String(data.coupon_code).toUpperCase();
      localStorage.setItem("kj-first-purchase-coupon",code);
      setCouponCode(code);
      setFirstPurchaseNotice("Seu cupom de primeira compra está disponível. O desconto será validado antes de finalizar o pedido.");
      if(!silent)toast.success("Cupom de primeira compra liberado!");
    }catch(e){
      const message=e instanceof Error?e.message:"Não foi possível verificar o benefício.";
      setFirstPurchaseNotice(/exclusivo para a primeira compra/i.test(message)?"O benefício é exclusivo para quem ainda não realizou uma compra paga.":message);
      if(!silent)toast.error("Não foi possível liberar o cupom",{description:message});
    }finally{setFirstPurchaseBusy(false);}
  };
  useEffect(()=>{
    if(couponCode.trim()||firstPurchaseBusy||!cart.length)return;
    const phone=normalizePhone(customer.phone);
    const name=customer.name.trim();
    if(name.length<2||phone.length<10||phone.length>11)return;
    const identity=phone;
    if(firstPurchaseRequested.current===identity)return;
    const timer=window.setTimeout(()=>{firstPurchaseRequested.current=identity;void claimFirstPurchase(true);},1200);
    return()=>window.clearTimeout(timer);
  },[customer.name,customer.phone,couponCode,cart.length,firstPurchaseBusy]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cart.length) return toast.error("Seu carrinho está vazio");
    if (checkoutBlocked) return toast.error("Confira os itens disponíveis para finalizar.");
    if (couponCode.trim() && !couponApplied) return toast.error("Valide ou remova o cupom antes de continuar");
    if (!customer.name.trim()) return toast.error("Informe seu nome completo");
    if (!/^\S+@\S+\.\S+$/.test(customer.email.trim())) return toast.error("Informe um e-mail válido");
    const phone = normalizePhone(customer.phone);
    if (phone.length < 10 || phone.length > 11) return toast.error("Informe um WhatsApp válido com DDD");
    if (!isValidCPF(customer.recipient_code)) return toast.error("Informe um CPF válido");
    const postalCode = shipping.postal_code.replace(/\D/g, "");
    if (postalCode.length !== 8) return toast.error("Informe um CEP válido");
    if (!pickupSelected && (!shipping.address.trim() || !shipping.number.trim() || !shipping.neighborhood.trim())) return toast.error("Complete o endereço para entrega");
    if (!shipping.city.trim() || shipping.state.trim().length !== 2) return toast.error("Confira cidade e UF");
    if (zipLoading || quotePending) return toast.error("Aguarde a cotação do frete para este endereço.");
    if (!shippingOption) return toast.error("Informe sua cidade para definir a modalidade de entrega");
    setBusy(true);
    try {
      if (saveCheckoutAddress && customerUser && customerSupabase && !pickupSelected) {
        const normalized = {postal_code:postalCode,address:shipping.address.trim(),number:shipping.number.trim(),complement:shipping.complement.trim(),neighborhood:shipping.neighborhood.trim(),city:shipping.city.trim(),state:shipping.state.trim().toUpperCase()};
        const same = (a:any) => String(a.postal_code||"").replace(/\\D/g,"")===normalized.postal_code && String(a.address||"").trim().toLowerCase()===normalized.address.toLowerCase() && String(a.number||"").trim().toLowerCase()===normalized.number.toLowerCase();
        const existing = savedAddresses.find(same);
        const saved = savedAddresses.map((a:any)=>({...a,is_default:false}));
        const next = existing ? saved.map((a:any)=>a.id===existing.id?{...a,...normalized,is_default:true}:a) : [...saved,{...normalized,id:crypto.randomUUID(),label:"Casa",recipient:customer.name.trim(),is_default:true}];
        const {data,error}=await customerSupabase.auth.updateUser({data:{saved_addresses:next}});
        if(error){toast.error("Não foi possível salvar o endereço no cadastro. O pedido continuará normalmente.");}
        else {setSavedAddresses(next);toast.success("Endereço salvo como padrão na sua conta");}
      }
      await onFinish({ ...customer, name: customer.name.trim(), email: customer.email.trim().toLowerCase(), phone }, { ...shipping, postal_code: postalCode, state: shipping.state.trim().toUpperCase(), shipping_option: shippingOption }, couponApplied ? couponCode : "");
    }
    finally { setBusy(false); }
  };
  const submitQuickPurchase = (event: React.FormEvent) => {
    event.preventDefault();
    if (checkoutBlocked) return toast.error("Confira os itens disponíveis para continuar.");
    const name = quickPurchase.name.trim();
    const phone = normalizePhone(quickPurchase.phone);
    const address = quickPurchase.address.trim();
    if (name.length < 2) return toast.error("Informe seu nome completo");
    if (phone.length < 10 || phone.length > 11) return toast.error("Informe um WhatsApp válido com DDD");
    if (address.length < 8) return toast.error("Informe seu endereço completo");
    setQuickPurchaseBusy(true);
    const productsText = cart.map(item => `${item.quantity}x ${item.name} (${formatMoney(item.price * item.quantity)})`).join(", ");
    const shippingText = shippingOption?.service ? `Modalidade indicada: ${shippingOption.service}${shippingPrice > 0 ? ` (${formatMoney(shippingPrice)})` : ""}.` : "Frete a combinar.";
    const message = `Olá! Quero fazer uma compra rápida na Violetta.\n\nNome: ${name}\nWhatsApp: ${formatPhone(phone)}\nEndereço: ${address}\n\nProdutos: ${productsText}\nSubtotal: ${formatMoney(subtotal)}\n${shippingText}\n\nPodem confirmar a disponibilidade, o frete e me enviar as opções de pagamento?`;
    if (storeWhatsApp) {
      window.open(`https://wa.me/${storeWhatsApp}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      toast.success("Mensagem preparada no WhatsApp", { description: "A equipe Violetta confirmará o frete e o pagamento." });
      setQuickPurchaseOpen(false);
    } else {
      navigator.clipboard?.writeText(message);
      toast.success("Mensagem copiada", { description: "Envie a mensagem para a Violetta." });
    }
    setQuickPurchaseBusy(false);
  };
  return <div className="storefront checkout-page">
    <a href="#main-content" className="store-skip-link">Pular para o conteúdo</a>
    <header className="store-header"><button className="checkout-back" onClick={onBack}><ArrowLeft size={16}/> Voltar para a loja</button><span className="store-logo"><span className="store-logo-mark"><Gem size={19}/></span><span><strong>Violetta</strong><small>PRATA 925 · SEMIJOIAS</small></span></span><span className="checkout-secure">Checkout seguro</span></header>
    <main id="main-content" tabIndex={-1} className="checkout-layout"><form className="checkout-form" onSubmit={submit}>
      <div className="checkout-title"><div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:14}}><span className="payment-methods"><span>1. Dados</span><span>2. Entrega</span><span>3. Pagamento</span></span></div><p className="store-kicker">FINALIZAR PEDIDO</p><h1>Quase seu.</h1><p>Preencha seus dados para reservar as peças e gerar seu pedido. O endereço será usado para organizar a entrega.</p><small style={{display:"block",marginTop:8}}><span style={{color:"#c0392b"}}>*</span> Campos obrigatórios.</small>{customerAuthResolved && !customerUser && <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:14,flexWrap:"wrap",padding:"14px 16px",marginTop:18,border:"1px solid #eadde2",borderRadius:12,background:"#fffafc"}}><div style={{minWidth:200,flex:"1 1 220px"}}><strong style={{display:"block",fontSize:14,color:"#553744"}}>Já é cliente Violetta?</strong><span style={{display:"block",fontSize:13,color:"#765e68",marginTop:4}}>Entre para usar o mesmo carrinho em outros dispositivos e preencher seus dados. É opcional: você também pode comprar como visitante.</span></div><button type="button" className="shipping-quote-button" onClick={onLogin} style={{margin:0,whiteSpace:"nowrap"}}>Entrar ou criar conta</button></div>}</div><div className="checkout-final-note" style={{marginTop:12}}><CalendarDays size={16}/><span><strong>Prazo de entrega:</strong> pedidos confirmados até as 11h têm previsão de entrega no mesmo dia. Após as 11h, a previsão é para o próximo dia útil. À tarde, há atendimento, mas não realizamos entregas.</span></div>
      <section className="checkout-section"><h2><User size={17}/> Seus dados</h2><div className="checkout-grid"><label>Nome completo <span style={{color:"#c0392b"}}>*</span><input required autoComplete="name" value={customer.name} onChange={e=>updateCustomer("name",e.target.value)}/></label><label>E-mail <span style={{color:"#c0392b"}}>*</span><input required type="email" autoComplete="email" value={customer.email} onChange={e=>updateCustomer("email",e.target.value)}/></label><label>WhatsApp <span style={{color:"#c0392b"}}>*</span><input required autoComplete="tel" value={customer.phone} onChange={e=>updateCustomer("phone",formatPhone(e.target.value))}/></label>{cpfOwner ? <div>
        <strong>CPF da conta</strong>
        {customer.recipient_code ? <p>•••.•••.•••-{customer.recipient_code.slice(-2)}</p> : cpfLookup?.owner !== cpfOwner ? (
          <p role="status">Consultando CPF da conta…</p>
        ) : cpfLookup.error ? (
          <><p role="alert">Não foi possível consultar o CPF da conta.</p><button type="button" className="shipping-quote-button" onClick={() => { setCpfLookup(undefined); setCpfRetry(value => value + 1); }}>Tentar novamente</button></>
        ) : (
          <><p>Cadastre seu CPF em Minha conta para concluir a compra.</p><button type="button" className="shipping-quote-button" onClick={onCpfProfile}>Cadastrar CPF no perfil</button></>
        )}
      </div> : <label>CPF <span style={{color:"#c0392b"}}>*</span><input required inputMode="numeric" maxLength={14} autoComplete="off" value={customer.recipient_code} onChange={e=>updateCustomer("recipient_code",formatCPF(e.target.value))} placeholder="000.000.000-00"/></label>}</div></section>
      <section className="checkout-section"><h2><Truck size={17}/> Entrega</h2><div className="checkout-final-note"><Truck size={16}/><span><strong>Quando recebo?</strong> {deliveryMessage(shipping) || DELIVERY_POLICY_TEXT}</span></div>{savedAddresses.length>0&&<label style={{display:"block",marginBottom:14}}>Usar endereço salvo<select value="" onChange={e=>chooseSavedAddress(e.target.value)}><option value="">Selecionar outro endereço salvo…</option>{savedAddresses.map((address:any)=><option key={address.id} value={address.id}>{address.label||"Endereço"}{address.is_default?" (padrão)":""} — {address.address}, {address.number} · {address.city}/{address.state}</option>)}</select><small>O endereço padrão já foi preenchido. Você pode escolher outro salvo.</small></label>}<div className="checkout-grid"><label>CEP <span style={{color:"#c0392b"}}>*</span><input required inputMode="numeric" value={shipping.postal_code} onChange={e=>fetchZip(e.target.value)} placeholder="00000-000"/>{zipLoading&&<small>Consultando CEP...</small>}</label><label className="wide">Endereço <span style={{color:"#c0392b"}}>*</span><input required={!pickupSelected} value={shipping.address} onChange={e=>updateShipping("address",e.target.value)}/></label><label>{isPalmas ? "Número do lote" : "Número"} <span style={{color:"#c0392b"}}>*</span><input required={!pickupSelected} value={shipping.number} onChange={e=>updateShipping("number",e.target.value)}/></label><label>Complemento<input value={shipping.complement} onChange={e=>updateShipping("complement",e.target.value)}/></label><label>Bairro <span style={{color:"#c0392b"}}>*</span><input required={!pickupSelected} value={shipping.neighborhood} onChange={e=>updateShipping("neighborhood",e.target.value)}/></label><label>Cidade <span style={{color:"#c0392b"}}>*</span><input required value={shipping.city} onChange={e=>updateShipping("city",e.target.value)}/></label><label>UF <span style={{color:"#c0392b"}}>*</span><input required maxLength={2} value={shipping.state} onChange={e=>updateShipping("state",e.target.value.toUpperCase())}/></label></div>
        {<div className="checkout-final-note"><Truck size={16}/><span><strong>{(quotePending || distanceLoading)?"Calculando frete e distância pela rota viária…":distanceKmValue!==null?`${serverShippingQuote?.precision === "lot" ? "Distância até o lote" : serverShippingQuote?.precision === "cep" ? "Distância estimada pelo CEP" : "Distância estimada pelo endereço"}: ${distanceKmValue.toFixed(2).replace(".", ",")} km`:distanceError||"Preencha os dados do endereço e clique em Calcular frete."}</strong></span></div>}<button type="button" className="shipping-quote-button" onClick={handleCalculateShipping} disabled={distanceLoading}>{distanceLoading?"Calculando frete…":"Calcular frete"}</button>{beyondDeliveryRadius&&<div className="checkout-final-note"><Truck size={16}/><span>Este endereço está fora da área de entrega automática. O frete será combinado diretamente com a loja.</span></div>}{shippingOptions.length>0&&<div className="shipping-options">{shippingOptions.map(option=><label className={"shipping-option "+(shippingOption?.id===option.id?"selected":"")} key={String(option.id)}><input type="radio" name="shipping-option" checked={shippingOption?.id===option.id} onChange={()=>setShipping(v=>({...v,shipping_option:option}))}/><span><strong>{option.company} · {option.service}</strong><small>{option.service === "Retirada no local" ? "Retire seu pedido no endereço da Violetta, sem cobrança de frete." : isPalmas && option.service !== "Frete a combinar" ? "Frete calculado pela rota viária entre a loja e o seu endereço." : "Para este endereço, o frete será negociado separadamente com a loja."}</small></span><b>{option.service === "Frete a combinar" ? "À parte" : option.price > 0 ? formatMoney(option.price) : "Grátis"}</b></label>)}</div>}
        {!shippingOption&&!isPalmas&&<div className="checkout-final-note"><Truck size={16}/><span>Informe cidade e UF para visualizar como o frete será tratado.</span></div>}
        {customerUser && !pickupSelected && <label style={{display:"flex",alignItems:"flex-start",gap:10,marginTop:14,padding:"12px 14px",border:"1px solid #eadfe7",borderRadius:12,cursor:"pointer"}}><input type="checkbox" checked={saveCheckoutAddress} onChange={e=>setSaveCheckoutAddress(e.target.checked)} style={{width:18,height:18,flexShrink:0,marginTop:2}}/><span><strong>Salvar este endereço como padrão</strong><small style={{display:"block",marginTop:4}}>Usar automaticamente nas próximas compras. Você poderá alterar ou excluir em Minha conta.</small></span></label>}
      </section>
      <section className="checkout-section"><h2><Tag size={17}/> Cupom de desconto</h2>
      <div className="checkout-first-purchase"><strong>🎁 Consulte o benefício da sua primeira compra</strong><p>Complete seu cadastro com WhatsApp e CPF para consultar o benefício vigente da primeira compra. Confira as condições antes de finalizar.</p>
      <button type="button" className="shipping-quote-button" onClick={()=>void claimFirstPurchase()} disabled={firstPurchaseBusy||couponBusy}>{firstPurchaseBusy?"Verificando benefício...":"Liberar meu cupom de primeira compra"}</button>
      {firstPurchaseNotice&&<small role="status">{firstPurchaseNotice}</small>}<small>O cupom aparece no resumo do pedido. Ao escolher Pix na InfinitePay, os 5% são aplicados sobre o valor já com o cupom.</small></div>
      <div className="checkout-grid"><label className="wide">Código do cupom<input value={couponCode} onChange={e=>{++couponRequest.current;onCouponChange(null);setCouponBusy(false);setCouponCode(e.target.value.toUpperCase());setCouponDiscount(0);setCouponApplied(false);setCouponGiftDescription("");setCouponError("")}} placeholder="EX.: BEMVINDO10"/></label><button type="button" className="shipping-quote-button" onClick={() => void applyCoupon()} disabled={couponBusy}>{couponBusy?"Validando...":"Aplicar cupom"}</button></div>{couponError&&<small>{couponError}</small>}{couponApplied&&<small>Cupom aplicado: {couponGiftDescription || (couponDiscount>0 ? "desconto de "+formatMoney(couponDiscount) : "benefício de primeira compra")}</small>}</section>
      <section className="checkout-section"><h2><ShieldCheck size={17}/> Pagamento</h2><div className="payment-placeholder"><ShoppingBag size={18}/><div><strong>Pagamento seguro pelo InfinitePay</strong><p>Ao confirmar o pedido, você será direcionada ao InfinitePay. A modalidade e o valor do frete serão definidos conforme o endereço informado.</p><div className="payment-methods"><span>PIX</span><span>Cartão</span><span>Ambiente seguro</span></div></div></div></section>
      <div className="checkout-final-note"><ShieldCheck size={16}/><span>{shippingOption?.service === "Retirada no local" ? "Retirada no local sem cobrança de frete." : shippingOption?.service === "Frete a combinar" ? (isPalmas ? "O frete será combinado diretamente com o vendedor e pago separadamente. Ele não está incluído no pagamento desta compra." : "Para entregas fora de Palmas, o frete será combinado diretamente com o vendedor e pago separadamente.") : isPalmas&&shippingOption ? "Frete de "+formatMoney(shippingPrice)+" calculado automaticamente pela distância." : !shipping.city.trim() || !shipping.state.trim() ? "Informe o CEP, número, bairro, cidade e UF para calcular ou confirmar o frete." : "O frete será confirmado pela loja para este endereço."}</span></div>
      <button className="checkout-submit" disabled={busy||couponBusy||checkoutBlocked||!customerAuthResolved||(Boolean(cpfOwner)&&!customer.recipient_code)||!cart.length||!shippingOption}>{busy?"Criando pedido...":"Ir para o pagamento"}</button>
      <button type="button" className="checkout-whatsapp checkout-quick-purchase" onClick={() => { setQuickPurchase(v => ({ ...v, name: v.name || customer.name, phone: v.phone || customer.phone, address: v.address || [shipping.address, shipping.number && `nº ${shipping.number}`, shipping.neighborhood, shipping.city, shipping.state].filter(Boolean).join(", ") })); setQuickPurchaseOpen(true); }} disabled={!cart.length}><MessageCircle size={15}/> Comprar rápido pelo WhatsApp</button>
      <button type="button" className="checkout-whatsapp checkout-whatsapp-secondary" onClick={() => onAskWhatsApp(cart, customer.name)} disabled={!cart.length}><MessageCircle size={15}/> Apenas tirar dúvidas sobre os produtos</button>
    </form>
    <aside className="checkout-summary"><div className="checkout-summary-head"><div><p className="store-kicker">RESUMO</p><h2>Seu pedido</h2></div><span>{cart.reduce((sum,item)=>sum+item.quantity,0)} itens</span></div>{cart.map(item => {
      const stockNotice = !ownsCurrentReservation && cartStockNotice(item);
      return <div className="checkout-item" key={item.id}>
        <div className="checkout-item-thumb" style={item.imageUrl ? { backgroundImage: `url(${item.imageUrl})` } : undefined} aria-hidden="true">{!item.imageUrl && <Gem size={18}/>}</div>
        <div className="checkout-item-main">
          <strong>{item.name}</strong>
          {item.quantity > 1 && <small>{formatMoney(item.price)} por unidade</small>}
          {stockNotice && <p className="cart-stock-notice" role="status">{stockNotice}</p>}
          <div className="checkout-item-row">
            <div className="qty-controls">
              <button type="button" aria-label={`Diminuir quantidade de ${item.name}`} onClick={() => onChangeQty(item.id, -1)}>−</button>
              <span>{item.quantity}</span>
              <button type="button" aria-label={`Aumentar quantidade de ${item.name}`} onClick={() => onChangeQty(item.id, 1)} disabled={item.quantity >= Math.min(item.stock ?? 0, 20)}>+</button>
            </div>
            <b>{stockNotice ? "Fora do subtotal" : formatMoney(item.price * item.quantity)}</b>
          </div>
          <button type="button" className="checkout-item-remove" aria-label={`Remover ${item.name}`} onClick={() => onRemove(item.id)}>Remover</button>
        </div>
      </div>;
    })}<div className="checkout-total"><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></div><div className="checkout-total"><span>Frete</span><strong>{shippingOption?.service === "Frete a combinar" ? "À parte" : shippingOption ? (shippingOption.price === 0 ? "Grátis" : formatMoney(shippingOption.price)) : hasCompleteShippingAddress ? "A confirmar" : "A calcular"}</strong></div>{couponDiscount>0&&<div className="checkout-total"><span>Desconto</span><strong>- {formatMoney(couponDiscount)}</strong></div>}<div className="checkout-total grand"><span>Total antes do desconto no Pix</span><strong>{formatMoney(orderTotal)}</strong></div><CartGiftProgress missions={giftMissions} netSubtotal={subtotal - productDiscount} products={products} cartIds={new Set(cart.map(item => String(item.id)))} onAdd={onAddProduct} contribution={price => price - merchandiseDiscount(subtotal + price, appliedCoupon) + productDiscount} /><small>Até {interestFreeLimit(orderTotal)}x sem juros no cartão. A partir de {interestFreeLimit(orderTotal) + 1}x, a InfinitePay informa os juros antes de pagar.</small><p className="checkout-note">{shippingOption?.service === "Retirada no local" ? "O InfinitePay cobrará somente os produtos menos o desconto. A retirada não tem custo de frete." : shippingOption?.price ? "O InfinitePay cobrará os produtos, desconto e frete calculado para Palmas." : !hasCompleteShippingAddress ? "O frete será definido após informar o CEP e preencher o endereço completo." : "O InfinitePay cobrará somente os produtos menos o desconto. O frete, quando aplicável, será combinado e pago separadamente."}</p></aside>
    </main>
    {quickPurchaseOpen && <div className="quick-purchase-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setQuickPurchaseOpen(false); }}><div ref={quickPurchaseDialogRef} className="quick-purchase-modal" role="dialog" aria-modal="true" aria-labelledby="quick-purchase-title" tabIndex={-1}><button type="button" className="quick-purchase-close" onClick={() => setQuickPurchaseOpen(false)} aria-label="Fechar">×</button><p className="store-kicker">COMPRA MAIS RÁPIDA</p><h2 id="quick-purchase-title">Resolva pelo WhatsApp</h2><p className="quick-purchase-intro">Informe só o essencial. A equipe confirma disponibilidade, frete e envia o link ou as opções de pagamento.</p><form onSubmit={submitQuickPurchase}><label>Nome completo <span style={{color:"#c0392b"}}>*</span><input required autoComplete="name" value={quickPurchase.name} onChange={event => setQuickPurchase(v => ({ ...v, name: event.target.value }))} /></label><label>WhatsApp com DDD <span style={{color:"#c0392b"}}>*</span><input required autoComplete="tel" inputMode="tel" value={quickPurchase.phone} onChange={event => setQuickPurchase(v => ({ ...v, phone: formatPhone(event.target.value) }))} placeholder="(63) 99999-9999" /></label><label>Endereço de entrega <span style={{color:"#c0392b"}}>*</span><textarea required rows={3} value={quickPurchase.address} onChange={event => setQuickPurchase(v => ({ ...v, address: event.target.value }))} placeholder="Rua, número, bairro, cidade e UF" /></label><small className="quick-purchase-note">Não precisa informar e-mail, CPF ou preencher o checkout completo.</small><button className="quick-purchase-submit" disabled={quickPurchaseBusy || !storeWhatsApp}><MessageCircle size={16}/>{quickPurchaseBusy ? "Preparando mensagem..." : "Continuar pelo WhatsApp"}</button></form></div></div>}
  </div>;
}

function OrderSuccess({ order, onStore, onPay, onTrack, onReview, paymentLoading, trackingLoading }: { order: { order_number: string; total_amount: number; created_at?: string; payment_status?: string; status?: string; shipment?: { carrier?: string | null; service?: string | null; tracking_code?: string | null; tracking_url?: string | null; shipping_status?: string | null } | null; items?: Array<{ id:string; product_id:number; product_name:string; quantity:number; unit_price:number; total_price:number }>; reviews?: Array<{ order_item_id:string; status:string }> }; onStore: () => void; onPay: () => void; onTrack: () => void; onReview: (orderItemId: string, rating: number, comment: string) => Promise<void>; paymentLoading: boolean; trackingLoading: boolean }) {
  const steps = [["PENDING_PAYMENT","Pedido recebido"],["PAID","Pagamento confirmado"],["PROCESSING","Preparando pedido"],["READY_TO_SHIP","Pronto para envio"],["SHIPPED","Pedido enviado"],["DELIVERED","Entregue"]] as const;
  const pending = order.payment_status === "PENDING" && order.status === "PENDING_PAYMENT";
  const reservation = useReservationCountdown(order.created_at, pending);
  const terminal = order.status === "CANCELLED" || order.status === "REFUNDED";
  const statusIndex = terminal ? -1 : Math.max(0, steps.findIndex(([status]) => status === order.status));
  const paymentLabels: Record<string,string> = { PAID:"Pagamento confirmado", APPROVED:"Pagamento confirmado", PENDING:"Pagamento pendente", IN_PROCESS:"Pagamento em análise", REFUNDED:"Pagamento reembolsado", FAILED:"Pagamento recusado", REJECTED:"Pagamento recusado" };
  const statusLabels: Record<string,string> = { PENDING_PAYMENT:"Aguardando pagamento", PAID:"Em preparação", PROCESSING:"Em preparação", READY_TO_SHIP:"Pronto para envio", SHIPPED:"Enviado", DELIVERED:"Entregue", CANCELLED:"Pedido cancelado", REFUNDED:"Pedido reembolsado" };
  const [reviewDrafts, setReviewDrafts] = useState<Record<string,{rating:number;comment:string;busy:boolean}>>({});
  const copyOrder = async () => { try { await navigator.clipboard.writeText(order.order_number); toast.success("Número do pedido copiado"); } catch { toast.error("Não foi possível copiar"); } };
  const submit = async (itemId:string) => {
    const draft=reviewDrafts[itemId] || {rating:0,comment:"",busy:false};
    if(!draft.rating) return toast.error("Escolha uma nota de 1 a 5 estrelas.");
    setReviewDrafts(v=>({...v,[itemId]:{...draft,busy:true}}));
    try { await onReview(itemId,draft.rating,draft.comment); toast.success("Avaliação enviada",{description:"Ela ficará visível após a aprovação da loja."}); setReviewDrafts(v=>({...v,[itemId]:{...draft,busy:false}})); }
    catch(error){ setReviewDrafts(v=>({...v,[itemId]:{...draft,busy:false}})); toast.error("Não foi possível enviar",{description:error instanceof Error?error.message:"Tente novamente."}); }
  };
  return <div className="storefront success-page"><main className="success-card">
    <div className="success-icon">{terminal?<X size={30}/>:<Check size={30}/>}</div><p className="store-kicker">ACOMPANHAMENTO DO PEDIDO</p><h1>Pedido {order.order_number}</h1>
    <div className="success-order-actions"><button type="button" className="shipping-quote-button" onClick={copyOrder}>Copiar número do pedido</button><button type="button" className="shipping-quote-button" onClick={onTrack} disabled={trackingLoading}>{trackingLoading?"Atualizando...":"Atualizar agora"}</button></div>
    <p>{terminal?(statusLabels[order.status||""]||"Pedido encerrado."):(paymentLabels[order.payment_status||""]||"Pedido recebido. Acompanhe a atualização abaixo.")}</p>
    <div className="success-total">Total do pedido <strong>{formatMoney(Number(order.total_amount))}</strong></div>
    <div className="order-current-status"><span>Status do pedido</span><strong>{statusLabels[order.status||""]||order.status||"Recebido"}</strong><small>{paymentLabels[order.payment_status||""]||"Pagamento em processamento"}</small></div>
    {!terminal&&<div className="order-timeline">{steps.map(([status,label],index)=><div className={index<=statusIndex?"timeline-step done":"timeline-step"} key={status}><span>{index<statusIndex?"✓":index+1}</span><div><strong>{label}</strong><small>{index===statusIndex?"Status atual":index<statusIndex?"Concluído":"Aguardando"}</small></div></div>)}</div>}
    {order.shipment?.tracking_code&&<div className="shipping-tracking-card"><p className="store-kicker">RASTREAMENTO</p><h2>{order.status==="DELIVERED"?"Pedido entregue":"Seu pedido está a caminho"}</h2><p><strong>{order.shipment.carrier||"Transportadora"}</strong>{order.shipment.service?` · ${order.shipment.service}`:""}</p><div className="tracking-code"><span>Código de rastreio</span><strong>{order.shipment.tracking_code}</strong></div><button type="button" className="shipping-quote-button" onClick={async()=>{try{await navigator.clipboard.writeText(order.shipment?.tracking_code||"");toast.success("Código de rastreio copiado");}catch{toast.error("Não foi possível copiar");}}}>Copiar rastreio</button>{order.shipment.shipping_status&&<small>Status da entrega: {order.shipment.shipping_status}</small>}{order.shipment.tracking_url&&<a className="store-primary-cta" href={order.shipment.tracking_url} target="_blank" rel="noreferrer">Acompanhar entrega <ArrowRight size={16}/></a>}</div>}
    {order.status==="DELIVERED"&&order.items?.length&&<section className="order-review-section"><p className="store-kicker">COMPRA VERIFICADA</p><h2>Conte como foi sua experiência</h2><p>Você pode avaliar cada peça deste pedido. A avaliação só fica disponível depois da entrega.</p>{order.items.map(item=>{const existing=order.reviews?.find(review=>review.order_item_id===item.id);const draft=reviewDrafts[item.id]||{rating:0,comment:"",busy:false};return <article className="order-review-card" key={item.id}><strong>{item.product_name}</strong><span>{item.quantity} unidade{item.quantity===1?"":"s"}</span>{existing?<div className="review-submitted"><Check size={17}/>{existing.status==="PUBLISHED"?"Avaliação publicada.":"Avaliação enviada para aprovação."}</div>:<><div className="review-rating-picker">{[1,2,3,4,5].map(star=><button type="button" key={star} aria-label={`${star} estrela${star===1?"":"s"}`} onClick={()=>setReviewDrafts(v=>({...v,[item.id]:{...draft,rating:star}}))} disabled={draft.busy}><Star size={24} fill={star<=draft.rating?"currentColor":"none"}/></button>)}</div><textarea value={draft.comment} maxLength={1200} onChange={e=>setReviewDrafts(v=>({...v,[item.id]:{...draft,comment:e.target.value}}))} placeholder="Conte o que você achou da peça (opcional)" disabled={draft.busy}/><div className="review-form-footer"><small>{draft.comment.length}/1200</small><button type="button" className="store-primary-cta" onClick={()=>submit(item.id)} disabled={draft.busy}>{draft.busy?"Enviando...":"Enviar avaliação"}</button></div></>}</article>})}</section>}
    {reservation && <p>{reservation.expired ? "O prazo da reserva terminou." : `Tempo para pagar: ${reservation.time}`}</p>}
    {pending && !reservation?.expired && <button className="checkout-submit" onClick={onPay} disabled={paymentLoading}>{paymentLoading?"Gerando pagamento...":"Continuar para pagamento"}</button>}
    <p className="order-refresh-hint">Você pode atualizar o status sempre que quiser para conferir as novidades do pedido.</p><button className="store-primary-cta" onClick={onStore}>Voltar para a loja <ArrowRight size={16}/></button>
  </main></div>;
}
