import CustomerCpf from "./CustomerCpf";
import "./customer-payment.css";
import { useReservationCountdown } from "./lib/reservation";
import { deliveryMessage } from "./lib/deliveryEstimate";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Clock3, CreditCard, Gift, Eye, LogOut, Package, ShieldCheck, Truck, UserRound, X, Save, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { customerSupabase, PRODUCTION_SITE_URL } from "./lib/supabase";
import "./customer-google.css";

type AccountGiftMission = {id:string;gift_name:string;threshold_amount:number};
type AccountGiftClaim = {id:string;mission_id:string;qualifying_order_id:string|null;status:string};
type SavedAddress = { id:string; label:string; recipient:string; postal_code:string; address:string; number:string; complement:string; neighborhood:string; city:string; state:string; is_default:boolean };
type StatusHistory = { id:string; status:string; note?:string|null; created_at:string };
type Order = {
  id:string; order_number:string; total_amount:number; subtotal_amount:number; shipping_amount:number; discount_amount:number;
  payment_status:string; status:string; created_at:string; customer_email?:string|null;
  shipping_address?: { postal_code?:string; address?:string; number?:string; complement?:string; neighborhood?:string; city?:string; state?:string; shipping_option?:{service?:string;price?:number} }|null;
  order_items?: Array<{id:string;product_name:string;quantity:number;unit_price:number;total_price:number}>;
  tracking_code?: string | null;
  shipments?: Array<{carrier?:string|null;service?:string|null;tracking_code?:string|null;tracking_url?:string|null;shipping_status?:string|null}>;
  order_status_history?: StatusHistory[];
};

const statusLabels:Record<string,string>={PENDING_PAYMENT:"Aguardando pagamento",PAID:"Em preparação",PROCESSING:"Em preparação",READY_TO_SHIP:"Pronto para envio",SHIPPED:"Pedido enviado",DELIVERED:"Entregue",CANCELLED:"Pedido cancelado",REFUNDED:"Pedido reembolsado"};
const paymentLabels:Record<string,string>={PENDING:"Pagamento pendente",PAID:"Pagamento confirmado",APPROVED:"Pagamento confirmado",IN_PROCESS:"Pagamento em análise",REFUNDED:"Pagamento reembolsado",FAILED:"Pagamento recusado",REJECTED:"Pagamento recusado"};
const money=(value:number)=>Number(value||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const isValidBirthday=(value:string)=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const [year,month,day]=value.split("-").map(Number);
  const date=new Date(year,month-1,day);
  if(Number.isNaN(date.getTime())||date.getFullYear()!==year||date.getMonth()!==month-1||date.getDate()!==day)return false;
  const today=new Date();
  today.setHours(0,0,0,0);
  return date<=today;
};
const displayStatus=(status:string,order?:Order)=>status==="SHIPPED"&&order?.shipping_address?.city?.trim().toLowerCase()==="palmas"&&order?.shipping_address?.state?.trim().toUpperCase()==="TO"&&!String(order?.shipping_address?.shipping_option?.service||"").toLowerCase().includes("retirada")?"Saiu para entrega":statusLabels[status]||status;
const orderSteps=["PENDING_PAYMENT","PAID","PROCESSING","READY_TO_SHIP","SHIPPED","DELIVERED"];

export default function CustomerAccount({onBack,returnToCheckout=false}:{onBack:()=>void;returnToCheckout?:boolean}){
  const [session,setSession]=useState<any>(null);
  const [loading,setLoading]=useState(true);
  const [registeredViolettaUser,setRegisteredViolettaUser]=useState<string|null>(null);
  const [mode,setMode]=useState<"login"|"signup"|"reset"|"new-password">("login");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [confirmPassword,setConfirmPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [googleBusy,setGoogleBusy]=useState(false);
  const googleRequest=useRef(false);
  const [orders,setOrders]=useState<Order[]>([]);
  const [giftMissions,setGiftMissions]=useState<AccountGiftMission[]>([]);
  const [giftClaims,setGiftClaims]=useState<AccountGiftClaim[]>([]);
  const [welcomeCoupon,setWelcomeCoupon]=useState("");
  const [welcomeMessage,setWelcomeMessage]=useState("");
  const [welcomeRefresh,setWelcomeRefresh]=useState(0);
  const [selected,setSelected]=useState<Order|null>(null);
  const shipment = selected?.shipments?.[0];
  const manualTracking = selected?.tracking_code?.trim();
  const tracking = manualTracking && manualTracking !== shipment?.tracking_code
    ? { tracking_code: manualTracking, carrier: null, tracking_url: null }
    : shipment;
  const pending = selected?.payment_status === "PENDING" && selected.status === "PENDING_PAYMENT";
  const reservation = useReservationCountdown(selected?.created_at, pending);
  const [resumingOrder, setResumingOrder] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const paymentRequest = useRef<object | null>(null);
  const selectedOrderId = selected?.id;
  const accountUserId = session?.user?.id;

  useEffect(() => {
    setPaymentError("");
    setResumingOrder(null);
    return () => { paymentRequest.current = null; };
  }, [selectedOrderId, accountUserId]);

  const resumePayment = async () => {
    if (!selected || !customerSupabase || !accountUserId || !pending ||
        !reservation || reservation.expired || paymentRequest.current) return;
    const order = selected;
    const request = {};
    paymentRequest.current = request;
    setResumingOrder(order.id);
    setPaymentError("");
    try {
      const { data, error } = await customerSupabase.functions.invoke("create-infinitepay-payment", {
        body: { order_number: order.order_number, email: order.customer_email || session.user.email },
      });
      if (paymentRequest.current !== request) return;
      if (!error && typeof data?.url === "string" && /^https:\/\//i.test(data.url)) {
        window.location.assign(data.url);
        return;
      }

      const body = await error?.context?.clone?.().json().catch(() => null);
      if (paymentRequest.current !== request) return;
      const message = typeof body?.error === "string" ? body.error : "Não foi possível abrir o pagamento. Tente novamente.";
      setPaymentError(message);
      const { data: current } = await customerSupabase.from("orders")
        .select("status,payment_status").eq("id", order.id).eq("customer_user_id", accountUserId).maybeSingle();
      if (paymentRequest.current === request && current) {
        setOrders(items => items.map(item => item.id === order.id ? { ...item, ...current } : item));
        setSelected(item => item?.id === order.id ? { ...item, ...current } : item);
      }
    } catch {
      if (paymentRequest.current === request) setPaymentError("Não foi possível abrir o pagamento. Tente novamente.");
    } finally {
      if (paymentRequest.current === request) {
        paymentRequest.current = null;
        setResumingOrder(null);
      }
    }
  };
  const [activeTab,setActiveTab]=useState<"overview"|"orders"|"profile"|"gifts"|"addresses">(() => new URLSearchParams(window.location.search).get("aba") === "perfil" ? "profile" : "overview");
  const [search,setSearch]=useState("");
  const [orderFilter,setOrderFilter]=useState("ALL");
  const [profileName,setProfileName]=useState("");
  const [profilePhone,setProfilePhone]=useState("");
  const [profileBirthday,setProfileBirthday]=useState("");
  const [marketingConsent,setMarketingConsent]=useState(false);
  const [profileBusy,setProfileBusy]=useState(false);
  const [confirmationSent,setConfirmationSent]=useState(false);
  const [loginConfirmationNeeded,setLoginConfirmationNeeded]=useState(false);
  const [signupAccountExists,setSignupAccountExists]=useState(false);
  const [savedAddresses,setSavedAddresses]=useState<SavedAddress[]>([]);
  const [addressDraft,setAddressDraft]=useState<Omit<SavedAddress,"id"|"is_default">>({label:"Casa",recipient:"",postal_code:"",address:"",number:"",complement:"",neighborhood:"",city:"",state:""});
  const [addressBusy,setAddressBusy]=useState(false);
  const [cepLookupBusy,setCepLookupBusy]=useState(false);

  const lookupAddressByCep=async(value:string)=>{
    const cep=value.replace(/\D/g,"");
    if(cep.length!==8)return;
    setCepLookupBusy(true);
    try{
      const response=await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      if(!response.ok)throw new Error("Não foi possível consultar o serviço de CEP.");
      const result=await response.json();
      if(result.erro){toast.error("CEP não encontrado. Confira os números ou preencha o endereço manualmente.");return;}
      setAddressDraft(current=>({...current,postal_code:cep,address:result.logradouro||current.address,neighborhood:result.bairro||current.neighborhood,city:result.localidade||current.city,state:result.uf||current.state}));
      toast.success("Endereço localizado pelo CEP");
    }catch(error){
      toast.error("Não foi possível localizar o CEP agora. Confira sua conexão ou preencha o endereço manualmente.");
    }finally{setCepLookupBusy(false);}
  };

  const recoveryLink = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("type") === "recovery";

  useEffect(()=>{
    if(!customerSupabase){setLoading(false);return;}
    let mounted=true;
    if(recoveryLink)setMode("new-password");
    customerSupabase.auth.getSession().then(({data})=>{
      if(!mounted)return;
      setSession(data.session);
      if(data.session?.user?.email)setEmail(data.session.user.email);
      setProfileName(String(data.session?.user?.user_metadata?.full_name||""));
      setProfilePhone(String(data.session?.user?.user_metadata?.phone||""));
      setProfileBirthday(String(data.session?.user?.user_metadata?.birthday||""));
      setMarketingConsent(data.session?.user?.user_metadata?.marketing_consent===true);
      setSavedAddresses(Array.isArray(data.session?.user?.user_metadata?.saved_addresses)?data.session.user.user_metadata.saved_addresses:[]);
      setLoading(false);
    });
    const {data:{subscription}}=customerSupabase.auth.onAuthStateChange((event,next)=>{
      if(!mounted)return;
      setSession(next);
      if(next?.user?.email)setEmail(next.user.email);
      setProfileName(String(next?.user?.user_metadata?.full_name||""));
      setProfilePhone(String(next?.user?.user_metadata?.phone||""));
      setProfileBirthday(String(next?.user?.user_metadata?.birthday||""));
      setMarketingConsent(next?.user?.user_metadata?.marketing_consent===true);
      setSavedAddresses(Array.isArray(next?.user?.user_metadata?.saved_addresses)?next.user.user_metadata.saved_addresses:[]);
      if(event==="PASSWORD_RECOVERY"){
        setMode("new-password");
        window.history.replaceState({}, document.title, "/minha-conta");
      }
    });
    return()=>{mounted=false;subscription.unsubscribe();};
  },[]);

  // Explicit Violetta enrollment. The database derives identity from the verified session.
  useEffect(()=>{
    const userId=session?.user?.id;
    if(!customerSupabase||!userId||mode==="new-password"){
      setRegisteredViolettaUser(null); return;
    }
    let cancelled=false;
    let retryTimer:number|undefined;
    let attempts=0;
    const register=async()=>{
      try {
        attempts++;
        const {data,error}=await customerSupabase!.rpc("register_violetta_customer");
        if(cancelled)return;
        if(!error){setRegisteredViolettaUser(data===true?userId:null); return;}
        if(error.code==="42501")return;
      } catch { if(cancelled)return; }
      if(!cancelled&&attempts<3)retryTimer=window.setTimeout(()=>void register(),1000*attempts);
    };
    void register();
    return()=>{cancelled=true;if(retryTimer!==undefined)window.clearTimeout(retryTimer);};
  },[session?.user?.id,session?.user?.email_confirmed_at,mode]);

  useEffect(()=>{
    const user=session?.user;
    if(!customerSupabase||!user?.id||registeredViolettaUser!==user.id||!user.user_metadata?.welcome_email_pending||user.user_metadata?.welcome_email_sent)return;
    void sendWelcomeEmail(user,String(user.user_metadata?.full_name||user.email?.split("@")[0]||"cliente"));
  },[session?.user?.id,registeredViolettaUser,session?.user?.user_metadata?.welcome_email_pending,session?.user?.user_metadata?.welcome_email_sent]);

  useEffect(()=>{
    if(!session?.user?.id||!customerSupabase){setOrders([]);return;}
    let cancelled=false;
    (async()=>{
      const {data,error}=await customerSupabase.from("orders")
        .select("id,order_number,total_amount,subtotal_amount,shipping_amount,discount_amount,payment_status,status,created_at,customer_email,shipping_address,tracking_code,order_items(id,product_name,quantity,unit_price,total_price),shipments(carrier,service,tracking_code,tracking_url,shipping_status),order_status_history(id,status,note,created_at)")
        .eq("customer_user_id",session.user.id)
        .order("created_at",{ascending:false});
      if(cancelled)return;
      if(error){toast.error("Não foi possível carregar seus pedidos",{description:error.message});return;}
      setOrders(((data||[]) as Order[]).map(order=>({...order,order_status_history:[...(order.order_status_history||[])].sort((a,b)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime())})));
    })();
    return()=>{cancelled=true;};
  },[session?.user?.id]);

  useEffect(()=>{
    if(!customerSupabase||!session?.user?.id)return;
    let cancelled=false;
    customerSupabase.functions.invoke("customer-welcome-coupon",{body:{}}).then(({data,error})=>{
      if(cancelled)return;
      if(!error&&data?.ready&&data.coupon_code){
        const code=String(data.coupon_code);
        setWelcomeCoupon(code);
        setWelcomeMessage("Seu cupom de primeira compra está reservado para você e não expira. Use-o na sua primeira compra paga.");
        try{localStorage.setItem("kj-first-purchase-coupon",code);}catch{}
      }else if(!error&&data?.message){
        setWelcomeMessage(String(data.message));
        setWelcomeCoupon("");
      }else if(error){
        setWelcomeMessage("Não foi possível consultar o cupom agora. Tente novamente mais tarde.");
      }
    });
    return()=>{cancelled=true;};
  },[session?.user?.id,session?.user?.user_metadata?.phone,session?.user?.user_metadata?.full_name,welcomeRefresh]);

  useEffect(()=>{
    if(!session?.user?.id||!customerSupabase){setGiftClaims([]);return;}
    let cancelled=false;
    Promise.all([
      customerSupabase.rpc("violetta_cart_gifts"),
      customerSupabase.from("reward_claims").select("id,mission_id,qualifying_order_id,status").eq("customer_user_id",session.user.id)
    ]).then(([missions,claims])=>{
      if(cancelled)return;
      if(!missions.error)setGiftMissions((missions.data||[]) as AccountGiftMission[]);
      if(!claims.error)setGiftClaims((claims.data||[]) as AccountGiftClaim[]);
    });
    return()=>{cancelled=true;};
  },[session?.user?.id]);

  const filteredOrders=useMemo(()=>orders.filter(order=>{
    const q=search.trim().toLowerCase();
    return (!q||order.order_number.toLowerCase().includes(q))&&(orderFilter==="ALL"||order.status===orderFilter);
  }),[orders,search,orderFilter]);
  const latestOrder=orders[0];
  const latestPaidOrder=orders.find(o=>["PAID","APPROVED"].includes(String(o.payment_status||"").toUpperCase()) && !["CANCELLED","REFUNDED"].includes(String(o.status||"").toUpperCase()));
  const activeOrders=orders.filter(o=>!["DELIVERED","CANCELLED","REFUNDED"].includes(o.status));
  const paidOrders=orders.filter(o=>["PAID","APPROVED"].includes(String(o.payment_status||"").toUpperCase()) && !["CANCELLED","REFUNDED"].includes(String(o.status||"").toUpperCase()));
  const totalSpent=paidOrders.reduce((sum,o)=>sum+Number(o.total_amount||0),0);

  const completedGiftClaims=giftClaims.filter(claim=>!["cancelled","canceled","refunded"].includes(claim.status.toLowerCase()) && paidOrders.some(order=>order.id===claim.qualifying_order_id));
  const achievedGiftIds=new Set(completedGiftClaims.map(claim=>claim.mission_id));
  const availableGiftMissions=[...giftMissions].sort((a,b)=>Number(a.threshold_amount)-Number(b.threshold_amount));
  const nextGift=availableGiftMissions.find(mission=>!achievedGiftIds.has(mission.id));
  const giftProgressBase=Math.max(0,...paidOrders.map(order=>Math.max(0,Number(order.subtotal_amount||0)-Number(order.discount_amount||0))));
  const giftMissing=nextGift?Math.max(0,Number(nextGift.threshold_amount)-giftProgressBase):0;

  const signInGoogle=async()=>{
    if(!customerSupabase||busy||googleRequest.current)return;
    googleRequest.current=true;
    setGoogleBusy(true);
    try{
      try{if(returnToCheckout)sessionStorage.setItem("violetta-google-return-checkout","1");else sessionStorage.removeItem("violetta-google-return-checkout");}catch{}
      const {error}=await customerSupabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:PRODUCTION_SITE_URL+"/minha-conta",queryParams:{prompt:"select_account"}}});
      if(error)throw error;
    }catch{
      try{sessionStorage.removeItem("violetta-google-return-checkout");}catch{}
      toast.error("Não foi possível iniciar o login com Google.",{description:"Tente novamente ou entre com e-mail e senha."});
      googleRequest.current=false;
      setGoogleBusy(false);
    }
  };
  const submitAuth=async(e:React.FormEvent)=>{
    e.preventDefault(); if(!customerSupabase||googleRequest.current)return;
    setBusy(true);
    try{
      if(mode==="reset"){
        const {error}=await customerSupabase.auth.resetPasswordForEmail(email.trim().toLowerCase(),{redirectTo:"https://violetta.com.br/minha-conta"});
        if(error)throw error;
        toast.success("E-mail de recuperação enviado",{description:"Confira sua caixa de entrada e abra o link para criar uma nova senha."});
        setMode("login"); return;
      }
      if(mode==="new-password"){
        if(password.length<6)throw new Error("A nova senha deve ter pelo menos 6 caracteres.");
        if(password!==confirmPassword)throw new Error("As senhas não conferem.");
        const {error}=await customerSupabase.auth.updateUser({password});
        if(error)throw error;
        setPassword("");setConfirmPassword("");setMode("login");
        toast.success("Senha atualizada com sucesso");
        return;
      }
      if(mode==="signup"){
        if(profileName.trim().length<2)throw new Error("Informe seu nome completo.");
        if(profilePhone.replace(/\D/g,"").length<10)throw new Error("Informe um WhatsApp válido.");
        if(!profileBirthday)throw new Error("Informe sua data de nascimento.");
        if(!isValidBirthday(profileBirthday))throw new Error("Informe uma data de nascimento válida, que não seja futura.");
        if(addressDraft.postal_code.replace(/\D/g,"").length!==8||!addressDraft.address.trim()||!addressDraft.number.trim()||!addressDraft.neighborhood.trim()||!addressDraft.city.trim()||addressDraft.state.trim().length!==2)throw new Error("Preencha o endereço padrão completo, com CEP válido.");
        if(password.length<6)throw new Error("A senha deve ter pelo menos 6 caracteres.");
        const {data,error}=await customerSupabase.auth.signUp({
          email:email.trim().toLowerCase(),
          password,
          options:{emailRedirectTo:window.location.origin+"/minha-conta",data:{full_name:profileName.trim(),phone:profilePhone.replace(/\D/g,""),birthday:profileBirthday,marketing_consent:marketingConsent,marketing_consent_updated_at:new Date().toISOString(),saved_addresses:[{...addressDraft,id:crypto.randomUUID(),recipient:profileName.trim(),postal_code:addressDraft.postal_code.replace(/\D/g,""),state:addressDraft.state.trim().toUpperCase(),is_default:true}],welcome_email_pending:true}}
        });
        if(!error&&data.user&&Array.isArray(data.user.identities)&&data.user.identities.length===0){
          setSignupAccountExists(true);
          return;
        }
        if(error){
          const message=error.message.toLowerCase();
          if(message.includes("already registered")||message.includes("already exists")||message.includes("user already")||message.includes("email already")){
            setSignupAccountExists(true);
            return;
          }
          throw error;
        }
        setSignupAccountExists(false);
        if(data.session){
          setConfirmationSent(false);
          toast.success("Conta criada com sucesso");
        }else{
          setConfirmationSent(true);
          toast.success("Conta criada com sucesso!",{description:"Enviamos um e-mail de confirmação. Depois de confirmar, você já poderá acessar sua conta."});
        }
      }else{
        const {error}=await customerSupabase.auth.signInWithPassword({email:email.trim().toLowerCase(),password});
        if(error){
          const message=error.message.toLowerCase();
          if(message.includes("email not confirmed")||message.includes("email not verified")||message.includes("email confirmation")){
            setLoginConfirmationNeeded(true);
            return;
          }
          throw error;
        }
        setLoginConfirmationNeeded(false);
        toast.success("Login realizado");
      }
    }catch(error){toast.error("Não foi possível continuar",{description:error instanceof Error?error.message:"Verifique seus dados."});}
    finally{setBusy(false);}
  };

  const resendConfirmation=async()=>{
    if(!customerSupabase||!email.trim())return;
    setBusy(true);
    try{
      const {error}=await customerSupabase.auth.resend({
        type:"signup",
        email:email.trim().toLowerCase(),
        options:{emailRedirectTo:window.location.origin+"/minha-conta"}
      });
      if(error)throw error;
      toast.success("E-mail de confirmação reenviado",{description:"Confira também a pasta de spam ou promoções."});
    }catch(error){
      toast.error("Não foi possível reenviar o e-mail",{description:error instanceof Error?error.message:"Tente novamente em alguns instantes."});
    }finally{setBusy(false);}
  };

  const sendWelcomeEmail=async(user:any,name:string)=>{
    const client=customerSupabase;
    if(!client||!user?.email||user.user_metadata?.welcome_email_sent)return;
    try{
      const {data:{session:currentSession}}=await client.auth.getSession();
      if(!currentSession?.access_token)return;
      const response=await fetch("/api/welcome-email",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${currentSession.access_token}`},body:JSON.stringify({name})});
      if(!response.ok)return;
      await client.auth.updateUser({data:{welcome_email_sent:true,welcome_email_pending:false}});
    }catch{}
  };

  const saveAddressDraft=async()=>{
    if(!customerSupabase||!session?.user)return;
    const postal=addressDraft.postal_code.replace(/\D/g,"");
    if(postal.length!==8||!addressDraft.address.trim()||!addressDraft.number.trim()||!addressDraft.neighborhood.trim()||!addressDraft.city.trim()||addressDraft.state.trim().length!==2)return toast.error("Preencha o endereço completo e informe um CEP válido.");
    if(!addressDraft.label.trim())return toast.error("Dê um nome ao endereço, como Casa ou Trabalho.");
    setAddressBusy(true);
    try{
      const current=[...savedAddresses];
      const next:SavedAddress[]=[...current,{...addressDraft,id:crypto.randomUUID(),postal_code:postal,recipient:addressDraft.recipient.trim()||profileName.trim(),state:addressDraft.state.trim().toUpperCase(),is_default:current.length===0}];
      const {data,error}=await customerSupabase.auth.updateUser({data:{saved_addresses:next}});
      if(error)throw error;
      setSavedAddresses(next);
      setSession((v:any)=>v?{...v,user:data.user}:v);
      setAddressDraft({label:"Casa",recipient:profileName,postal_code:"",address:"",number:"",complement:"",neighborhood:"",city:"",state:""});
      toast.success("Endereço salvo");
    }catch(error){toast.error("Não foi possível salvar o endereço",{description:error instanceof Error?error.message:"Tente novamente."});}
    finally{setAddressBusy(false);}
  };
  const setDefaultAddress=async(id:string)=>{
    if(!customerSupabase||!session?.user)return;
    const next=savedAddresses.map(a=>({...a,is_default:a.id===id}));
    const {data,error}=await customerSupabase.auth.updateUser({data:{saved_addresses:next}});
    if(error)return toast.error("Não foi possível definir o endereço padrão",{description:error.message});
    setSavedAddresses(next);setSession((v:any)=>v?{...v,user:data.user}:v);toast.success("Endereço padrão atualizado");
  };
  const deleteAddress=async(id:string)=>{
    if(!customerSupabase||!session?.user)return;
    const remaining=savedAddresses.filter(a=>a.id!==id);
    const next=remaining.map((a,i)=>({...a,is_default:remaining.some(x=>x.is_default)?a.is_default:i===0}));
    const {data,error}=await customerSupabase.auth.updateUser({data:{saved_addresses:next}});
    if(error)return toast.error("Não foi possível excluir o endereço",{description:error.message});
    setSavedAddresses(next);setSession((v:any)=>v?{...v,user:data.user}:v);toast.success("Endereço removido");
  };

  const saveProfile=async()=>{
    if(!customerSupabase||!session?.user)return;
    if(profileName.trim().length<2)return toast.error("Informe seu nome completo.");
    if(profilePhone.replace(/\D/g,"").length>0&&profilePhone.replace(/\D/g,"").length<10)return toast.error("Informe um WhatsApp válido ou deixe o campo vazio.");
    if(profileBirthday&&!isValidBirthday(profileBirthday))return toast.error("Informe uma data de nascimento válida, que não seja futura.");
    setProfileBusy(true);
    try{
      const {data,error}=await customerSupabase.auth.updateUser({data:{full_name:profileName.trim(),phone:profilePhone.replace(/\D/g,""),birthday:profileBirthday,marketing_consent:marketingConsent,marketing_consent_updated_at:new Date().toISOString()}});
      if(error)throw error;
      setSession((current:any)=>current?{...current,user:data.user}:current);
      toast.success("Perfil atualizado");
    }catch(error){toast.error("Não foi possível salvar o perfil",{description:error instanceof Error?error.message:"Tente novamente."});}
    finally{setProfileBusy(false);}
  };

  const connectedGoogle=Array.isArray(session?.user?.app_metadata?.providers)&&session.user.app_metadata.providers.includes("google");
  const needsGoogleProfile=connectedGoogle&&(!session?.user?.user_metadata?.phone||!session?.user?.user_metadata?.birthday||savedAddresses.length===0);

  if(loading)return <main className="customer-account-page"><section className="customer-card"><p>Carregando sua conta...</p></section></main>;

  if(!session || mode==="new-password")return <main className="customer-account-page"><section className="customer-card customer-auth-card">
    <button className="customer-back" onClick={onBack}><ArrowLeft size={16}/> {returnToCheckout?"Voltar à compra":"Voltar para a loja"}</button>
    <div className="customer-icon">{mode==="new-password"?<LockKeyhole size={25}/>:<UserRound size={25}/>}</div>
    <p className="store-kicker">MINHA CONTA</p>
    <h1>{mode==="login"?"Entrar na Violetta":mode==="signup"?"Criar minha conta":mode==="reset"?"Recuperar senha":"Criar nova senha"}</h1>
    <p>{mode==="login"?"Acompanhe seus pedidos, pagamentos e entregas em um só lugar.":mode==="signup"?"Crie sua conta para acompanhar automaticamente suas compras.":mode==="reset"?"Informe seu e-mail e enviaremos um link seguro.":"Defina uma nova senha para proteger sua conta."}</p>
    {(mode==="login"||mode==="signup")&&<div className="customer-google-area">
      <button type="button" className="customer-google-button" onClick={()=>void signInGoogle()} disabled={busy||googleBusy||!customerSupabase}>
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.2 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.47-4.77 7.16l7.72 5.99c4.51-4.16 7.09-10.28 7.09-17.62z"/><path fill="#FBBC05" d="M10.53 28.59a14.45 14.45 0 0 1 0-9.18l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.83l-7.72-5.99c-2.15 1.45-4.92 2.31-8.19 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
        <span>{googleBusy?"Conectando ao Google…":"Continuar com Google"}</span>
      </button>
      <small>Use a mesma conta Google do e-mail que você já cadastrou na Violetta. Se for seu primeiro acesso, sua conta será criada.</small>
      <div className="customer-google-divider"><span>ou use seu e-mail</span></div>
    </div>}
    <form onSubmit={submitAuth} className="customer-form">
      {mode==="signup"&&<><label>Nome completo<input type="text" autoComplete="name" required value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder="Seu nome completo" /></label><label>WhatsApp<input type="tel" autoComplete="tel" required value={profilePhone} onChange={e=>setProfilePhone(e.target.value)} placeholder="(63) 99999-9999" /></label><label>Data de nascimento<input type="date" autoComplete="bday" required value={profileBirthday} onChange={e=>setProfileBirthday(e.target.value)} /></label>
      <p className="store-kicker" style={{gridColumn:"1 / -1",marginTop:8}}>ENDEREÇO PADRÃO DE ENTREGA</p>
      <label>CEP<input required inputMode="numeric" maxLength={9} autoComplete="postal-code" value={addressDraft.postal_code} onChange={e=>setAddressDraft(v=>({...v,postal_code:e.target.value.replace(/\D/g,"").slice(0,8)}))} onBlur={e=>lookupAddressByCep(e.target.value)} placeholder="77001-570"/>{cepLookupBusy&&<small>Localizando endereço…</small>}</label>
      <label className="wide">Logradouro<input required autoComplete="street-address" value={addressDraft.address} onChange={e=>setAddressDraft(v=>({...v,address:e.target.value}))} placeholder="Rua, avenida..."/></label>
      <label>Número<input required value={addressDraft.number} onChange={e=>setAddressDraft(v=>({...v,number:e.target.value}))}/></label>
      <label>Complemento<input value={addressDraft.complement} onChange={e=>setAddressDraft(v=>({...v,complement:e.target.value}))}/></label>
      <label>Bairro<input required value={addressDraft.neighborhood} onChange={e=>setAddressDraft(v=>({...v,neighborhood:e.target.value}))}/></label>
      <label>Cidade<input required autoComplete="address-level2" value={addressDraft.city} onChange={e=>setAddressDraft(v=>({...v,city:e.target.value}))}/></label>
      <label>UF<input required maxLength={2} autoComplete="address-level1" value={addressDraft.state} onChange={e=>setAddressDraft(v=>({...v,state:e.target.value.toUpperCase()}))} placeholder="TO"/></label>
      <label style={{display:"flex",flexDirection:"row",alignItems:"flex-start",gap:10,fontWeight:400,lineHeight:1.5}}><input type="checkbox" checked={marketingConsent} onChange={e=>setMarketingConsent(e.target.checked)} style={{width:18,height:18,marginTop:2,flexShrink:0}}/><span>Quero receber novidades, promoções e ofertas especiais da Violetta, incluindo uma surpresa no meu aniversário. Posso cancelar esse recebimento quando quiser.</span></label></>}
      {mode!=="new-password"&&<label>E-mail<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} /></label>}
      {mode!=="reset"&&<label>{mode==="new-password"?"Nova senha":"Senha"}<input type="password" autoComplete={mode==="new-password"?"new-password":"current-password"} minLength={6} required value={password} onChange={e=>setPassword(e.target.value)} /></label>}
      {mode==="new-password"&&<label>Confirmar nova senha<input type="password" autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} /></label>}
      <button className="store-primary-cta" disabled={busy||googleBusy}>{busy?"Aguarde…":mode==="login"?"Entrar":mode==="signup"?"Criar conta":mode==="reset"?"Enviar link":"Salvar nova senha"}</button>
    </form>
    {mode==="login"&&loginConfirmationNeeded&&<div className="customer-security-badge" style={{marginTop:14}}>
      <X size={17}/>
      <span><strong>Este e-mail ainda não foi confirmado.</strong> Confirme seu cadastro para entrar na sua conta.</span>
      <button type="button" className="customer-text-button" onClick={resendConfirmation} disabled={busy}>{busy?"Enviando…":"Reenviar confirmação"}</button>
    </div>}
    {mode==="login"&&<><button className="customer-text-button" onClick={()=>{setLoginConfirmationNeeded(false);setMode("reset")}}>Esqueci minha senha</button><p className="customer-auth-switch">Ainda não tem conta? <button onClick={()=>{setLoginConfirmationNeeded(false);setSignupAccountExists(false);setMode("signup")}}>Criar conta</button></p></>}
    {mode==="signup"&&signupAccountExists&&<div className="customer-security-badge" style={{marginTop:14}}><X size={17}/><span><strong>Este e-mail já possui uma conta.</strong> Você já está cadastrado na Violetta. Entre na sua conta ou recupere sua senha se não lembrar dela.</span><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}><button type="button" className="customer-text-button" onClick={()=>{setSignupAccountExists(false);setMode("login")}}>Entrar</button><button type="button" className="customer-text-button" onClick={()=>{setSignupAccountExists(false);setMode("reset")}}>Recuperar senha</button></div></div>}
    {mode==="signup"&&confirmationSent&&<div className="customer-security-badge" style={{marginTop:14}}>
      <Check size={17}/>
      <span>Enviamos o e-mail de confirmação para <strong>{email}</strong>. Abra o link para ativar sua conta.</span>
      <button type="button" className="customer-text-button" onClick={resendConfirmation} disabled={busy}>{busy?"Enviando…":"Reenviar e-mail"}</button>
    </div>}
    {mode==="signup"&&<p className="customer-auth-switch">Já tem conta? <button onClick={()=>{setSignupAccountExists(false);setMode("login")}}>Entrar</button></p>}
    {mode==="reset"&&<p className="customer-auth-switch"><button onClick={()=>setMode("login")}>Voltar para o login</button></p>}
  </section></main>;

  return <main className="customer-account-page"><section className="customer-card customer-account-shell">
    <div className="customer-account-topbar"><button className="customer-back" onClick={onBack}><ArrowLeft size={16}/> {returnToCheckout?"Voltar à compra":"Voltar à loja"}</button><button className="customer-logout" onClick={async()=>{await customerSupabase?.auth.signOut();setSelected(null);}}><LogOut size={16}/> Sair da conta</button></div>
    <div className="customer-profile-hero"><div className="customer-avatar"><UserRound size={26}/></div><div className="customer-profile-copy"><p className="store-kicker">MINHA CONTA</p><h1>Olá, {profileName||session.user.email?.split("@")[0]||"cliente"} ✨</h1><span>{session.user.email}</span></div><div className="customer-trust"><ShieldCheck size={18}/><span>Conta protegida</span></div></div>
    {!selected&&needsGoogleProfile&&<div className="customer-google-profile" role="status"><strong>Complete seu cadastro</strong><p>Adicione seu WhatsApp, CPF e data de nascimento em Meu perfil e cadastre seu endereço para agilizar suas compras.</p><div><button type="button" className="customer-text-button" onClick={()=>setActiveTab("profile")}>Completar perfil</button><button type="button" className="customer-text-button" onClick={()=>setActiveTab("addresses")}>Meus endereços</button></div></div>}
    {!selected&&<div className="customer-tabs">
      <button className={activeTab==="overview"?"active":""} onClick={()=>setActiveTab("overview")}>Visão geral</button>
      <button className={activeTab==="orders"?"active":""} onClick={()=>setActiveTab("orders")}>Meus pedidos <b>{orders.length}</b></button>
      <button className={activeTab==="profile"?"active":""} onClick={()=>setActiveTab("profile")}>Meu perfil</button>
      <button className={activeTab==="gifts"?"active":""} onClick={()=>setActiveTab("gifts")}><Gift size={15}/> Meus mimos</button>
      <button className={activeTab==="addresses"?"active":""} onClick={()=>setActiveTab("addresses")}>Meus endereços <b>{savedAddresses.length}</b></button>
    </div>}

    {selected?<div className="customer-order-detail">
      <button className="customer-back" onClick={()=>setSelected(null)}><ArrowLeft size={16}/> Voltar aos pedidos</button>
      <div className="customer-order-title"><div><p className="store-kicker">DETALHES DO PEDIDO</p><h2>{selected.order_number}</h2><small>{new Date(selected.created_at).toLocaleString("pt-BR")}</small></div><strong>{money(selected.total_amount)}</strong></div>
      {reservation && <section className="customer-payment-action" aria-label="Pagamento do pedido">
        <div>
          <strong>{reservation.expired ? "Reserva expirada" : "Aguardando pagamento"}</strong>
          <p>{reservation.expired ? "O prazo da reserva terminou." : `Tempo para pagar: ${reservation.time}`}</p>
        </div>
        {!reservation.expired && <button type="button" className="customer-resume-payment" onClick={() => void resumePayment()} disabled={resumingOrder === selected.id}>
          <CreditCard size={19}/> {resumingOrder === selected.id ? "Abrindo pagamento…" : "Continuar pagamento"}
        </button>}
        {paymentError && <p className="customer-payment-error" role="alert">{paymentError}</p>}
      </section>}
      {!reservation && paymentError && <p role="alert">{paymentError}</p>}
      <div className="customer-timeline">{[["PENDING_PAYMENT","Pedido recebido",Package],["PAID","Pagamento confirmado",CreditCard],["PROCESSING","Em preparação",Clock3],["READY_TO_SHIP","Pronto para envio",Package],["SHIPPED","Saiu para entrega / enviado",Truck],["DELIVERED","Entregue",Check]].map(([key,label,Icon],i)=>{
        const history=selected.order_status_history||[];
        const event=history.find(item=>item.status===key);
        const current=orderSteps.indexOf(selected.status);
        const done=Boolean(event)||key===selected.status||(key==="PAID"&&["PAID","PROCESSING","READY_TO_SHIP","SHIPPED","DELIVERED"].includes(selected.status));
        return <div className={"customer-step "+(done?"done":"")} key={String(key)}><span className="customer-step-dot"><Icon size={15}/></span><div><strong>{String(label)}</strong><small>{event?new Date(event.created_at).toLocaleString("pt-BR"):done?"Concluído":i<current?"Etapa não utilizada":"Aguardando"}</small></div>{i<5&&<span className="customer-step-line"/>}</div>;
      })}</div>
      <div className="customer-status-box"><strong>{displayStatus(selected.status,selected)}</strong><span>{paymentLabels[selected.payment_status]||selected.payment_status}</span></div>

      <div className="customer-detail-grid">
        <div className="customer-detail-panel"><h3>Produtos</h3><div className="customer-order-items">{(selected.order_items||[]).map(item=><div key={item.id}><span>{item.quantity}× {item.product_name}</span><strong>{money(Number(item.total_price||item.unit_price*item.quantity))}</strong></div>)}</div></div>
        <div className="customer-detail-panel"><h3>Resumo</h3><div className="customer-summary-row"><span>Subtotal</span><strong>{money(selected.subtotal_amount)}</strong></div><div className="customer-summary-row"><span>Frete</span><strong>{Number(selected.shipping_amount)>0?money(selected.shipping_amount):selected.shipping_address?.shipping_option?.service?.includes("Retirada") ? "Retirada no local" : selected.shipping_address?.shipping_option?.service?.includes("frete grátis") ? "Grátis" : "A combinar"}</strong></div>{Number(selected.discount_amount)>0&&<div className="customer-summary-row"><span>Desconto</span><strong>- {money(selected.discount_amount)}</strong></div>}<div className="customer-total"><span>Total</span><strong>{money(selected.total_amount)}</strong></div></div>
      </div>
      {selected.shipping_address&&<div className="customer-detail-panel" style={{marginTop:14}}><h3>Entrega</h3>{deliveryMessage(selected.shipping_address,selected.created_at)&&<p role="status"><strong>{deliveryMessage(selected.shipping_address,selected.created_at)}</strong></p>}<p>{selected.shipping_address.shipping_option?.service||"Entrega"} · {selected.shipping_address.address||""}{selected.shipping_address.number?", "+selected.shipping_address.number:""}{selected.shipping_address.complement?" · "+selected.shipping_address.complement:""}</p><small>{selected.shipping_address.neighborhood||""} · {selected.shipping_address.city||""}/{selected.shipping_address.state||""} · CEP {selected.shipping_address.postal_code||""}</small></div>}
      {selected.order_status_history?.length&&<div className="customer-detail-panel" style={{marginTop:14}}><h3>Histórico do pedido</h3>{selected.order_status_history.map(event=><div className="customer-summary-row" key={event.id}><span>{displayStatus(event.status,selected)}{event.note?" · "+event.note:""}</span><small>{new Date(event.created_at).toLocaleString("pt-BR")}</small></div>)}</div>}
      {tracking?.tracking_code&&<div className="customer-tracking"><Truck size={20}/><div><strong>{tracking.carrier||"Entrega"}</strong><span>{tracking.tracking_code}</span>{tracking.tracking_url&&<a href={tracking.tracking_url} target="_blank" rel="noreferrer">Acompanhar entrega ↗</a>}</div></div>}
    </div>
    :activeTab==="overview"?<div>
      <div className="customer-metrics"><div><Package/><span>Pedidos</span><strong>{orders.length}</strong></div><div><Truck/><span>Em andamento</span><strong>{activeOrders.length}</strong></div><div><CreditCard/><span>Total comprado</span><strong>{money(totalSpent)}</strong></div></div>
      {latestPaidOrder?<div className="customer-latest"><div className="customer-section-head"><div><p className="store-kicker">COMPRA MAIS RECENTE</p><h2>{latestPaidOrder.order_number}</h2></div><button onClick={()=>setSelected(latestPaidOrder)}>Ver pedido <Eye size={16}/></button></div><div className="customer-latest-meta"><span>{new Date(latestPaidOrder.created_at).toLocaleDateString("pt-BR")}</span><b>{displayStatus(latestPaidOrder.status,latestPaidOrder)}</b><strong>{money(latestPaidOrder.total_amount)}</strong></div></div>:<div className="customer-empty"><Package size={30}/><h3>Você ainda não tem pedidos.</h3><p>Faça sua primeira compra e acompanhe tudo por aqui.</p><button className="store-primary-cta" onClick={onBack}>Começar a comprar</button></div>}
    </div>
    :activeTab==="addresses"?<div className="customer-profile-panel">
      <div className="customer-detail-panel"><p className="store-kicker">ENTREGA</p><h2>Meus endereços</h2><p>Salve mais de um endereço e escolha qual será usado como padrão nas próximas compras.</p>
      {!savedAddresses.length&&<div className="customer-empty"><Truck size={25}/><p>Você ainda não tem endereços salvos.</p></div>}
      {savedAddresses.map(a=><div key={a.id} className="customer-detail-panel" style={{marginTop:12,border:"1px solid #eadfe7"}}><div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><strong>{a.label} {a.is_default&&<span>· Padrão</span>}</strong><div style={{display:"flex",gap:10,flexWrap:"wrap"}}>{!a.is_default&&<button type="button" className="customer-text-button" onClick={()=>setDefaultAddress(a.id)}>Definir padrão</button>}<button type="button" className="customer-text-button" onClick={()=>deleteAddress(a.id)}>Excluir</button></div></div><p>{a.address}, {a.number}{a.complement?", "+a.complement:""}</p><small>{a.neighborhood} · {a.city}/{a.state} · CEP {a.postal_code}</small></div>)}
      <h3 style={{marginTop:24}}>Adicionar endereço</h3><div className="customer-form"><label>Nome do endereço<input value={addressDraft.label} onChange={e=>setAddressDraft(v=>({...v,label:e.target.value}))} placeholder="Casa, trabalho..."/></label><label>Destinatário<input value={addressDraft.recipient} onChange={e=>setAddressDraft(v=>({...v,recipient:e.target.value}))} placeholder={profileName}/></label><label>CEP<input inputMode="numeric" maxLength={9} value={addressDraft.postal_code} onChange={e=>setAddressDraft(v=>({...v,postal_code:e.target.value.replace(/\D/g,"").slice(0,8)}))} onBlur={e=>lookupAddressByCep(e.target.value)} placeholder="77001-570"/>{cepLookupBusy&&<small>Localizando endereço…</small>}</label><label>Logradouro<input value={addressDraft.address} onChange={e=>setAddressDraft(v=>({...v,address:e.target.value}))}/></label><label>Número<input value={addressDraft.number} onChange={e=>setAddressDraft(v=>({...v,number:e.target.value}))}/></label><label>Complemento<input value={addressDraft.complement} onChange={e=>setAddressDraft(v=>({...v,complement:e.target.value}))}/></label><label>Bairro<input value={addressDraft.neighborhood} onChange={e=>setAddressDraft(v=>({...v,neighborhood:e.target.value}))}/></label><label>Cidade<input value={addressDraft.city} onChange={e=>setAddressDraft(v=>({...v,city:e.target.value}))}/></label><label>UF<input maxLength={2} value={addressDraft.state} onChange={e=>setAddressDraft(v=>({...v,state:e.target.value.toUpperCase()}))}/></label><button className="store-primary-cta" type="button" onClick={saveAddressDraft} disabled={addressBusy}><Save size={16}/>{addressBusy?"Salvando…":"Salvar endereço"}</button></div>
      </div></div>
    :activeTab==="gifts"?<div className="customer-profile-panel customer-gifts-panel">
      <div className="customer-detail-panel"><p className="store-kicker">MIMOS VIOLETTA</p><h2>Meus mimos</h2>
        <p>Ganhe mimos ao atingir o valor mínimo em um único pedido. A conta considera os produtos após descontos, sem incluir o frete.</p>
        <div className="customer-metrics"><div><Gift/><span>Mimos conquistados</span><strong>{completedGiftClaims.length}</strong></div><div><ShieldCheck/><span>Tipos de mimo conquistados</span><strong>{achievedGiftIds.size}</strong></div></div>
        {nextGift?<div className="cart-gift-progress"><strong>Próximo mimo: {nextGift.gift_name}</strong><p>Ganhe um mimo em pedidos a partir de {money(Number(nextGift.threshold_amount))}.</p><p>{giftMissing>0?`Faltam ${money(giftMissing)} em relação à sua maior compra confirmada. O valor mínimo vale para cada pedido.`:"Você já alcançou esse valor em uma compra. A conquista depende da confirmação e das condições da campanha."}</p><progress value={Math.min(giftProgressBase,Number(nextGift.threshold_amount))} max={Math.max(1,Number(nextGift.threshold_amount))}/></div>:<p>{availableGiftMissions.length?"Você já ganhou todos os mimos disponíveis!":"Nenhum novo mimo está disponível no momento."}</p>}
        {availableGiftMissions.length>0&&<div className="customer-gift-list">{availableGiftMissions.map(mission=><div key={mission.id} className="customer-gift-row"><Gift size={18}/><div><strong>{mission.gift_name}</strong><p>Valor mínimo por pedido: {money(Number(mission.threshold_amount))}</p></div><span>{achievedGiftIds.has(mission.id)?"Conquistado":"Disponível"}</span></div>)}</div>}
      </div>
    </div>
    :activeTab==="orders"?<div>
      <div className="customer-orders-toolbar"><input aria-label="Buscar pelo número do pedido" placeholder="Buscar por número do pedido..." value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filtrar pedidos por status" value={orderFilter} onChange={e=>setOrderFilter(e.target.value)}><option value="ALL">Todos os status</option>{Object.entries(statusLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
      {!filteredOrders.length?<div className="customer-empty"><Package size={28}/><h3>Nenhum pedido encontrado.</h3><p>Tente alterar a busca ou o filtro.</p></div>:<div className="customer-orders-list">{filteredOrders.map(order=><button className="customer-order-row" key={order.id} onClick={()=>setSelected(order)}><span className="customer-order-icon"><Package size={19}/></span><span className="customer-order-main"><strong>{order.order_number}</strong><small>{new Date(order.created_at).toLocaleDateString("pt-BR")} · {displayStatus(order.status,order)}</small></span><strong>{money(order.total_amount)}</strong><span className="customer-order-arrow">›</span></button>)}</div>}
    </div>
    :<div className="customer-profile-panel"><div className="customer-detail-panel"><p className="store-kicker">DADOS DA CONTA</p><h2>Meu perfil</h2><div className="customer-form"><label>Nome completo<input value={profileName} onChange={e=>setProfileName(e.target.value)} autoComplete="name"/></label><label>WhatsApp<input value={profilePhone} onChange={e=>setProfilePhone(e.target.value)} autoComplete="tel"/></label><label>Data de nascimento<input type="date" value={profileBirthday} onChange={e=>setProfileBirthday(e.target.value)} autoComplete="bday"/></label><label>E-mail<input value={session.user.email||""} readOnly/></label><label style={{display:"flex",flexDirection:"row",alignItems:"flex-start",gap:10,fontWeight:400,lineHeight:1.5}}><input type="checkbox" checked={marketingConsent} onChange={e=>setMarketingConsent(e.target.checked)} style={{width:18,height:18,marginTop:2,flexShrink:0}}/><span>Quero receber novidades, promoções e ofertas especiais da Violetta, incluindo uma surpresa no meu aniversário. Posso cancelar esse recebimento quando quiser.</span></label><button className="store-primary-cta" onClick={saveProfile} disabled={profileBusy}><Save size={16}/>{profileBusy?"Salvando…":"Salvar dados"}</button></div></div><div className="customer-detail-panel"><p className="store-kicker">BOAS-VINDAS VIOLETTA</p><h2>Meu cupom de primeira compra</h2><p>{welcomeMessage||"Estamos verificando seu benefício."}</p>{welcomeCoupon&&<div className="customer-security-badge"><Gift size={17}/><strong>{welcomeCoupon}</strong><button type="button" onClick={()=>{navigator.clipboard?.writeText(welcomeCoupon);toast.success("Código copiado");}}>Copiar cupom</button></div>}<button type="button" className="secondary" onClick={()=>setWelcomeRefresh(v=>v+1)}>Consultar meu cupom</button></div><CustomerCpf key={session.user.id} customerId={session.user.id} onSaved={()=>setWelcomeRefresh(v=>v+1)}/><div className="customer-detail-panel"><p className="store-kicker">SEGURANÇA</p><h2>Sua conta</h2><p>{connectedGoogle?"Você pode usar sua conta Google para acessar a Violetta. Se precisar, também pode recuperar uma senha no seu e-mail cadastrado.":"Você pode sair da conta a qualquer momento ou usar a recuperação de senha na tela de login."}</p><div className="customer-security-badge"><LockKeyhole size={17}/><span>{connectedGoogle?"Conta vinculada ao Google":"Autenticação por e-mail e senha"}</span></div><button className="customer-logout customer-logout-wide" onClick={async()=>{await customerSupabase?.auth.signOut();setSelected(null);}}><LogOut size={16}/> Sair da conta</button></div></div>}
  </section></main>;
}
