import {it,expect} from 'vitest';
import {combatEntry} from '../scripts/story-combat-entry.mjs';
it('binds ambiguous attacks to their sender and restores initiative without starting another fight',()=>{
 const s:any={},p=[{playerId:'one',characterId:'hero',characterName:'River'},{playerId:'two'}];
 const scene={available:true,pageId:'mill',actors:['West Guard','East Guard'].map((name,x)=>({actor:name,name,x,y:0,side:'enemy'}))};
 const msg={playerid:'one',key:'1',content:'I attack the guard'};
 expect(combatEntry(s,msg,scene,p)).toMatch(/Which target/);
 expect(combatEntry(s,{...msg,playerid:'two',content:'target 2'},scene,p)).toMatch(/Waiting/);
 combatEntry(s,{...msg,key:'2',content:'target 2'},scene,p);
 const restart=JSON.parse(JSON.stringify(s));
 expect(combatEntry(restart,msg,scene,p)).toMatch(/East Guard/);
 expect(restart).toEqual(s);expect(s.combatEntry.characterId).toBe('hero');
});
