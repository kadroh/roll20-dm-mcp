import {expect,it} from 'vitest';
import {applyEncounterEvent as step} from '../scripts/encounter-events.mjs';
const actor=id=>({id,hp:15,ac:12});
const initial={order:['A','B','C'],roster:[{...actor('A'),attacksPerAction:2},{...actor('B'),defenses:{fire:'resistant'}},actor('C')]};
const start=step(initial,{kind:'startTurn',id:'1',actor:'A'});
it('resolves separate saves and expires a condition at its initiative boundary',()=>{
 let s=step(start,{kind:'spell',id:'s',actor:'A',targets:[{id:'B',save:5},{id:'C',save:20}],dc:15,halfOnSave:true,damage:[{type:'fire',amount:8},{type:'cold',amount:4}],condition:'stunned',rounds:1});
 expect(s.roster.map(a=>a.hp)).toEqual([15,7,9]);
 s=step(s,{kind:'startTurn',id:'2',actor:'B'});
 expect(()=>step(s,{kind:'attack',id:'bad',actor:'B'})).toThrow();
 s=step(s,{kind:'startTurn',id:'3',actor:'C'});s=step(s,{kind:'startTurn',id:'4',actor:'A'});s=step(s,{kind:'startTurn',id:'5',actor:'B'});expect(s.roster[1].conditions.stunned).toBeUndefined();
});
it('limits extra attacks and replays each event once',()=>{
 const hit={kind:'attack',actor:'A',target:'B',die:15,bonus:3,damage:[{type:'cold',amount:2}]};
 const s=step(step(start,{...hit,id:'a'}),{...hit,id:'b',target:'C'});
 expect(s.roster.map(a=>a.hp)).toEqual([15,13,13]);expect(step(s,{...hit,id:'b'})).toBe(s);expect(()=>step(s,{...hit,id:'c'})).toThrow();
});
it('checks reaction trigger and death save frequency',()=>{
 const s=step(start,{kind:'opportunity',actor:'A',reactor:'B',id:'leave'});s.roster[1].reaction=true;
 const reaction={kind:'reaction',actor:'B',target:'A',trigger:'leave',id:'r',die:15,bonus:3,damage:[{type:'cold',amount:16}]};
 const after=step(s,reaction);expect(after.roster[0].hp).toBe(0);expect(()=>step(after,{...reaction,id:'r2'})).toThrow();
 const save=step(after,{kind:'deathSave',actor:'A',die:1,id:'save'});expect(save.roster[0].failures).toBe(2);expect(()=>step(save,{kind:'deathSave',actor:'A',die:20,id:'again'})).toThrow();
});
