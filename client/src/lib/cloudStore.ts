import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { makeSyncPlan } from "./cloudStoreSync";
import { isSupabaseConfigured, supabase } from "./supabase";

const tableFields: Record<string, string[]> = {
  products: ["id", "name", "category", "material", "productType", "finishColor", "style", "occasions", "size", "tags", "cost", "price", "pixPrice", "compareAtPrice", "discountPercent", "installmentCount", "stock", "imageUrl", "imageUrls"],
  clients: ["id", "name", "phone", "email", "birthday", "preferences"],
  sales: ["id", "date", "productId", "clientId", "amount", "payment", "discount", "channel", "quantity"],
  cash_entries: ["id", "date", "type", "category", "description", "amount"],
  promotions: ["id", "name", "type", "value", "code", "ends", "active", "uses"],
};

export const toDb = (table: string, value: Record<string, unknown>, ownerId: string) => {
  const allowed = tableFields[table] ?? Object.keys(value);
  const row: Record<string, unknown> = { owner_id: ownerId };
  for (const field of allowed) {
    if (field === "id") row.id = value.id;
    else if (field === "productId") row.product_id = value[field];
    else if (field === "clientId") row.client_id = value[field];
    else row[field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)] = value[field];
  }
  return row;
};

export const fromDb = (table: string, row: Record<string, any>) => {
  const value: Record<string, any> = {};
  for (const field of tableFields[table] ?? Object.keys(row)) {
    if (field === "id") value.id = row.id;
    else if (field === "productId") value.productId = row.product_id;
    else if (field === "clientId") value.clientId = row.client_id;
    else value[field] = row[field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)];
  }
  return value;
};

function readLocal<T>(key: string, initial: T) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    return Array.isArray(parsed) ? parsed as T : initial;
  } catch {
    return initial;
  }
}

export function useSyncedCollection<T extends Record<string, any>>(
  table: string,
  localKey: string,
  initial: T[],
  ownerId?: string,
): [T[], Dispatch<SetStateAction<T[]>>, boolean] {
  const [value, setValue] = useState<T[]>(() => (!isSupabaseConfigured ? readLocal(localKey, initial) : []));
  const [ready, setReady] = useState(!isSupabaseConfigured || !ownerId);
  const [serverLoadSucceeded, setServerLoadSucceeded] = useState(!isSupabaseConfigured || !ownerId);
  const [baseline, setBaseline] = useState<T[] | null>(null);
  const scopeRef=useRef<{table:string;ownerId?:string}|null>(null);
  const inFlightRef=useRef<object|null>(null);
  const loadedScopeRef=useRef<object|null>(null);
  const [syncCycle,setSyncCycle]=useState(0);
  const [halted,setHalted]=useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) localStorage.setItem(localKey, JSON.stringify(value));
  }, [localKey, value]);

  useEffect(() => {
    let cancelled = false;
    const scope={table,ownerId};scopeRef.current=scope;loadedScopeRef.current=null;setHalted(false);
    const client = supabase;
    if (!client) {
      setServerLoadSucceeded(true);
      setReady(true);
      return;
    }
    setServerLoadSucceeded(false);
    setReady(false);
    setBaseline(null);
    if (!ownerId) {
      setValue([]);
      return;
    }
    (async () => {
      const { data, error } = await client.from(table).select("*").eq("owner_id", ownerId).order("id");
      if (error) throw error;
      if (cancelled) return;
      const loaded = (data || []).map((row) => fromDb(table, row)) as T[];
      loadedScopeRef.current=scope;
      setValue(loaded);
      setBaseline(loaded);
      setServerLoadSucceeded(true);
      setReady(true);
    })().catch((error) => {
      console.error(`Falha ao carregar ${table} no Supabase`, error);
      if(!cancelled){setHalted(true);setReady(true);toast.error("Não foi possível carregar os dados da gestão",{description:"Recarregue a página antes de editar."});}
    });
    return()=>{cancelled=true;if(scopeRef.current===scope)scopeRef.current=null;};
  }, [table, ownerId]);

  useEffect(()=>{
 const client=supabase,scope=scopeRef.current;
 if(!client||!ownerId||!ready||!serverLoadSucceeded||!baseline||halted||!scope||scope.table!==table||scope.ownerId!==ownerId||loadedScopeRef.current!==scope||inFlightRef.current===scope)return;
 const changes=makeSyncPlan(baseline,value);if(!changes.changed.length&&!changes.deleted.length)return;
 inFlightRef.current=scope;
 const conflictError=()=>new Error("Os dados foram alterados em outra sessão. Atualize a página antes de continuar.");
 const assertCurrentScope=()=>{if(scopeRef.current!==scope)throw new Error("Sessão alterada.");};
 const sync=async()=>{
   const {data:current,error:readError}=await client.from(table).select("*").eq("owner_id",ownerId);if(readError)throw readError;assertCurrentScope();
   const serverRows=new Map((current||[]).map(row=>[String(row.id),row]));const serverValues=(current||[]).map(row=>fromDb(table,row));const plan=makeSyncPlan(baseline,value,serverValues);if(plan.conflicts.length)throw conflictError();
   let writes=0;
   for(const item of plan.deleted){assertCurrentScope();const row=serverRows.get(String(item.id));if(!row)continue;if(typeof row.updated_at!=="string")throw conflictError();const {error,data}=await client.from(table).delete().eq("owner_id",ownerId).eq("id",item.id).eq("updated_at",row.updated_at).select("id");if(error)throw error;if(data?.length!==1)throw conflictError();writes++;}
   for(const item of plan.changed){assertCurrentScope();const row=serverRows.get(String(item.id)),desired=toDb(table,item,ownerId);if(!row){const {error}=await client.from(table).insert(desired);if(error)throw error;}else{if(typeof row.updated_at!=="string")throw conflictError();const {id:_id,owner_id:_owner,...fields}=desired;const {error,data}=await client.from(table).update(fields).eq("owner_id",ownerId).eq("id",item.id).eq("updated_at",row.updated_at).select("id");if(error)throw error;if(data?.length!==1)throw conflictError();}writes++;}
   if(scopeRef.current===scope){setBaseline(value);if(writes)toast.success("Alterações da gestão confirmadas no banco");}
 };
 void sync().catch(error=>{console.error(`Falha ao sincronizar ${table}`,error);if(scopeRef.current===scope){setHalted(true);toast.error("Não foi possível confirmar todas as alterações",{description:"Parte da operação pode ter sido salva. Recarregue os dados antes de editar novamente.",duration:12000});}}).finally(()=>{if(inFlightRef.current===scope)inFlightRef.current=null;if(scopeRef.current===scope)setSyncCycle(c=>c+1);});
},[table,ownerId,ready,serverLoadSucceeded,value,baseline,halted,syncCycle]);

  const editValue:Dispatch<SetStateAction<T[]>>=useCallback(next=>{if(isSupabaseConfigured&&(!ready||!serverLoadSucceeded||halted||!scopeRef.current||scopeRef.current.ownerId!==ownerId||scopeRef.current.table!==table||loadedScopeRef.current!==scopeRef.current)){toast.error("Dados da gestão indisponíveis para edição",{description:"Recarregue a página para atualizar o estado do banco."});return;}setValue(next);},[ready,serverLoadSucceeded,halted,ownerId,table]);return [value,editValue,ready&&!halted];
}

export async function createManualSale(input: {
  date: string;
  productId: number;
  clientId: number;
  amount: number;
  payment: string;
  discount?: number;
  quantity?: number;
}) {
  if (!supabase) throw new Error("Supabase indisponível");
  const { data, error } = await supabase.rpc("create_manual_sale", {
    p_date: input.date,
    p_product_id: input.productId,
    p_client_id: input.clientId,
    p_amount: input.amount,
    p_payment: input.payment,
    p_discount: input.discount ?? 0,
    p_quantity: input.quantity ?? 1,
  });
  if (error) throw error;
  return {
    sale: fromDb("sales", data.sale) as any,
    cash: fromDb("cash_entries", data.cash) as any,
    product: fromDb("products", data.product) as any,
  };
}

export async function adjustProductStock(productId: number, delta: number, reason = "Ajuste manual") {
  if (!supabase) throw new Error("Supabase indisponível");
  const { data, error } = await supabase.rpc("adjust_product_stock", {
    p_product_id: productId,
    p_delta: delta,
    p_reason: reason,
  });
  if (error) throw error;
  return fromDb("products", data) as any;
}

export async function deleteManualSale(saleId: number) {
  if (!supabase) throw new Error("Supabase indisponível");
  const { data, error } = await supabase.rpc("delete_manual_sale", { p_sale_id: saleId });
  if (error) throw error;
  return data as { sale_id: number; cash_id: number | null; product_id: number | null };
}
