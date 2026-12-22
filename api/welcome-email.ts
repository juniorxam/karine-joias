/** First-party proxy; single verified sender/dedup implementation in Supabase. */
export default async function handler(req:any,res:any){
if(req.method!=="POST")return res.status(405).json({error:"Método não permitido."});
const auth=req.headers.authorization;
if(typeof auth!=="string"||!/^Bearer\s+\S+$/i.test(auth))return res.status(401).json({error:"Não autorizado."});
const url=process.env.VITE_SUPABASE_URL,anon=process.env.VITE_SUPABASE_ANON_KEY;
if(!url||!anon)return res.status(503).json({error:"Serviço indisponível."});
try{
 const name=typeof req.body?.name==="string"?req.body.name.trim().slice(0,120):undefined;
 const response=await fetch(`${url.replace(/\/$/,"")}/functions/v1/welcome-email`,{method:"POST",headers:{apikey:anon,Authorization:auth,"Content-Type":"application/json"},body:JSON.stringify({name}),signal:AbortSignal.timeout(15000)});
 if(!response.ok){if(response.status===429)res.setHeader("Retry-After","120");return res.status(response.status).json({error:"Não foi possível enviar o e-mail agora."});}
 return res.status(200).json({ok:true});
}catch{return res.status(503).json({error:"Serviço temporariamente indisponível."});}}
