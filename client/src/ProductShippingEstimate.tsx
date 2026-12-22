import { useEffect, useRef, useState } from "react";
import { Truck } from "lucide-react";
import { formatMoney } from "./lib/catalog";
import { supabase } from "./lib/supabase";

type ShippingSettings = { shipping_palmas_enabled: boolean; shipping_palmas_free_above: number; shipping_origin_postal_code: string; shipping_palmas_distance_rules?: unknown };
type Address = { postal_code:string;address:string;number:string;neighborhood:string;city:string;state:string };
type Quote = {key:string;serviceable:boolean;price:number|null;distance:number;precision:string};
const isPalmas=(a:Address)=>a.city.trim().toLowerCase()==="palmas"&&a.state.trim().toUpperCase()==="TO";
export function shippingGap(subtotal:number,threshold:number){
 if(!Number.isFinite(subtotal)||subtotal<0||!Number.isFinite(threshold)||threshold<=0)return null;
 return Math.max(0,Math.round(threshold*100)-Math.round(subtotal*100))/100;
}
export default function ProductShippingEstimate({settings,subtotal}:{settings:ShippingSettings|null;subtotal:number}){
 const [cep,setCep]=useState(""),[address,setAddress]=useState<Address|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[quote,setQuote]=useState<Quote|null>(null);
 const request=useRef(0);useEffect(()=>()=>{request.current+=1},[]);
 const threshold=Number(settings?.shipping_palmas_free_above),gap=settings?.shipping_palmas_enabled===true?shippingGap(subtotal,threshold):null;
 const quoteKey=JSON.stringify([address,subtotal,settings?.shipping_palmas_enabled,settings?.shipping_origin_postal_code,threshold,settings?.shipping_palmas_distance_rules]),result=quote?.key===quoteKey?quote:null;
 const updateCep=(value:string)=>{request.current+=1;setCep(value.replace(/\D/g,"").slice(0,8));setAddress(null);setQuote(null);setMessage("");setBusy(false)};
 const updateAddress=(field:"address"|"number"|"neighborhood",value:string)=>{setAddress(current=>current?{...current,[field]:value}:current);setQuote(null);setMessage("")};
 const lookupCep=async()=>{
  if(cep.length!==8){setMessage("Informe um CEP com 8 números.");return}
  const id=++request.current;setBusy(true);setMessage("");setAddress(null);setQuote(null);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{const response=await fetch(`https://viacep.com.br/ws/${cep}/json/`,{signal:controller.signal});if(!response.ok)throw Error();const data=await response.json();if(data?.erro||!data?.localidade||!data?.uf)throw Error();if(id!==request.current)return;
   const found={postal_code:cep,address:String(data.logradouro||""),number:"",neighborhood:String(data.bairro||""),city:String(data.localidade),state:String(data.uf)};setAddress(found);if(!isPalmas(found))setMessage("Para esse CEP, o frete é combinado diretamente com a loja.");
  }catch{if(id===request.current)setMessage("Não foi possível localizar o CEP. Confira os números e tente novamente.")}finally{clearTimeout(timer);if(id===request.current)setBusy(false)}
 };
 const calculate=async()=>{
  if(!address||!isPalmas(address)||!settings?.shipping_palmas_enabled||!supabase)return;
  if(!address.address.trim()||!address.number.trim()||!address.neighborhood.trim()){setMessage("Informe logradouro, número/lote e bairro para calcular a estimativa.");return}
  const id=++request.current,key=quoteKey;setBusy(true);setQuote(null);setMessage("");let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),25000)});
   const {data,error}=await Promise.race([supabase.functions.invoke("calculate-shipping",{body:{subtotal,origin_postal_code:settings.shipping_origin_postal_code,shipping:{...address,address:address.address.trim(),number:address.number.trim(),neighborhood:address.neighborhood.trim()}}}),timeout]);
   if(id!==request.current)return;const distance=Number(data?.distance_km);
   if(error||data?.error||!Number.isFinite(distance)||distance<=0||typeof data?.serviceable!=="boolean")throw Error();
   const price=data.shipping_price===null?null:Number(data.shipping_price);if(data.serviceable&&(price===null||!Number.isFinite(price)||price<0))throw Error();
   setQuote({key,distance,serviceable:data.serviceable,price:data.serviceable?price:null,precision:String(data.distance_precision||"address")});
  }catch{if(id===request.current)setMessage("Não foi possível estimar o frete. Confira o endereço e tente novamente ou fale com a loja.")}finally{if(timer)clearTimeout(timer);if(id===request.current)setBusy(false)}
 };
 return <section className="product-shipping-estimate" aria-label="Simular entrega e frete">
 <div className="product-shipping-estimate-heading"><Truck size={19} aria-hidden="true"/><div><h2>Simule seu frete</h2><p>Estimativa para a seleção, antes de cupons e Pix. O valor final considera todo o carrinho.</p></div></div>
 {gap!==null&&<div className="product-shipping-progress" role="status"><strong>Frete grátis em Palmas a partir de {formatMoney(threshold)}</strong><progress max={threshold} value={Math.min(subtotal,threshold)} aria-label="Progresso para frete grátis"/><span>{gap>0?`Faltam ${formatMoney(gap)} para atingir o mínimo.`:"Esta seleção atingiu o mínimo."} Sujeito à área de entrega atendida.</span></div>}
 {!settings?<p role="status">Consultando regras de entrega…</p>:!settings.shipping_palmas_enabled?<p>O frete será combinado com a loja.</p>:<>
 <form onSubmit={e=>{e.preventDefault();void lookupCep()}} className="product-shipping-fields"><label>CEP<input value={cep} onChange={e=>updateCep(e.target.value)} placeholder="00000-000" inputMode="numeric" autoComplete="shipping postal-code" maxLength={9} disabled={busy} required/></label><button type="submit" className="shipping-quote-button" disabled={busy||cep.length!==8}>{busy&&!address?"Consultando…":"Consultar CEP"}</button></form>
 {address&&isPalmas(address)&&<form onSubmit={e=>{e.preventDefault();void calculate()}} className="product-shipping-address"><p>CEP localizado: {address.city} – {address.state}. Confirme os dados para calcular a rota.</p><label>Logradouro<input value={address.address} onChange={e=>updateAddress("address",e.target.value)} autoComplete="shipping address-line1" maxLength={160} required disabled={busy}/></label><div className="product-shipping-fields"><label>Número / lote<input value={address.number} onChange={e=>updateAddress("number",e.target.value)} maxLength={30} required disabled={busy}/></label><label>Bairro / quadra<input value={address.neighborhood} onChange={e=>updateAddress("neighborhood",e.target.value)} maxLength={100} required disabled={busy}/></label></div><button className="shipping-quote-button" type="submit" disabled={busy}>{busy?"Calculando rota…":"Calcular estimativa"}</button></form>}
 {message&&<p className="product-shipping-message" role="status">{message}</p>}
 {result&&<div className="product-shipping-result" role="status"><strong>{!result.serviceable?"Frete a combinar":result.price===0?"Estimativa: frete grátis":`Frete estimado: ${formatMoney(result.price!)}`}</strong><span>{result.serviceable?`${result.distance.toFixed(2).replace(".",",")} km (${result.precision==="cep"?"rota aproximada pelo CEP":result.precision==="lot"?"rota até o lote":"rota pelo endereço"}). Confirme no checkout.`:"Endereço fora da faixa automática. Consulte a loja para combinar o valor."}</span></div>}
 {quote&&!result&&!busy&&<p role="status">A quantidade ou as regras de entrega mudaram. Recalcule a estimativa.</p>}</>}
 </section>;
}