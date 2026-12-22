import { readFile } from "node:fs/promises";
import path from "node:path";

const ORIGIN="https://violetta.com.br";
const SLUG=/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
type Product={product_id:number;slug:string|null;name:string;material:string;category:string;description:string|null;price:number;stock:number;image_url:string|null;image_urls:string[]|null};
const ESC:Record<string,string>={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
const html=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>ESC[c]||c);
const validImage=(value:unknown)=>{
  if(typeof value!=="string")return undefined;
  try{const u=new URL(value);return u.protocol==="https:"?u.href:undefined;}catch{return undefined;}
};
function simpleResponse(title:string,description:string){
 return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+html(title)+'</title></head><body><main><h1>'+html(title)+'</h1><p>'+html(description)+'</p><a href="/loja">Voltar para a loja</a></main></body></html>';
}
export function renderProduct(shell:string,product:Product){
 const slug=product.slug&&SLUG.test(product.slug)?product.slug:String(product.product_id);
 const canonical=ORIGIN+"/loja/produto/"+encodeURIComponent(slug);
 const title=product.name+" | Violetta Joias em Palmas";
 const description=(product.description?.trim()||product.name+", "+product.material+", na Violetta. Veja detalhes e confira a entrega em Palmas.").slice(0,250);
 const images=Array.from(new Set([...(Array.isArray(product.image_urls)?product.image_urls:[]),product.image_url].map(validImage).filter((v):v is string=>Boolean(v))));
 const image=images[0]||ORIGIN+"/logo-violetta.jpeg";
 const price=Number(product.price);
 const available=Number(product.stock)>0;
 if(!Number.isFinite(price)||price<0)throw new Error("Invalid product price");
 const schema={"@context":"https://schema.org","@type":"Product",name:product.name,description:product.description||description,material:product.material,category:product.category,image:images.length?images:[image],url:canonical,offers:{"@type":"Offer",priceCurrency:"BRL",price:price.toFixed(2),url:canonical,availability:"https://schema.org/"+(available?"InStock":"OutOfStock")}};
 const metadata=[
  '<title>'+html(title)+'</title>',
  '<meta name="description" content="'+html(description)+'">',
  '<link rel="canonical" href="'+html(canonical)+'">',
  '<meta name="robots" content="index,follow">',
  '<meta property="og:title" content="'+html(title)+'">',
  '<meta property="og:description" content="'+html(description)+'">',
  '<meta property="og:type" content="product">',
  '<meta property="og:url" content="'+html(canonical)+'">',
  '<meta property="og:image" content="'+html(image)+'">',
  '<meta property="og:image:alt" content="'+html(product.name)+'">',
  '<meta name="twitter:card" content="summary_large_image">',
  '<meta name="twitter:title" content="'+html(title)+'">',
  '<meta name="twitter:description" content="'+html(description)+'">',
  '<meta name="twitter:image" content="'+html(image)+'">',
  '<script id="violetta-store-schema" type="application/ld+json">'+JSON.stringify(schema).replace(/</g,"\\u003c")+'</script>'
 ].join("\n");
 const clean=shell.replace(/<title[^>]*>[\s\S]*?<\/title>/i,"").replace(/<meta\s+(?:name|property)=["'](?:description|robots|og:title|og:description|og:type|og:url|og:image|og:image:alt|twitter:card|twitter:title|twitter:description|twitter:image)["'][^>]*>/gi,"").replace(/<link\s+rel=["']canonical["'][^>]*>/gi,"");
 const fallback='<main style="max-width:960px;padding:24px;margin:auto"><a href="/loja">Voltar à Violetta</a><h1>'+html(product.name)+'</h1><p>'+html(product.material)+'</p>'+(images[0]?'<img src="'+html(images[0])+'" alt="'+html(product.name)+'" width="400" height="400" style="max-width:100%;height:auto">':'')+'<p>'+html(description)+'</p><p><strong>'+html(price.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}))+'</strong> — '+(available?"Em estoque":"Temporariamente esgotado")+'</p><noscript><p>Ative JavaScript para adicionar ao carrinho.</p></noscript></main>';
 if(!/<div id=["']root["']><\/div>/.test(clean)||!clean.includes("</head>"))throw new Error("Invalid build shell");
 return clean.replace("</head>",()=>metadata+"\n</head>").replace(/<div id=["']root["']><\/div>/,()=>'<div id="root">'+fallback+"</div>");
}
type ResponseLike={status(code:number):ResponseLike;setHeader(name:string,value:string):unknown;end(body?:string):unknown;};
export default async function handler(req:{method?:string;query?:{slug?:string|string[]}},res:ResponseLike){
 if(req.method!=="GET"&&req.method!=="HEAD"){res.setHeader("Allow","GET, HEAD");return res.status(405).end();}
 res.setHeader("Content-Type","text/html; charset=utf-8");
 const send=(status:number,body:string)=>res.status(status).end(req.method==="HEAD"?undefined:body);
 const slug=typeof req.query?.slug==="string"?req.query.slug:"";
 if(!SLUG.test(slug)){res.setHeader("Cache-Control","no-store");return send(404,simpleResponse("Peça não encontrada","Veja as peças disponíveis na loja."));}
 try{
  const url=process.env.VITE_SUPABASE_URL?.trim(),key=process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if(!url||!key)throw new Error("Catalog configuration");
  const endpoint=new URL("/rest/v1/public_products",url);
  if(endpoint.protocol!=="https:")throw new Error("Invalid catalog origin");
  const lookup=async(field:"slug"|"product_id",value:string)=>{
   endpoint.search=new URLSearchParams({select:"product_id,slug,name,material,category,description,price,stock,image_url,image_urls",store_slug:"eq.violetta",is_published:"eq.true",[field]:"eq."+value,order:"id.asc",limit:"2"}).toString();
   const response=await fetch(endpoint,{headers:{apikey:key,Accept:"application/json"},signal:AbortSignal.timeout(4500)});
   if(!response.ok)throw new Error("Catalog fetch");
   const rows=await response.json();
   if(!Array.isArray(rows)||rows.length>1)throw new Error("Ambiguous product");
   return rows[0] as Product|undefined;
  };
  const product=await lookup("slug",slug)||(/^\d{1,16}$/.test(slug)?await lookup("product_id",slug):undefined);
  if(!product){res.setHeader("Cache-Control","no-store");return send(404,simpleResponse("Peça não encontrada","Veja as peças disponíveis na loja."));}
  const shell=await readFile(path.join(process.cwd(),"dist/public/index.html"),"utf8");
  const body=renderProduct(shell,product);
  res.setHeader("Cache-Control","public, s-maxage=60, stale-while-revalidate=120");
  return send(200,body);
 }catch{
  res.setHeader("Retry-After","60");res.setHeader("Cache-Control","no-store");
  return send(503,simpleResponse("Peça temporariamente indisponível","Tente novamente em instantes."));
 }
}
