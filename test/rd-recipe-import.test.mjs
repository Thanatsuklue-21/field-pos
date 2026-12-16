import test from 'node:test';import assert from 'node:assert/strict';
import {parseRdRecipeExport,planRdRecipeImport,matchVariant} from '../lib/domain/rd-recipe-import.mjs';

// Synthetic data only; real recipe amounts stay in the private R&D repo.
const ingredients=[{id:'leaf',archived:false},{id:'water',archived:false},{id:'syrup',archived:false},{id:'cup16',archived:false},{id:'lid',archived:false},{id:'ice',archived:false},{id:'old',archived:true}];
const menus=()=>[
  {id:'drink-a',name:'Drink A',variants:[{label:'100%',recipe:{items:{leaf:3,water:100,syrup:12,cup16:1,lid:1,ice:1}}},{label:'50%',recipe:{items:{leaf:3,water:100,syrup:6,cup16:1,lid:1,ice:1}}},{label:'0%',recipe:{items:{leaf:3,water:100,cup16:1,lid:1,ice:1}}}]},
  {id:'drink-b',name:'Drink B',variants:[{label:'Standard',recipe:{items:{leaf:2,water:90,cup16:1}}}]}
];
const exp=(recipes)=>JSON.stringify({kind:'field-rd-recipe-export',version:1,dataUpdated:'2026-12-20',recipes,notReady:[]});

test('reads only the R&D export file',()=>{
  assert.throws(()=>parseRdRecipeExport('not json'),/rd_export_not_json/);
  assert.throws(()=>parseRdRecipeExport('{"kind":"other","version":1,"recipes":[]}'),/rd_export_wrong_kind/);
  assert.throws(()=>parseRdRecipeExport('{"kind":"field-rd-recipe-export","version":2,"recipes":[]}'),/rd_export_wrong_version/);
  assert.throws(()=>parseRdRecipeExport(exp([{menuId:'drink-a',variants:[{sweetness:'ปกติ',items:{leaf:4}}]}])),/rd_export_invalid/);
  assert.throws(()=>parseRdRecipeExport(exp([{menuId:'drink-a',variants:[{sweetness:'หวาน',items:{leaf:-1}}]}])),/rd_export_invalid/);
  assert.equal(parseRdRecipeExport(exp([])).recipes.length,0);
});

test('sweetness levels match POS variant labels by meaning',()=>{
  const [a,b]=menus();
  assert.equal(matchVariant(a,'หวาน').label,'100%');
  assert.equal(matchVariant(a,'หวานน้อย').label,'50%');
  assert.equal(matchVariant(a,'ไม่หวาน').label,'0%');
  assert.equal(matchVariant(b,'มาตรฐาน').label,'Standard');
  assert.equal(matchVariant(b,'หวานน้อย'),null);
});

test('changes only listed ingredients, keeps cup/lid/ice, removes an ingredient set to 0',()=>{
  const data=parseRdRecipeExport(exp([{recipeId:'a',name:'A',menuId:'drink-a',variants:[{sweetness:'หวาน',items:{leaf:4,water:40}},{sweetness:'ไม่หวาน',items:{leaf:4,water:40,syrup:0}}]}]));
  const plan=planRdRecipeImport(data,{menus:menus(),ingredients});
  assert.equal(plan.problems.length,0);
  assert.deepEqual(plan.changes[0].to,{leaf:4,water:40,syrup:12,cup16:1,lid:1,ice:1});
  assert.deepEqual(plan.changes[0].kept,['syrup','cup16','lid','ice']);
  assert.deepEqual(plan.changes[1].to,{leaf:4,water:40,cup16:1,lid:1,ice:1});
});

test('refuses unknown menus, variants and ingredients instead of guessing',()=>{
  const data=parseRdRecipeExport(exp([
    {recipeId:'x',name:'X',menuId:'missing',variants:[{sweetness:'หวาน',items:{leaf:1}}]},
    {recipeId:'b',name:'B',menuId:'drink-b',variants:[{sweetness:'หวานน้อย',items:{leaf:1}}]},
    {recipeId:'a',name:'A',menuId:'drink-a',variants:[{sweetness:'หวาน',items:{newpowder:5}}]},
    {recipeId:'a2',name:'A2',menuId:'drink-a',variants:[{sweetness:'หวานน้อย',items:{old:5}}]}
  ]));
  const plan=planRdRecipeImport(data,{menus:menus(),ingredients});
  assert.equal(plan.changes.length,0);
  assert.deepEqual(plan.problems.map(p=>p.code),['menu_not_found','variant_not_found','ingredient_missing','ingredient_missing']);
});

test('a recipe already the same is listed as unchanged, not as a change',()=>{
  const data=parseRdRecipeExport(exp([{recipeId:'b',name:'B',menuId:'drink-b',variants:[{sweetness:'มาตรฐาน',items:{leaf:2,water:90}}]}]));
  const plan=planRdRecipeImport(data,{menus:menus(),ingredients});
  assert.equal(plan.changes.length,0);
  assert.equal(plan.unchanged.length,1);
});

test('planning never changes the menus it reads',()=>{
  const m=menus(),before=JSON.stringify(m);
  planRdRecipeImport(parseRdRecipeExport(exp([{recipeId:'a',menuId:'drink-a',variants:[{sweetness:'หวาน',items:{leaf:9}}]}])),{menus:m,ingredients});
  assert.equal(JSON.stringify(m),before);
});

test('recipes page previews the R&D file and applies each change through the normal publish flow',async()=>{
  const {readFile}=await import('node:fs/promises');
  const ui=await readFile(new URL('../app/recipes/page.tsx',import.meta.url),'utf8');
  assert.match(ui,/planRdRecipeImport/);
  assert.match(ui,/operation:"publish",menuId:c\.menuId,variant:c\.variant,items:c\.to/);
  assert.match(ui,/window\.confirm\("ใช้สูตรจากแอป R&D/);
});
