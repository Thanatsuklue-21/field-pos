import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createClient} from "@libsql/client";
import {SCHEMA} from "../lib/schema.mjs";
import {createApi,normalizeVariantLabels} from "../lib/api.mjs";
import {digest} from "../lib/security.mjs";

const origin="https://field.test";
async function setup(t,menu,sales=[]){
  const dir=await mkdtemp(join(tmpdir(),"field-product-variants-")),db=createClient({url:"file:"+join(dir,"test.db")});
  t.after(async()=>{db.close();try{await rm(dir,{recursive:true,force:true})}catch(error){if(process.platform!=="win32"||error.code!=="EBUSY")throw error}});
  await db.batch(SCHEMA,"write");
  await db.execute({sql:"INSERT INTO field_users(id,username,password_hash,role,created_at,updated_at) VALUES(?,?,?,?,0,0)",args:["owner","owner","unused","admin"]});
  const doc={menu,ingredients:{},sales,orders:[],expenses:[],closes:[],settings:{},posRequestKeys:{}};
  await db.execute({sql:"UPDATE field_state SET document=? WHERE singleton=1",args:[JSON.stringify(doc)]});
  await db.execute({sql:"INSERT INTO field_sessions VALUES(?,?,?,?)",args:[digest("token-1"),"owner","csrf-1",Date.now()+60000]});
  return {db,handler:createApi({db,origin})};
}
const patch=(id,body)=>({method:"PATCH",query:{route:"admin/products/"+id},headers:{origin,cookie:"field_session=token-1","x-csrf-token":"csrf-1"},body});
async function send(handler,request){const res={writeHead(status,headers){this.status=status;this.headers=headers},end(body){this.body=JSON.parse(body)}};await handler(request,res);return res}
const readDoc=async db=>JSON.parse((await db.execute("SELECT document FROM field_state WHERE singleton=1")).rows[0].document);
const recipe=items=>({items});

test("normalizeVariantLabels accepts strings and renames, rejects blanks and duplicates",()=>{
  assert.deepEqual(normalizeVariantLabels(["หวาน",{label:"หวานน้อย",from:"50%"}]),[{label:"หวาน",from:"หวาน"},{label:"หวานน้อย",from:"50%"}]);
  assert.equal(normalizeVariantLabels([]),null);
  assert.equal(normalizeVariantLabels(["หวาน","หวาน"]),null);
  assert.equal(normalizeVariantLabels(["  "]),null);
  assert.equal(normalizeVariantLabels(["a","b","c","d","e","f","g"]),null);
});

test("draft menu gets three sweetness levels; renamed level keeps its recipe",async t=>{
  const {db,handler}=await setup(t,[{id:"pm",name:"เพียวมัทฉะ",price:50,enabled:false,variants:[{label:"ไม่หวาน",recipeVersion:3,recipe:recipe({matcha:4,water:170})}]}]);
  const r=await send(handler,patch("pm",{variantLabels:["หวาน","หวานน้อย",{label:"ไม่หวาน",from:"ไม่หวาน"}]}));
  assert.equal(r.status,200);
  const pm=(await readDoc(db)).menu[0];
  assert.deepEqual(pm.variants.map(v=>v.label),["หวาน","หวานน้อย","ไม่หวาน"]);
  assert.deepEqual(pm.variants[2].recipe.items,{matcha:4,water:170});assert.equal(pm.variants[2].recipeVersion,3);
  assert.deepEqual(pm.variants[0].recipe.items,{});
  const rename=await send(handler,patch("pm",{variantLabels:[{label:"สูตรหลัก",from:"ไม่หวาน"}]}));
  assert.equal(rename.status,200);
  assert.deepEqual((await readDoc(db)).menu[0].variants,[{label:"สูตรหลัก",recipeVersion:3,recipe:recipe({matcha:4,water:170})}]);
});

test("an enabled menu cannot gain a level without a recipe",async t=>{
  const {db,handler}=await setup(t,[{id:"am",name:"อเมริกาโน่",price:50,enabled:true,variants:[{label:"ไม่หวาน",recipe:recipe({coffeeBeans:20})}]}]);
  const r=await send(handler,patch("am",{variantLabels:["ไม่หวาน","หวาน"]}));
  assert.equal(r.status,409);assert.equal(r.body.error,"recipe_required_before_enable");
  assert.equal((await readDoc(db)).menu[0].variants.length,1);
});

test("a level that was already sold cannot be removed, only renamed",async t=>{
  const menu=[{id:"rs",name:"แดงโซดา",price:45,enabled:false,variants:[{label:"หวานปกติ",recipe:recipe({redSyrup:40})},{label:"หวานน้อย",recipe:recipe({redSyrup:25})}]}];
  const sales=[{id:"s1",items:[{id:"rs",variant:"หวานน้อย",qty:1}]}];
  const {db,handler}=await setup(t,menu,sales);
  const r=await send(handler,patch("rs",{variantLabels:[{label:"สูตรหลัก",from:"หวานปกติ"}]}));
  assert.equal(r.status,409);assert.equal(r.body.error,"variant_has_sales");
  const ok=await send(handler,patch("rs",{variantLabels:[{label:"สูตรหลัก",from:"หวานปกติ"},{label:"หวานน้อย (เลิกขาย)",from:"หวานน้อย"}]}));
  assert.equal(ok.status,200);
  assert.deepEqual((await readDoc(db)).menu[0].variants.map(v=>v.label),["สูตรหลัก","หวานน้อย (เลิกขาย)"]);
});
