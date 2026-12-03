import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {parseSheetWeaponRoll} from '../scripts/combat-sheet-rolls.mjs';
import {newCombat,addInitiative,resolveAttack,resolveDamage} from '../scripts/combat-controller.mjs';
const attack=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
const damage=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
const characterId=attack.characterId;
it('reads real sheet attack and d12 damage including bonuses once',()=>{
 expect(parseSheetWeaponRoll(attack,{characterId,kind:'attack'})).toMatchObject({total:21,bonus:5,dice:[16]});
 expect(parseSheetWeaponRoll(damage,{characterId,kind:'damage',rowId:attack.action.args[0]})).toMatchObject({total:15,bonus:3,sides:12,dice:[12]});
});
it('does not depend on the weapon name',()=>{const m={...attack,content:attack.content.replaceAll('Greataxe','Another Weapon')};expect(parseSheetWeaponRoll(m,{characterId,kind:'attack'})?.name).toBe('Another Weapon');});
it('rejects wrong character, wrong weapon, private and unsupported rolls',()=>{
 expect(parseSheetWeaponRoll(attack,{characterId:'other',kind:'attack'})).toBeNull();
 expect(parseSheetWeaponRoll(damage,{characterId,kind:'damage',rowId:'other'})).toBeNull();
 expect(parseSheetWeaponRoll({...attack,secret:true},{characterId,kind:'attack'})).toBeNull();
 expect(parseSheetWeaponRoll(damage,{characterId,kind:'damage',critical:true})).toBeNull();
 expect(parseSheetWeaponRoll({...attack,content:attack.content.replaceAll('result--Normal','result--Advantage')},{characterId,kind:'attack'})).toBeNull();
});
it('applies a d12 weapon hit once instead of forcing practice d6',()=>{
 const a={id:'a',side:'player',playerId:'p1',hp:15,hpMax:15,ac:14,bonus:5,damageBonus:3,damageSides:12,damageCount:1,initBonus:1};
 const s=newCombat([a,{...a,id:'b',playerId:'p2'},{...a,id:'e',side:'enemy',playerId:undefined}]);
 addInitiative(s,'a',20,'ia');addInitiative(s,'b',10,'ib');addInitiative(s,'e',5,'ie');
 resolveAttack(s,{actorId:'a',targetId:'e',die:16,total:21,key:'a'});
 expect(resolveDamage(s,{actorId:'a',dice:[12],total:15,key:'d'}).after).toBe(0);
 expect(resolveDamage(s,{actorId:'a',dice:[12],total:15,key:'d'})).toEqual({duplicate:true});
});
