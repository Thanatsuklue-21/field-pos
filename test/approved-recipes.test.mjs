import test from 'node:test';import assert from 'node:assert/strict';
import {findApprovedRecipeDrift,applyApprovedRecipeUpdate,approvedRecipeUpdates} from '../lib/domain/approved-recipes.mjs';

const legacy=()=>[{id:'field-orange',name:'FIELD Orange 16 oz',variants:[{label:'Standard',recipe:{items:{orangeMix:35,water:135,cup16:1,lid:1,ice:1}}}]}];
const pureLegacy=()=>[{id:'pure-matcha',name:'Pure Matcha Iced 16 oz',variants:[{label:'Standard',recipe:{items:{matcha:4,water:170,cup16:1,lid:1,ice:1}}}]}];

test('legacy Orange 35/135 is detected as approved recipe drift',()=>{
  const drift=findApprovedRecipeDrift(legacy());
  assert.equal(drift.length,1);
  assert.equal(drift[0].updateId,'field-orange-2026-10-03-25-145');
  assert.deepEqual(drift[0].to,{orangeMix:25,water:145});
});

test('approved reconciliation patches only Orange concentrate and water while preserving packaging',()=>{
  const menu=legacy();
  const out=applyApprovedRecipeUpdate(menu,'field-orange-2026-10-03-25-145');
  assert.deepEqual(out.items,{orangeMix:25,water:145,cup16:1,lid:1,ice:1});
  assert.equal(findApprovedRecipeDrift(menu).length,0);
});

test('approved reconciliation refuses to overwrite a non-legacy owner-edited recipe',()=>{
  const menu=legacy();menu[0].variants[0].recipe.items.orangeMix=28;
  assert.equal(findApprovedRecipeDrift(menu).length,0);
  assert.throws(()=>applyApprovedRecipeUpdate(menu,'field-orange-2026-10-03-25-145'),/approved_recipe_not_legacy_match/);
});


test('Pure Matcha is never proposed for a 5 g update (owner locked 4 g, 4 Dec 2026)',()=>{
  assert.equal(findApprovedRecipeDrift(pureLegacy()).length,0);
  assert.equal(approvedRecipeUpdates().some(u=>u.menuId==='pure-matcha'),false);
  assert.throws(()=>applyApprovedRecipeUpdate(pureLegacy(),'pure-matcha-2026-10-12-5-180'),/approved_recipe_update_not_found/);
});

test('a sweetened Orange variant that shares the legacy mix and water is not legacy drift',()=>{
  const menu=[{id:'field-orange',name:'FIELD Orange',variants:[{label:'หวานน้อย',recipe:{items:{orangeMix:35,water:135,syrup:10,cup16:1,straw:1,ice:230}}}]}];
  assert.equal(findApprovedRecipeDrift(menu).length,0);
  assert.throws(()=>applyApprovedRecipeUpdate(menu,'field-orange-2026-10-03-25-145'),/approved_recipe_not_legacy_match/);
});
