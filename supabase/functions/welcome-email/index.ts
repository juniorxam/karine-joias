import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Body = {
  email?: string;
  name?: string;
};

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[char] ?? char));

const html = (name: string) => `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bem-vindo à Violetta</title></head>
<body style="margin:0;background:#fff0f5;font-family:Arial,Helvetica,sans-serif;color:#332e2a">
  <div style="padding:32px 16px">
    <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #f1d9e2">
      <div style="background:#fff;padding:30px 24px;text-align:center;border-bottom:1px solid #f1d9e2">
        <img src="https://violetta.com.br/logo-violetta.jpeg" alt="Violetta Jóias e Semi Joias" width="180" style="display:block;margin:0 auto;max-width:180px;height:auto">
      </div>
      <div style="padding:38px 32px 34px">
        <div style="display:inline-block;background:#fff0f5;color:#b85f7f;padding:7px 12px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:1px">BEM-VINDA À VIOLETTA</div>
        <h1 style="font-size:30px;line-height:1.2;margin:18px 0 12px;color:#3a2830">Que bom ter você com a gente, ${esc(name)}!</h1>
        <p style="font-size:16px;line-height:1.7;margin:0 0 14px;color:#6f675f">Sua conta foi criada com sucesso. Agora você pode acompanhar seus pedidos, consultar pagamentos e descobrir nossas joias e semi-joias com toda praticidade.</p>
        <p style="font-size:16px;line-height:1.7;margin:0 0 28px;color:#6f675f">Preparamos tudo para que sua experiência na Violetta seja simples, elegante e especial.</p>
        <a href="https://violetta.com.br/minha-conta" style="display:block;text-align:center;background:#b85f7f;color:#fff;text-decoration:none;font-size:16px;font-weight:700;padding:15px 20px;border-radius:10px">Acessar minha conta</a>
        <p style="font-size:13px;line-height:1.6;margin:24px 0 0;color:#8b8177;text-align:center">Se você não criou esta conta, ignore esta mensagem.</p>
      </div>
      <div style="background:#fffafd;padding:22px 24px;text-align:center;border-top:1px solid #f1d9e2">
        <p style="margin:0;color:#8b8177;font-size:13px">Com carinho, equipe Violetta ✨</p>
        <p style="margin:8px 0 0;color:#b85f7f;font-size:12px">violetta.com.br</p>
      </div>
    </div>
  </div>
</body></html>`;

const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json",...(status===429?{"Retry-After":"120"}:{})}});
Deno.serve(async(req)=>{
if(req.method==="OPTIONS")return new Response("ok",{headers:{...cors,"Access-Control-Allow-Methods":"POST, OPTIONS"}});
if(req.method!=="POST")return respond({error:"Método não permitido."},405);
try{
 const auth=req.headers.get("Authorization");if(!auth||!/^Bearer\s+\S+$/i.test(auth))return respond({error:"Não autorizado."},401);
 const supabaseUrl=Deno.env.get("SUPABASE_URL"),supabaseAnon=Deno.env.get("SUPABASE_ANON_KEY"),serviceKey=(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),resendKey=Deno.env.get("RESEND_API_KEY");
 if(!supabaseUrl||!supabaseAnon||!serviceKey||!resendKey)return respond({error:"Serviço indisponível."},503);
 const supabase=createClient(supabaseUrl,supabaseAnon,{global:{headers:{Authorization:auth}}});const {data:{user},error:userError}=await supabase.auth.getUser();
 if(userError||!user?.id||!user.email||!user.email_confirmed_at)return respond({error:"Não autorizado."},401);
 const body=await req.json().catch(()=>({})) as Body;if(body.email&&String(body.email).trim().toLowerCase()!==user.email.toLowerCase())return respond({error:"E-mail inválido."},400);
 const name=String(user.user_metadata?.full_name??body.name??user.email.split("@")[0]).trim().slice(0,120)||"cliente";
 const admin=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const claimToken=crypto.randomUUID();const {data:claim,error:claimError}=await admin.rpc("claim_violetta_welcome_email",{p_user_id:user.id,p_claim_token:claimToken});
 if(claimError){console.error("Welcome email claim failed",claimError.code);return respond({error:"Serviço temporariamente indisponível."},503);}
 if(claim==="sent")return respond({ok:true,duplicate:true});if(claim==="denied")return respond({error:"Cliente não cadastrado."},403);
 if(claim==="busy"||claim==="rate_limited")return respond({error:"Tente novamente mais tarde."},429);
 if(claim!=="claimed")return respond({error:"Serviço temporariamente indisponível."},503);
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${resendKey}`,"Content-Type":"application/json","Idempotency-Key":`violetta-welcome-v1/${user.id}`},body:JSON.stringify({from:"Violetta <contato@violetta.com.br>",to:[user.email],subject:"Bem-vinda à Violetta ✨ Sua conta está pronta",html:html(name),text:`Olá, ${name}! Sua conta na Violetta foi criada com sucesso. Acesse sua conta em https://violetta.com.br/minha-conta`}),signal:AbortSignal.timeout(10000)});
 if(!response.ok){console.error("Welcome email provider rejected request",response.status);return respond({error:"Não foi possível enviar o e-mail agora."},502);}
 const {data:marked,error:markError}=await admin.rpc("finish_violetta_welcome_email",{p_user_id:user.id,p_claim_token:claimToken});if(markError||marked!==true){console.error("Welcome email delivery receipt not confirmed",markError?.code);return respond({error:"Não foi possível confirmar o envio."},503);}
 return respond({ok:true});
}catch{return respond({error:"Serviço temporariamente indisponível."},503);}});
