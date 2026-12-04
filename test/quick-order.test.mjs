import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {moveOneUnitToVariant,mustAskSweetness,quickAddVariant,shortVariantLabel} from '../lib/domain/quick-order.mjs';

const sweet=[{label:'100%',available:true},{label:'50%',available:true},{label:'0%',available:true}];

test('menu tap adds the normal-sweetness recipe directly',()=>{
  assert.equal(quickAddVariant(sweet).label,'100%');
  assert.equal(quickAddVariant([{label:'หวานน้อย'},{label:'หวานปกติ'}]).label,'หวานปกติ');
  assert.equal(quickAddVariant([{label:'Standard'},{label:'Extra shot'}]).label,'Standard');
});

test('size variants or an unavailable default still open the picker',()=>{
  assert.equal(quickAddVariant([{label:'S'},{label:'M'},{label:'L'}]),null);
  assert.equal(quickAddVariant([{label:'100%',available:false},{label:'50%',available:true}]),null);
  assert.equal(quickAddVariant([]),null);
  assert.equal(quickAddVariant([{label:'only',available:false}]),null);
});

test('short chip labels stay readable Thai',()=>{
  assert.deepEqual(['100%','50%','0%','Standard','L'].map(shortVariantLabel),['หวาน','หวานน้อย','ไม่หวาน','มาตรฐาน','L']);
});

const line=(variant,qty)=>({key:'tea::'+variant,id:'tea',name:'ชาไทย',variant,price:55,qty});

test('changing sweetness moves exactly one cup and keeps total quantity and price',()=>{
  const items=[line('100%',2),{key:'latte::100%',id:'latte',name:'Latte',variant:'100%',price:60,qty:1}];
  const moved=moveOneUnitToVariant(items,'tea::100%','50%');
  assert.deepEqual(moved.map(i=>[i.key,i.qty]),[['tea::100%',1],['tea::50%',1],['latte::100%',1]]);
  const total=list=>list.reduce((s,i)=>s+i.qty*i.price,0);
  assert.equal(total(moved),total(items));
  assert.deepEqual(items.map(i=>i.qty),[2,1],'input not mutated');
});

test('moving into an existing line merges, single cup line is replaced, no-op is safe',()=>{
  const merged=moveOneUnitToVariant([line('100%',1),line('50%',1)],'tea::100%','50%');
  assert.deepEqual(merged.map(i=>[i.key,i.qty]),[['tea::50%',2]]);
  const single=moveOneUnitToVariant([line('100%',1)],'tea::100%','0%');
  assert.deepEqual(single.map(i=>[i.key,i.variant,i.qty]),[['tea::0%','0%',1]]);
  const same=[line('100%',1)];
  assert.equal(moveOneUnitToVariant(same,'tea::100%','100%'),same);
  assert.equal(moveOneUnitToVariant(same,'missing','50%'),same);
});

test('POS uses quick add, inline sweetness chips and a two-way payment handoff',async()=>{
  const pos=await readFile(new URL('../app/pos/page.tsx',import.meta.url),'utf8');
  assert.match(pos,/const quick=quickAddVariant\(product\.variants,product\.name\)/);
  assert.match(pos,/moveOneUnitToVariant\(/);
  assert.match(pos,/data-sweetness-chip/);
  assert.match(pos,/data-handoff-next-order/);
  // Sweetness changes still go through the same stock check as any cart change.
  assert.match(pos,/function changeVariant[\s\S]{0,600}validateCartChange\(/);
});

test('workspace offers one-tap counter handoff next to the pager call',async()=>{
  const ws=await readFile(new URL('../components/pos-daily-workspace.tsx',import.meta.url),'utf8');
  assert.match(ws,/runQueueTailAction\(order,"handoff_now"\)/);
  assert.match(ws,/runQueueTailAction\(order,"call"\)/);
});

test('handing over the last queued drink returns the solo operator to the menu',async()=>{
  const ws=await readFile(new URL('../components/pos-daily-workspace.tsx',import.meta.url),'utf8');
  assert.match(ws,/if\(action==="handoff_now"&&Array\.isArray\(result\?\.orders\)&&result\.orders\.length===0\)\{setQueueFeedback\(""\);onClose\(\);return\}/);
});

test('a quick-added multi-sweetness cup can be switched from a strip above the cart bar in one tap',async()=>{
  const pos=await readFile(new URL('../app/pos/page.tsx',import.meta.url),'utf8');
  assert.match(pos,/data-quick-sweetness/);
  assert.match(pos,/aria-label=\{"ความหวานแก้วล่าสุด "\+line\.name\}/);
  assert.match(pos,/onClick=\{\(\)=>\{if\(!active\)changeVariant\(line\.key,v\.label\);setLastQuick\(null\)\}\}/);
  // Hidden while paying or on the success sheet; auto-hides after 8 s.
  assert.match(pos,/lastQuick&&!payOpen&&!lastSale\?cart\.items\.find/);
  assert.match(pos,/setLastQuick\(current=>current\?\.at===lastQuick\.at\?null:current\),8000\)/);
});

test('Americano and Pure Matcha have no default sweetness: the tap opens the picker',()=>{
  for(const n of ['Americano','อเมริกาโน่','อเมริกาโน่ร้อน','Pure Matcha Iced','Pure Hot Matcha','เพียวมัทฉะ'])assert.equal(quickAddVariant(sweet,n),null,n);
  for(const n of ['Coconut Americano','อเมริกาโน่มะพร้าว','Honey Americano','Latte','Matcha Latte','ชาใต้'])assert.equal(quickAddVariant(sweet,n).label,'100%',n);
  assert.equal(mustAskSweetness('Americano'),true);
  assert.equal(mustAskSweetness('อเมริกาโน่บ๊วยโซดา'),false);
  assert.equal(quickAddVariant([{label:'Standard'}],'Americano').label,'Standard','single recipe still quick-adds');
});

test('hot menu (owner 30 Nov / 3 Dec): hot Americano and hot Pure Matcha ask every cup, hot tea and hot milk drinks quick-add หวาน',()=>{
  for(const n of ['อเมริกาโน่ร้อน','เพียวมัทฉะร้อน'])assert.equal(quickAddVariant(sweet,n),null,n);
  for(const n of ['ชาใต้ร้อน','ลาเต้ร้อน','มัทฉะลาเต้ร้อน','โกโก้ร้อน'])assert.equal(quickAddVariant(sweet,n).label,'100%',n);
  // Iced and hot versions of a drink follow the same rule.
  for(const n of ['เพียวมัทฉะ','อเมริกาโน่','ชาใต้','มัทฉะลาเต้'])assert.equal(mustAskSweetness(n),mustAskSweetness(n+'ร้อน'),n);
});
