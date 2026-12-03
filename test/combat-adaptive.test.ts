import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {parseSheetWeaponRoll,evaluatedDamage,inspectSheetWeaponRoll} from '../scripts/combat-sheet-rolls.mjs';
import {acceptRollReceipt,rollTimingIssue} from '../scripts/combat-event-policy.mjs';
import {newCombat,addInitiative,resolveAttack,resolveSheetDamage} from '../scripts/combat-controller.mjs';
const atk=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
const dmg=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
const characterId=atk.characterId;
const R=(sides:number,values:number[])=>({type:'R',sides,results:values.map(v=>({v}))});
function card(groups:any[],modifier:number,critical=false){
 const m=structuredClone(dmg),total=groups.flatMap(g=>g.results).reduce((s,r)=>s+r.v,0)+modifier;
 m.content=m.content.replace(/data-result="\d+"/,'data-result="'+total+'"');
 if(critical)m.action.args.push('critical');
 m.rolls={Damage:{results:{resultType:'sum',rolls:[...groups,{type:'M',expr:String(modifier)}],total}}};return m;
}
describe('adaptable sheet damage',()=>{
 it.each([4,6,8,10,12])('reads a d%i weapon without a weapon-name rule',sides=>{const m=card([R(sides,[sides])],3);expect(parseSheetWeaponRoll(m,{characterId,kind:'damage'})?.total).toBe(sides+3);});
 it('reads 2d6 and mixed additional dice without losing a component',()=>{const m=card([R(6,[4,5]),R(8,[7])],3);const roll=parseSheetWeaponRoll(m,{characterId,kind:'damage'});expect(roll).toMatchObject({total:19,bonus:3});expect(roll.groups).toHaveLength(2);});
 it('accepts explicit critical damage without doubling its modifier or total',()=>{const m=card([R(12,[10,8])],3,true);expect(parseSheetWeaponRoll(m,{characterId,kind:'damage',critical:true})?.total).toBe(21);expect(parseSheetWeaponRoll(m,{characterId,kind:'damage',critical:false})).toBeNull();});
 it('does not infer critical from a maximum damage die',()=>{expect(parseSheetWeaponRoll(card([R(12,[12])],3),{characterId,kind:'damage',critical:true})).toBeNull();});
 it('fails closed on complex arithmetic, mismatched totals, and dropped damage',()=>{
  expect(()=>evaluatedDamage({resultType:'sum',total:8,rolls:[R(6,[4]),{type:'M',expr:'*2'}]})).toThrow();
  expect(()=>evaluatedDamage({resultType:'sum',total:9,rolls:[R(6,[4])]})).toThrow();
  expect(()=>evaluatedDamage({resultType:'sum',total:4,rolls:[{type:'R',sides:6,results:[{v:4,d:true}]}]})).toThrow();
 });
 it('reports a specific wrong-weapon reason',()=>{expect(inspectSheetWeaponRoll(dmg,{characterId,kind:'damage',rowId:'wrong'}).reason).toMatch(/weapon that hit/);});
});
describe('explicit advantage selection',()=>{
 it.each([['Advantage',18,4],['Disadvantage',4,18]])('uses the kept d20 for %s', (mode,kept,dropped)=>{
  const m=structuredClone(atk);m.content=m.content.replaceAll('result--Normal','result--'+mode).replace(/data-result="\d+"/,'data-result="'+(Number(kept)+5)+'"');
  m.rolls.Base.results={resultType:'sum',total:kept,rolls:[{type:'R',sides:20,results:[{v:kept},{v:dropped,d:true}]}]};
  expect(parseSheetWeaponRoll(m,{characterId,kind:'attack'})).toMatchObject({dice:[kept],total:Number(kept)+5});
 });
 it('rejects mode/selection disagreement',()=>{const m=structuredClone(atk);m.content=m.content.replaceAll('result--Normal','result--Advantage');expect(parseSheetWeaponRoll(m,{characterId,kind:'attack'})).toBeNull();});
});
describe('concurrent and repeated input',()=>{
 it('rejects the same roll reposted under a new chat id',()=>{const j={};const m={messageId:'m',rolls:{Base:{rollId:'r'}}};expect(acceptRollReceipt(j,'a',m)).toBe(true);expect(acceptRollReceipt(j,'b',{...m,messageId:'m2'})).toBe(false);});
 it('does not confuse separate player rolls',()=>{const j={};expect(acceptRollReceipt(j,'a',{messageId:'m1'})).toBe(true);expect(acceptRollReceipt(j,'b',{messageId:'m2'})).toBe(true);});
 it('rejects a roll queued before its turn even when processed later',()=>{expect(rollTimingIssue({timestamp:99},100)).toMatch(/before this turn/);expect(rollTimingIssue({timestamp:101},100)).toBeNull();expect(rollTimingIssue({},100)).toMatch(/verifiable time/);});
});
it('applies mixed critical damage once and finishes an encounter',()=>{
 const a={id:'a',side:'player',playerId:'p1',hp:15,hpMax:15,ac:14,bonus:5,damageBonus:3,initBonus:1,pendingWeaponRow:atk.action.args[0]};
 const s=newCombat([a,{...a,id:'b',playerId:'p2'},{...a,id:'e',side:'enemy',playerId:undefined,hp:30,hpMax:30}]);
 addInitiative(s,'a',20,'ia');addInitiative(s,'b',10,'ib');addInitiative(s,'e',5,'ie');
 resolveAttack(s,{actorId:'a',targetId:'e',die:20,total:25,key:'a'});
 const roll=parseSheetWeaponRoll(card([R(12,[12,10]),R(6,[5,4])],3,true),{characterId,kind:'damage',critical:true});
 expect(resolveSheetDamage(s,{actorId:'a',roll,key:'d'}).after).toBe(0);
 expect(s.status).toBe('complete');expect(resolveSheetDamage(s,{actorId:'a',roll,key:'d'})).toEqual({duplicate:true});
});
