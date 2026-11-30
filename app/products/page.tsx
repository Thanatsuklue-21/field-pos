"use client";
import AuthGate from "@/components/auth-gate";
import ModalFocus from "@/components/modal-focus";
import {useEffect,useMemo,useRef,useState} from "react";
import {api,type Session} from "@/lib/api-client";
import {operatorErrorFallback} from "@/lib/operator-error-language.mjs";
import {prepareProductCreateIntent,readProductCreateIntent,sendProductCreateIntent,type ProductCreateIntent} from "@/lib/product-create-recovery";
import {ImagePlus,Layers3,Pencil,Plus,Search,Trash2,X} from "lucide-react";

type P={id:string;name:string;category:string;prepBaseId:string;price:number;enabled:boolean;image?:string;archived:boolean;archivedReason?:string;archivedAt?:number|null;variants:{label:string}[]};
type Category={id:string;name:string;enabled:boolean;previousName?:string};
type PrepBase={id:string;label:string;enabled:boolean;ingredientIds:string[];batchMode:"NONE"|"SEQUENTIAL"|"COMBINED"};
type Ingredient={id:string;name:string;unit:string};

async function compressMenuImage(file:File){
  if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("รองรับเฉพาะ JPG, PNG หรือ WebP");
  const bitmap=await createImageBitmap(file);let scale=Math.min(1,900/Math.max(bitmap.width,bitmap.height));
  for(let attempt=0;attempt<6;attempt++){
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext("2d")!.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const dataUrl=canvas.toDataURL("image/webp",Math.max(.55,.82-attempt*.05));
    if(Math.ceil((dataUrl.length-dataUrl.indexOf(",")-1)*.75)<=180000){bitmap.close();return dataUrl}
    scale*=.78;
  }
  bitmap.close();throw new Error("รูปมีขนาดใหญ่เกินไป กรุณาเลือกรูปอื่น");
}

export default function Products(){return <AuthGate>{s=><ProductsView session={s}/>}</AuthGate>}
function ProductsView({session}:{session:Session}){
  const [products,setProducts]=useState<P[]>([]),[q,setQ]=useState(""),[tab,setTab]=useState<"active"|"archived">("active"),[edit,setEdit]=useState<(Partial<P>&{variantDraft?:{label:string;from?:string}[]})|null>(null),[del,setDel]=useState<P|null>(null),[archiveReason,setArchiveReason]=useState(""),[busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[pendingImage,setPendingImage]=useState("");
  const [categories,setCategories]=useState<Category[]>([]),[prepBases,setPrepBases]=useState<PrepBase[]>([]),[ingredients,setIngredients]=useState<Ingredient[]>([]),[structureOpen,setStructureOpen]=useState(false);
  const [pendingProductCreate,setPendingProductCreate]=useState<ProductCreateIntent|null>(null),[productCreateRecoveryBlocked,setProductCreateRecoveryBlocked]=useState(false);
  const productRecoveryRef=useRef(false);
  const admin=session.user.role==="admin";
  const load=()=>Promise.all([
    api<{products:P[];categories:Category[];prepBases:PrepBase[]}>("/api/admin/products"),
    api<{categories:Category[];prepBases:PrepBase[];ingredients:Ingredient[]}>("/api/admin/menu-structure")
  ]).then(([p,s])=>{setProducts(p.products);setCategories(s.categories.map(x=>({...x,previousName:x.name})));setPrepBases(s.prepBases);setIngredients(s.ingredients)});
  useEffect(()=>{if(admin)load().catch(()=>{})},[admin]);
  const rows=useMemo(()=>products.filter(x=>x.archived===(tab==="archived")&&(x.name+" "+x.category).toLowerCase().includes(q.toLowerCase())),[products,q,tab]);

  function productError(code:string){
    const map:Record<string,string>={
      invalid_product:"ข้อมูลเมนูไม่ถูกต้อง · ตรวจชื่อ หมวด และราคา",
      invalid_request_key:"ระบบสร้างรหัสป้องกันเมนูซ้ำไม่สำเร็จ",
      menu_category_not_found:"ไม่พบหมวดที่เลือก กรุณาตรวจ Category Master",
      prep_base_not_found:"ไม่พบฐานการเตรียมที่เลือก",
      invalid_menu_image:"รูปเมนูไม่ถูกต้อง · รองรับ JPG, PNG หรือ WebP",
      menu_image_too_large:"รูปเมนูใหญ่เกิน 180 KB หลังบีบอัด",
      pending_product_create_exists:"มีการสร้างเมนูก่อนหน้าที่ยังไม่ทราบผล · ต้องตรวจรายการเดิมก่อน",
      product_create_ack_unknown:"Server ยังยืนยันเมนูที่สร้างก่อนหน้าไม่ครบ · ระบบเก็บ Request เดิมไว้ ห้ามสร้างเมนูใหม่แทน",
      product_create_recovery_unavailable:"อ่าน/บันทึกข้อมูลป้องกันเมนูซ้ำไม่ได้ · ระบบหยุดการสร้างเมนูใหม่ชั่วคราว",
      network_unavailable:"การเชื่อมต่อขาดระหว่างสร้างเมนู · ยังไม่ทราบผล ระบบเก็บรายการเดิมไว้และจะตรวจซ้ำ",
      offline_write_blocked:"ออฟไลน์อยู่ · ระบบเก็บรายการเดิมไว้และจะตรวจเมื่อเชื่อมต่อ",
      request_key_conflict:"Request เดิมถูกผูกกับข้อมูลหรือผู้ใช้อื่น · หยุดสร้างเมนูใหม่และตรวจรายการเดิม"
    };
    return map[code]||operatorErrorFallback(code,"เมนู");
  }

  async function submitProductIntent(intent:ProductCreateIntent,recovery=false){
    if(productRecoveryRef.current)return null;
    productRecoveryRef.current=true;setBusy(true);setMsg("");
    try{
      const result=await sendProductCreateIntent(intent,body=>api<any>("/api/admin/products",{method:"POST",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify(body)}));
      setPendingProductCreate(null);setProductCreateRecoveryBlocked(false);setEdit(null);setPendingImage("");
      const success=(recovery?"ตรวจรายการสร้างเมนูเดิมแล้ว · ":"")+"สร้างเมนู Draft แล้ว · "+String(result.product?.name||intent.body.name)+(result.product?.image?" · บันทึกรูปแล้ว":"");
      setMsg(success);
      await load().catch(()=>setMsg(success+" · แต่โหลดรายการล่าสุดไม่สำเร็จ กรุณารีเฟรช"));
      return result;
    }catch(e:any){
      try{setPendingProductCreate(readProductCreateIntent(session.user.id));setProductCreateRecoveryBlocked(false)}
      catch{setProductCreateRecoveryBlocked(true)}
      setMsg(productError(e?.message||"product_create_ack_unknown"));
      return null;
    }finally{productRecoveryRef.current=false;setBusy(false)}
  }

  async function recoverProductCreate(){
    if(productRecoveryRef.current)return;
    let intent:ProductCreateIntent|null=null;
    try{intent=readProductCreateIntent(session.user.id);setPendingProductCreate(intent);setProductCreateRecoveryBlocked(false)}
    catch{setProductCreateRecoveryBlocked(true);setMsg(productError("product_create_recovery_unavailable"));return}
    if(!intent)return;
    if(typeof navigator!=="undefined"&&!navigator.onLine){setMsg("มีเมนูเดิมรอตรวจ · ไม่ต้องสร้างซ้ำ เมื่อออนไลน์ระบบจะตรวจ Request เดิม");return}
    await submitProductIntent(intent,true);
  }

  useEffect(()=>{
    if(!admin)return;
    let disposed=false;
    const recover=()=>{if(!disposed)recoverProductCreate().catch(()=>{})};
    const visible=()=>{if(document.visibilityState==="visible")recover()};
    recover();
    window.addEventListener("online",recover);window.addEventListener("focus",recover);document.addEventListener("visibilitychange",visible);
    return()=>{disposed=true;window.removeEventListener("online",recover);window.removeEventListener("focus",recover);document.removeEventListener("visibilitychange",visible)};
  },[admin,session.user.id,session.csrf]);

  async function chooseImage(file?:File){if(!file)return;setMsg("");try{setPendingImage(await compressMenuImage(file))}catch(e:any){setMsg(operatorErrorFallback(e?.message,"เมนู"))}}
  async function save(){
    if(!edit)return;
    if(!edit.id){
      if(productCreateRecoveryBlocked){setMsg(productError("product_create_recovery_unavailable"));return}
      let existing:ProductCreateIntent|null=null;
      try{existing=readProductCreateIntent(session.user.id)}
      catch{setProductCreateRecoveryBlocked(true);setMsg(productError("product_create_recovery_unavailable"));return}
      if(existing){setPendingProductCreate(existing);await submitProductIntent(existing,true);return}
      try{
        const body={requestKey:crypto.randomUUID(),name:String(edit.name||"").trim(),category:String(edit.category||"").trim(),prepBaseId:String(edit.prepBaseId||""),price:Number(edit.price),imageDataUrl:pendingImage||""};
        const intent=prepareProductCreateIntent(session.user.id,body);
        setPendingProductCreate(intent);
        await submitProductIntent(intent,false);
      }catch(e:any){setMsg(productError(e?.message||"product_create_recovery_unavailable"));if(e?.message==="product_create_recovery_unavailable")setProductCreateRecoveryBlocked(true)}
      return;
    }
    setBusy(true);setMsg("");
    try{
      const id=edit.id,vd=edit.variantDraft,payload:any={name:edit.name,category:edit.category,prepBaseId:edit.prepBaseId||"",price:Number(edit.price),enabled:!!edit.enabled};if(vd&&JSON.stringify(vd.map(v=>[v.label.trim(),v.from??null]))!==JSON.stringify((edit.variants||[]).map((v:any)=>[v.label,v.label])))payload.variantLabels=vd.map(v=>v.from?{label:v.label.trim(),from:v.from}:v.label.trim());
      await api("/api/admin/products/"+encodeURIComponent(id),{method:"PATCH",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify(payload)});
      if(pendingImage)await api("/api/admin/products/"+encodeURIComponent(id)+"/image",{method:"POST",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify({dataUrl:pendingImage})});
      setEdit(null);setPendingImage("");await load();
    }catch(e:any){
      const map:Record<string,string>={price_required_before_enable:"เมนูที่เปิดขายต้องมีราคามากกว่า 0 บาท",recipe_required_before_enable:"ต้องมีสูตรครบทุกระดับหวานก่อนเปิดขาย · ปิดขายไว้ก่อน แล้วไปใส่สูตรที่หน้า สูตร",invalid_variant_labels:"ชื่อระดับหวานต้องไม่ซ้ำ ไม่ว่าง และมี 1–6 รายการ",variant_has_sales:"ลบระดับหวานที่เคยขายแล้วไม่ได้ · เปลี่ยนชื่อแทนได้",menu_category_not_found:"ไม่พบหมวดที่เลือก กรุณาตรวจ Category Master",prep_base_not_found:"ไม่พบฐานการเตรียมที่เลือก"};
      setMsg(map[e.message]||e.message);
    }finally{setBusy(false)}
  }
  function moveCategory(index:number,delta:number){const next=[...categories],target=index+delta;if(target<0||target>=next.length)return;[next[index],next[target]]=[next[target],next[index]];setCategories(next)}
  function moveBase(index:number,delta:number){const next=[...prepBases],target=index+delta;if(target<0||target>=next.length)return;[next[index],next[target]]=[next[target],next[index]];setPrepBases(next)}
  async function saveStructure(){
    setBusy(true);setMsg("");
    try{
      await api("/api/admin/menu-structure",{method:"PATCH",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify({categories,prepBases})});
      setStructureOpen(false);setMsg("บันทึกหมวดเมนูและฐานการเตรียมแล้ว");await load();
    }catch(e:any){const map:Record<string,string>={invalid_menu_category:"ชื่อหมวดซ้ำหรือไม่ถูกต้อง",invalid_prep_base:"ข้อมูลฐานการเตรียมไม่ถูกต้อง",invalid_prep_batch_mode:"Batch Mode ไม่ถูกต้อง",prep_base_ingredient_missing:"มีวัตถุดิบฐานที่ไม่มีใน Stock Master"};setMsg(map[e.message]||e.message)}
    finally{setBusy(false)}
  }
  async function archive(){if(!del||archiveReason.trim().length<3)return;setBusy(true);try{await api("/api/admin/products/"+encodeURIComponent(del.id),{method:"DELETE",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify({reason:archiveReason.trim()})});setDel(null);setArchiveReason("");await load()}finally{setBusy(false)}}
  async function restore(product:P){if(!window.confirm("กู้คืน "+product.name+" เป็น Draft? เมนูจะยังไม่เปิดขายจนกว่าจะตรวจสูตรและต้นทุน"))return;setBusy(true);try{await api("/api/admin/products/"+encodeURIComponent(product.id)+"/restore",{method:"POST",headers:{"X-CSRF-Token":session.csrf},body:"{}"});await load()}finally{setBusy(false)}}
  async function purge(product:P){if(!window.confirm("ลบ "+product.name+" ถาวร?\nทำได้เฉพาะเมนูทดลองที่ไม่เคยขายและไม่มี Cost History"))return;setBusy(true);setMsg("");try{await api("/api/admin/products/"+encodeURIComponent(product.id)+"/purge",{method:"DELETE",headers:{"X-CSRF-Token":session.csrf},body:JSON.stringify({confirm:"DELETE"})});setMsg("ลบเมนูทดลองแล้ว");await load()}catch(e:any){setMsg(e.message==="product_has_sales_archive_instead"?"เมนูนี้มีประวัติขายแล้ว จึงลบถาวรไม่ได้ ให้เก็บ/Archive แทน":e.message==="product_has_cost_history_archive_instead"?"เมนูนี้มีประวัติต้นทุนแล้ว จึงลบถาวรไม่ได้":e.message)}finally{setBusy(false)}}
  if(!admin)return <div className="grid h-full place-items-center text-sm text-slate-500">Admin permission required</div>;
  return <section className="flex h-full flex-col p-3 sm:p-5 md:p-7">
    <header className="mb-3 flex flex-wrap items-end justify-between gap-3 sm:mb-5"><div><p className="gold m-0 text-[9px] font-bold tracking-[.26em] sm:text-[10px]">CATALOG</p><h1 className="m-0 mt-1 text-xl font-semibold tracking-wide sm:text-2xl">PRODUCT MANAGEMENT</h1><p className="mt-1 text-xs text-slate-500">Admin จัดเมนู หมวด และฐานการเตรียม Queue ได้เอง</p></div><div className="flex flex-wrap gap-2"><button onClick={()=>setStructureOpen(true)} className="flex min-h-11 items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-xs font-bold"><Layers3 size={15}/>หมวด / Prep Base</button><button disabled={busy||!!pendingProductCreate||productCreateRecoveryBlocked} onClick={()=>{setEdit({name:"",category:categories.find(x=>x.enabled)?.name||"OTHER",prepBaseId:"",price:0,enabled:false,image:""});setPendingImage("")}} className="flex min-h-11 items-center gap-2 rounded-full bg-[#d4af37] px-4 text-sm font-bold text-black disabled:opacity-40"><Plus size={16}/>เพิ่มเมนู</button></div></header>
    {(pendingProductCreate||productCreateRecoveryBlocked)&&<div role="status" aria-live="polite" aria-atomic="true" className="mb-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"><div className="flex flex-wrap items-center justify-between gap-2"><div><b>{productCreateRecoveryBlocked?"ระบบป้องกันเมนูซ้ำใช้งานไม่ได้":"มีการสร้างเมนูเดิมรอยืนยัน"}</b><p className="mt-1">{productCreateRecoveryBlocked?"ระบบหยุดสร้างเมนูใหม่จนกว่าจะอ่าน recovery storage ได้":"ห้ามสร้างเมนูใหม่แทน · ระบบจะใช้ Request เดิมจนกว่าจะรู้ผลแน่ชัด"}</p></div>{pendingProductCreate&&<button disabled={busy} onClick={()=>recoverProductCreate()} className="min-h-11 rounded-xl bg-amber-900 px-4 font-bold text-white disabled:opacity-40">ตรวจรายการเดิม</button>}</div></div>}
    {msg&&<div className="mb-3 flex items-start justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm"><span>{msg}</span><button onClick={()=>setMsg("")} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" aria-label="ปิดข้อความ"><X size={16}/></button></div>}<div className="mb-4 grid gap-3 md:grid-cols-[auto_1fr]"><div className="glass flex rounded-full p-1"><button onClick={()=>setTab("active")} className={"min-h-11 rounded-full px-4 py-2 text-xs "+(tab==="active"?"bg-[#d4af37] font-bold text-black":"text-slate-600")}>เมนูใช้งาน</button><button onClick={()=>setTab("archived")} className={"min-h-11 rounded-full px-4 py-2 text-xs "+(tab==="archived"?"bg-[#d4af37] font-bold text-black":"text-slate-600")}>เมนูที่ตัดออก</button></div><div className="glass flex items-center gap-3 rounded-full px-4 py-3"><Search size={18} className="text-slate-500"/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="ค้นหาสินค้า" className="w-full bg-transparent outline-none"/></div></div>
    <div className="glass card soft-scroll flex-1 overflow-auto p-2"><table className="w-full text-sm"><thead className="sticky top-0 bg-slate-100 text-left text-[10px] uppercase tracking-widest text-slate-500"><tr><th className="p-4">Name</th><th>Category</th><th>Price</th><th>Status / Reason</th><th></th></tr></thead><tbody>{rows.map(x=><tr key={x.id} className="border-t border-slate-200"><td className="p-4"><div className="flex items-center gap-3">{x.image?<img src={x.image} alt="" className="h-12 w-12 rounded-xl object-cover"/>:<div className="grid h-12 w-12 place-items-center rounded-xl bg-slate-100 text-slate-400"><ImagePlus size={18}/></div>}<div className="font-medium">{x.name}<small className="block text-slate-400">{x.variants.map(v=>v.label).join(", ")}</small></div></div></td><td className="text-slate-600">{x.category||"—"}</td><td>฿{x.price.toFixed(0)}</td><td>{x.archived?<div><span className="rounded-full bg-red-400/10 px-3 py-1 text-xs text-red-600">ARCHIVED</span><small className="mt-2 block max-w-sm text-slate-600">{x.archivedReason||"ไม่ระบุเหตุผล"}{x.archivedAt?" · "+new Date(x.archivedAt).toLocaleDateString("th-TH"):""}</small></div>:<span className={"rounded-full px-3 py-1 text-xs "+(x.enabled?"bg-emerald-400/10 text-emerald-700":"bg-amber-400/10 text-amber-700")}>{x.enabled?"ACTIVE":"DRAFT/OFF"}</span>}</td><td>{x.archived?<div className="flex flex-wrap gap-2"><button disabled={busy} onClick={()=>restore(x)} className="min-h-11 rounded-full border border-amber-400/30 px-3 py-2 text-[10px] font-bold text-amber-700">RESTORE AS DRAFT</button><button disabled={busy} onClick={()=>purge(x)} className="min-h-11 rounded-full border border-red-300 px-3 py-2 text-[10px] font-bold text-red-600">ลบถาวร (ทดลอง)</button></div>:<div className="flex gap-2"><button aria-label={"แก้เมนู "+x.name} onClick={()=>{setEdit({...x,variantDraft:x.variants.map(v=>({label:v.label,from:v.label}))});setPendingImage("")}} className="grid h-11 w-11 place-items-center rounded-full border border-slate-200"><Pencil size={15}/></button><button aria-label={"เก็บเมนู "+x.name} onClick={()=>{setDel(x);setArchiveReason("")}} className="grid h-11 w-11 place-items-center rounded-full border border-red-400/20 text-red-600"><Trash2 size={15}/></button></div>}</td></tr>)}</tbody></table>{rows.length===0&&<p className="p-8 text-center text-sm text-slate-500">ไม่พบรายการในหมวดนี้</p>}</div>
    {structureOpen&&<div className="field-modal-overlay fixed inset-0 z-[70] grid place-items-center overflow-auto bg-black/70"><ModalFocus labelId="product-structure-title" onEscape={busy?undefined:()=>setStructureOpen(false)} className="field-modal-panel glass card soft-scroll my-4 w-full max-w-3xl overflow-auto p-4 sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="gold text-[10px] tracking-[.25em]">MENU STRUCTURE</p><h3 id="product-structure-title" className="mt-1 text-xl">หมวดเมนู &amp; Prep Base</h3><p className="mt-1 text-xs text-slate-500">ลำดับหมวดมีผลกับแท็บ POS · Prep Base มีผลกับแผนเตรียมใน Queue</p></div><button disabled={busy} aria-label="ปิดหมวดและ Prep Base" onClick={()=>setStructureOpen(false)} className="grid h-11 w-11 place-items-center rounded-xl disabled:opacity-40"><X/></button></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-[20px] border border-slate-200 bg-white p-3"><div className="flex items-center justify-between"><div><b className="text-sm">Category Master</b><p className="text-[11px] text-slate-500">เปลี่ยนชื่อจะย้ายเมนูในหมวดเดิมให้ทั้งหมด</p></div><button onClick={()=>setCategories([...categories,{id:"cat_"+Date.now(),name:"หมวดใหม่",enabled:true,previousName:""}])} className="rounded-full border px-3 py-2 text-xs"><Plus size={13} className="mr-1 inline"/>เพิ่ม</button></div><div className="mt-3 space-y-2">{categories.map((row,index)=>{const used=products.some(p=>p.category===row.name);return <div key={row.id} className="rounded-2xl bg-slate-50 p-3"><div className="grid grid-cols-[1fr_auto] gap-2"><input value={row.name} onChange={e=>setCategories(categories.map((x,i)=>i===index?{...x,name:e.target.value}:x))} className="rounded-xl border bg-white px-3 py-2 text-sm"/><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.enabled} onChange={e=>setCategories(categories.map((x,i)=>i===index?{...x,enabled:e.target.checked}:x))}/>เปิด</label></div><div className="mt-2 flex items-center justify-between"><small className="text-slate-500">{used?"มีเมนูใช้งานในหมวดนี้":"ยังไม่มีเมนู"}</small><div className="flex gap-1"><button onClick={()=>moveCategory(index,-1)} className="min-h-11 min-w-11 rounded-lg border px-3 py-2 text-xs">↑</button><button onClick={()=>moveCategory(index,1)} className="min-h-11 min-w-11 rounded-lg border px-3 py-2 text-xs">↓</button>{!used&&categories.length>1&&<button onClick={()=>setCategories(categories.filter((_,i)=>i!==index))} className="min-h-11 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-600">ลบ</button>}</div></div></div>})}</div></div>
        <div className="rounded-[20px] border border-slate-200 bg-white p-3"><div className="flex items-center justify-between"><div><b className="text-sm">Prep Base Master</b><p className="text-[11px] text-slate-500">กำหนดฐานที่ใช้จัดกลุ่มคิวและวัตถุดิบฐาน</p></div><button onClick={()=>setPrepBases([...prepBases,{id:"BASE_"+Date.now(),label:"NEW BASE",enabled:true,ingredientIds:[],batchMode:"SEQUENTIAL"}])} className="rounded-full border px-3 py-2 text-xs"><Plus size={13} className="mr-1 inline"/>เพิ่ม</button></div><div className="mt-3 space-y-2">{prepBases.map((row,index)=>{const used=products.some(p=>p.prepBaseId===row.id);return <div key={row.id} className="rounded-2xl bg-slate-50 p-3"><div className="grid grid-cols-[1fr_auto] gap-2"><input value={row.label} onChange={e=>setPrepBases(prepBases.map((x,i)=>i===index?{...x,label:e.target.value}:x))} className="rounded-xl border bg-white px-3 py-2 text-sm"/><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.enabled} onChange={e=>setPrepBases(prepBases.map((x,i)=>i===index?{...x,enabled:e.target.checked}:x))}/>เปิด</label></div><label className="mt-2 block text-[11px] text-slate-500">Batch Mode<select value={row.batchMode||"SEQUENTIAL"} onChange={e=>setPrepBases(prepBases.map((x,i)=>i===index?{...x,batchMode:e.target.value as PrepBase["batchMode"]}:x))} className="mt-1 w-full rounded-xl border bg-white px-3 py-2 text-xs"><option value="NONE">NONE · ไม่ทำข้ามคิว</option><option value="SEQUENTIAL">SEQUENTIAL · ทำต่อเนื่อง ห้ามเทรวม</option><option value="COMBINED">COMBINED · รวมฐานได้เมื่อ R&D อนุมัติ</option></select></label><details className="mt-2"><summary className="cursor-pointer text-xs text-[#765b08]">เลือกวัตถุดิบฐาน ({row.ingredientIds.length})</summary><div className="mt-2 max-h-36 space-y-1 overflow-auto rounded-xl border bg-white p-2">{ingredients.map(ing=><label key={ing.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={row.ingredientIds.includes(ing.id)} onChange={e=>setPrepBases(prepBases.map((x,i)=>i===index?{...x,ingredientIds:e.target.checked?[...x.ingredientIds,ing.id]:x.ingredientIds.filter(id=>id!==ing.id)}:x))}/><span>{ing.name} · {ing.unit}</span></label>)}</div></details><div className="mt-2 flex items-center justify-between"><small className="text-slate-500">{used?"มีเมนูผูกฐานนี้":"ยังไม่มีเมนูผูก"}</small><div className="flex gap-1"><button onClick={()=>moveBase(index,-1)} className="min-h-11 min-w-11 rounded-lg border px-3 py-2 text-xs">↑</button><button onClick={()=>moveBase(index,1)} className="min-h-11 min-w-11 rounded-lg border px-3 py-2 text-xs">↓</button>{!used&&!["MATCHA","COFFEE","THAI_TEA","GREEN_TEA","COCOA","FRUIT","SODA"].includes(row.id)&&<button onClick={()=>setPrepBases(prepBases.filter((_,i)=>i!==index))} className="min-h-11 rounded-lg border border-red-200 px-3 py-2 text-xs text-red-600">ลบ</button>}</div></div></div>})}</div></div>
      </div>
      <button disabled={busy} onClick={saveStructure} className="mt-4 min-h-12 w-full rounded-full bg-[#d4af37] font-bold text-black disabled:opacity-40">{busy?"SAVING...":"บันทึก Category / Prep Base"}</button>
    </ModalFocus></div>}
    {edit&&<div className="field-modal-overlay fixed inset-0 z-50 grid place-items-center overflow-auto bg-black/70"><ModalFocus labelId="product-edit-title" onEscape={busy?undefined:()=>{setEdit(null);setPendingImage("")}} className="field-modal-panel glass card soft-scroll my-4 w-full max-w-lg overflow-auto p-4 sm:p-6"><div className="flex justify-between"><div><p className="gold text-[10px] tracking-[.25em]">{edit.id?"EDIT PRODUCT":"NEW PRODUCT"}</p><h3 id="product-edit-title" className="mt-1 text-xl">{edit.id?edit.name:"เพิ่มสินค้า"}</h3></div><button disabled={busy} aria-label="ปิดสินค้า" onClick={()=>{setEdit(null);setPendingImage("")}} className="grid h-11 w-11 place-items-center rounded-xl disabled:opacity-40"><X/></button></div>{!edit.id&&(pendingProductCreate||productCreateRecoveryBlocked)&&<div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"><b>{productCreateRecoveryBlocked?"สร้างเมนูใหม่ไม่ได้ชั่วคราว":"รายการนี้กำลังรอการยืนยันผล"}</b><p className="mt-1">ข้อมูลถูกล็อกเพื่อป้องกันการสร้าง Product ID ซ้ำ</p>{pendingProductCreate&&<button type="button" disabled={busy} onClick={()=>recoverProductCreate()} className="mt-2 min-h-11 rounded-xl bg-amber-900 px-4 font-bold text-white disabled:opacity-40">ตรวจรายการเดิม</button>}</div>}<fieldset disabled={!edit.id&&(!!pendingProductCreate||productCreateRecoveryBlocked)} className="mt-5 grid gap-3 disabled:opacity-70"><label className="flex cursor-pointer items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3"><div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white">{pendingImage||edit.image?<img src={pendingImage||edit.image} alt="ตัวอย่างรูปเมนู" className="h-full w-full object-cover"/>:<ImagePlus className="text-slate-400"/>}</div><div><b className="text-sm">อัปโหลดรูปเมนู</b><small className="mt-1 block text-slate-500">JPG, PNG หรือ WebP · ระบบย่อรูปก่อนบันทึก</small></div><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>chooseImage(e.target.files?.[0])} className="hidden"/></label><input value={edit.name||""} onChange={e=>setEdit({...edit,name:e.target.value})} placeholder="ชื่อสินค้า" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none"/><label className="text-xs text-slate-500">หมวดเมนู<select value={edit.category||""} onChange={e=>setEdit({...edit,category:e.target.value})} className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">{categories.map(x=><option key={x.id} value={x.name}>{x.name}{x.enabled?"":" · ปิดหมวด"}</option>)}</select></label><label className="text-xs text-slate-500">ฐานการเตรียมใน Queue<select value={edit.prepBaseId||""} onChange={e=>setEdit({...edit,prepBaseId:e.target.value})} className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm"><option value="">AUTO · ตรวจจากสูตร/ชื่อเดิม</option>{prepBases.map(x=><option key={x.id} value={x.id}>{x.label}{x.enabled?"":" · ปิด"}</option>)}</select></label><input type="number" value={Number(edit.price)||0} onChange={e=>setEdit({...edit,price:Number(e.target.value)})} placeholder="ราคา" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none"/>{edit.id&&Array.isArray(edit.variantDraft)&&<VariantEditor value={edit.variantDraft} onChange={(v:any)=>setEdit({...edit,variantDraft:v})}/>}{edit.id&&<label className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3"><span>เปิดขาย</span><input type="checkbox" checked={!!edit.enabled} onChange={e=>setEdit({...edit,enabled:e.target.checked})} className="h-5 w-5"/></label>}<p className="text-xs text-slate-500">สินค้าใหม่จะเป็น Draft/Off ก่อน เมนูที่เปิดขายต้องมีราคาและสูตรครบ</p>{msg&&<p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p>}<button disabled={busy||!edit.name||Number(edit.price)<0||(!!edit.enabled&&Number(edit.price)<=0)} onClick={save} className="min-h-12 rounded-full bg-[#d4af37] py-3 font-bold text-black disabled:opacity-40">{busy?"SAVING...":"SAVE PRODUCT"}</button></fieldset></ModalFocus></div>}
    {del&&<div className="field-modal-overlay fixed inset-0 z-50 grid place-items-center bg-black/70"><ModalFocus labelId="product-archive-title" onEscape={busy?undefined:()=>setDel(null)} className="field-modal-panel glass card soft-scroll w-full max-w-md overflow-auto p-4 sm:p-6"><div className="flex justify-between"><div><p className="gold text-[10px] tracking-[.25em]">ARCHIVE PRODUCT</p><h3 id="product-archive-title" className="mt-1 text-xl">{del.name}</h3></div><button disabled={busy} aria-label="ปิดการเก็บเมนู" onClick={()=>setDel(null)} className="grid h-11 w-11 place-items-center rounded-xl disabled:opacity-40"><X/></button></div><p className="mt-4 text-sm text-slate-600">เมนูจะถูกตัดออกจาก POS แต่สูตรและประวัติจะยังอยู่</p><textarea value={archiveReason} onChange={e=>setArchiveReason(e.target.value)} placeholder="เหตุผลที่ตัดออก (อย่างน้อย 3 ตัวอักษร)" className="mt-3 min-h-28 w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 outline-none"/><button disabled={busy||archiveReason.trim().length<3} onClick={archive} className="mt-4 w-full rounded-full bg-red-600 py-3 font-bold text-white disabled:opacity-40">{busy?"SAVING...":"ยืนยันตัดเมนู"}</button></ModalFocus></div>}
  </section>;
}


const SWEET3=["หวาน","หวานน้อย","ไม่หวาน"];
function VariantEditor({value,onChange}:{value:{label:string;from?:string}[];onChange:(v:{label:string;from?:string}[])=>void}){
  const setLabel=(i:number,label:string)=>onChange(value.map((v,j)=>j===i?{...v,label}:v));
  const remove=(i:number)=>onChange(value.filter((_,j)=>j!==i));
  const applyPreset=(labels:string[])=>{const pool=[...value];onChange(labels.map(label=>{const k=pool.findIndex(v=>v.label===label||(label==="หวาน"&&/ปกติ|100/.test(v.label))||(label==="หวานน้อย"&&/50|น้อย/.test(v.label))||(label==="ไม่หวาน"&&/^0|ไม่หวาน/.test(v.label)));if(k>=0){const hit=pool.splice(k,1)[0];return {label,from:hit.from}}return {label}}))};
  return <div className="rounded-2xl border border-slate-200 p-3">
    <div className="flex items-center justify-between gap-2"><span className="text-xs text-slate-500">ระดับหวาน / Variant (แต่ละระดับมีสูตรของตัวเอง)</span></div>
    <div className="mt-2 grid gap-2">{value.map((v,i)=><div key={i} className="flex gap-2"><input aria-label={"ชื่อระดับหวาน "+(i+1)} value={v.label} onChange={e=>setLabel(i,e.target.value)} className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm"/>{value.length>1&&<button type="button" aria-label={"ลบระดับ "+v.label} onClick={()=>remove(i)} className="grid h-11 w-11 place-items-center rounded-xl border border-red-200 text-red-600"><X size={15}/></button>}</div>)}</div>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" onClick={()=>applyPreset(SWEET3)} className="min-h-11 rounded-full border border-slate-300 bg-white px-3 text-xs font-bold">ตั้งเป็น หวาน · หวานน้อย · ไม่หวาน</button>
      <button type="button" onClick={()=>applyPreset(["สูตรหลัก"])} className="min-h-11 rounded-full border border-slate-300 bg-white px-3 text-xs font-bold">หวานระดับเดียว</button>
      {value.length<6&&<button type="button" onClick={()=>onChange([...value,{label:""}])} className="min-h-11 rounded-full border border-dashed border-slate-300 px-3 text-xs">+ เพิ่มระดับ</button>}
    </div>
    <p className="mt-2 text-[11px] text-slate-500">ระดับใหม่ยังไม่มีสูตร · เมนูที่เปิดขายต้องมีสูตรครบทุกระดับ · เปลี่ยนชื่อระดับเดิมแล้วสูตรเดิมยังอยู่</p>
  </div>
}
