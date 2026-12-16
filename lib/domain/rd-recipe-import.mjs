// Reads the recipe file copied from the FIELD R&D app ("คัดลอกสูตรที่พร้อมไป POS") and works out
// what each POS recipe would become. Pure: it reads nothing and saves nothing. The owner applies each
// change through the normal Publish flow, which keeps version history and audit.
// Rules: only listed drink ingredients change; every other line (cup, lid, straw, ice) is kept;
// an ingredient set to 0 is removed; unknown menus, variants or ingredients are refused, never guessed.
import {shortVariantLabel} from './quick-order.mjs';

export const RD_EXPORT_KIND='field-rd-recipe-export';
export const RD_EXPORT_VERSION=1;
const SWEETNESS=['หวาน','หวานน้อย','ไม่หวาน','มาตรฐาน'];

export function parseRdRecipeExport(text){
  let data;
  try{data=typeof text==='string'?JSON.parse(text):text}catch{throw new Error('rd_export_not_json')}
  if(!data||data.kind!==RD_EXPORT_KIND)throw new Error('rd_export_wrong_kind');
  if(data.version!==RD_EXPORT_VERSION)throw new Error('rd_export_wrong_version');
  if(!Array.isArray(data.recipes))throw new Error('rd_export_invalid');
  for(const r of data.recipes){
    if(!r||typeof r.menuId!=='string'||!r.menuId||!Array.isArray(r.variants)||!r.variants.length)throw new Error('rd_export_invalid');
    for(const v of r.variants){
      if(!SWEETNESS.includes(v?.sweetness)||!v.items||typeof v.items!=='object')throw new Error('rd_export_invalid');
      for(const [id,q] of Object.entries(v.items))if(!id||typeof q!=='number'||!Number.isFinite(q)||q<0)throw new Error('rd_export_invalid');
    }
  }
  return data;
}

// The POS variant a sweetness level from R&D belongs to, or null.
export function matchVariant(menu,sweetness){
  const variants=Array.isArray(menu?.variants)?menu.variants:[];
  const hits=variants.filter(v=>shortVariantLabel(v.label)===sweetness);
  if(hits.length===1)return hits[0];
  if(!hits.length&&sweetness==='มาตรฐาน'&&variants.length===1)return variants[0];
  return null;
}

const same=(a,b)=>{const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>Number(a[k])===Number(b[k]))};

export function planRdRecipeImport(data,{menus=[],ingredients=[]}={}){
  const known=new Set(ingredients.filter(i=>!i.archived).map(i=>i.id));
  const changes=[],problems=[],unchanged=[];
  for(const r of data.recipes){
    const menu=menus.find(m=>m.id===r.menuId);
    if(!menu){problems.push({recipe:r.name||r.recipeId,code:'menu_not_found',detail:r.menuId});continue}
    for(const v of r.variants){
      const target=matchVariant(menu,v.sweetness);
      if(!target){problems.push({recipe:r.name||r.recipeId,code:'variant_not_found',detail:menu.name+' · '+v.sweetness});continue}
      const missing=Object.entries(v.items).filter(([id,q])=>q>0&&!known.has(id)).map(([id])=>id);
      if(missing.length){problems.push({recipe:r.name||r.recipeId,code:'ingredient_missing',detail:missing.join(', ')});continue}
      const from={...(target.recipe?.items||{})},to={...from};
      for(const [id,q] of Object.entries(v.items)){if(q>0)to[id]=q;else delete to[id]}
      const kept=Object.keys(from).filter(id=>!(id in v.items));
      if(!Object.keys(to).length){problems.push({recipe:r.name||r.recipeId,code:'empty_recipe',detail:menu.name+' · '+target.label});continue}
      const row={recipeId:r.recipeId,updated:r.updated,menuId:menu.id,menuName:menu.name,variant:target.label,sweetness:v.sweetness,from,to,kept};
      (same(from,to)?unchanged:changes).push(row);
    }
  }
  return {changes,unchanged,problems};
}
