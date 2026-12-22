type Stage="visit"|"product"|"cart"|"checkout"|"order";
type Snapshot={id:string;touchedAt:number;seen:string[]};
const KEY="violetta-funnel-session-v1",IDLE=30*60*1000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function recordViolettaFunnel(kind:Stage,productId?:number|string):Promise<void>{
 try{
  if(!["violetta.com.br","www.violetta.com.br"].includes(window.location.hostname))return;
  const nav=navigator as Navigator&{globalPrivacyControl?:boolean};if(nav.globalPrivacyControl||nav.doNotTrack==="1"||nav.doNotTrack==="yes")return;
  const url=import.meta.env.VITE_SUPABASE_URL as string|undefined,key=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;if(!url||!key||!window.crypto?.randomUUID)return;
  const product=kind==="product"?Number(productId):null;if(kind==="product"&&(!Number.isSafeInteger(Number(product))||Number(product)<=0))return;
  const now=Date.now();let old:Snapshot|null=null;try{old=JSON.parse(sessionStorage.getItem(KEY)||"null");}catch{/* ignore */}
  const current:Snapshot=old&&UUID.test(old.id)&&Number.isFinite(old.touchedAt)&&now>=old.touchedAt&&now-old.touchedAt<IDLE&&Array.isArray(old.seen)&&old.seen.every(x=>typeof x==="string")?old:{id:crypto.randomUUID(),touchedAt:now,seen:[]};
  current.touchedAt=now;const eventKey=kind==="product"?`product:${product}`:kind;
  if(current.seen.includes(eventKey)){sessionStorage.setItem(KEY,JSON.stringify(current));return;}
  if(kind==="product"&&current.seen.filter(x=>x.startsWith("product:")).length>=50)return;
  current.seen.push(eventKey);sessionStorage.setItem(KEY,JSON.stringify(current));
  const headers:Record<string,string>={apikey:key,"Content-Type":"application/json"};if(key.startsWith("eyJ"))headers.Authorization=`Bearer ${key}`;
  await fetch(new URL("/rest/v1/rpc/record_violetta_funnel",url),{method:"POST",headers,credentials:"omit",referrerPolicy:"no-referrer",keepalive:true,body:JSON.stringify({p_session_id:current.id,p_kind:kind,p_product_id:product})});
 }catch{/* never block customer actions */}
}