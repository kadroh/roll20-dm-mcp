import {it,expect} from 'vitest';
import {activeConditions,applyCondition,removeCondition,resolveConditionBoundary} from '../scripts/condition-state.mjs';

it('tracks validated conditions with source, expiry and optional repeat-save data',()=>{
 const actor:any={id:'hero',name:'Hero'};
 const applied=applyCondition(actor,{name:'Poisoned',source:'Venomous bite',durationTurns:2,expiresAt:'end',repeatSave:{ability:'constitution',dc:13,modifier:2,timing:'end'},key:'bite-1'});
 expect(applied.error).toBeUndefined();expect(activeConditions(actor)[0]).toMatchObject({name:'poisoned',source:'Venomous bite',turnsRemaining:2,repeatSave:{ability:'constitution',dc:13,modifier:2,timing:'end'}});
});

it('rejects invalid names, durations and incomplete save definitions',()=>{
 const actor:any={};
 expect(applyCondition(actor,{name:'stunned',source:'x',durationTurns:0} as any).error).toMatch(/duration/);
 expect(applyCondition(actor,{name:'not a condition',source:'x'}).error).toMatch(/supported/);
 expect(applyCondition(actor,{name:'stunned',source:'x',repeatSave:{ability:'luck',dc:5,modifier:0,timing:'end'}} as any).error).toMatch(/Repeat save/);
});

it('deduplicates replayed events and keeps conditions from separate sources distinct',()=>{
 const actor:any={name:'Hero'};
 applyCondition(actor,{name:'frightened',source:'Dragon',durationTurns:3,key:'same-roll'});
 expect(applyCondition(actor,{name:'frightened',source:'Dragon',durationTurns:3,key:'same-roll'}).duplicate).toBe(true);
 applyCondition(actor,{name:'frightened',source:'Spell',durationTurns:2,key:'other-roll'});
 expect(actor.conditions).toHaveLength(2);
});

it('repeats saves only at their configured boundary and removes the condition on success',()=>{
 const actor:any={name:'Hero'};
 applyCondition(actor,{name:'restrained',source:'Web',durationTurns:3,expiresAt:'end',repeatSave:{ability:'strength',dc:14,modifier:4,timing:'start'}});
 expect(resolveConditionBoundary(actor,'end',()=>1)).toEqual([]);
 expect(resolveConditionBoundary(actor,'start',()=>10)[0]).toMatch(/succeeds/);
 expect(actor.conditions).toHaveLength(0);
});

it('preserves a failed save, ticks only at expiry boundary and removes on duration end',()=>{
 const actor:any={name:'Hero'};
 applyCondition(actor,{name:'poisoned',source:'Dose',durationTurns:2,expiresAt:'end',repeatSave:{ability:'constitution',dc:20,modifier:0,timing:'end'}});
 expect(resolveConditionBoundary(actor,'start',()=>20)).toEqual([]);
 expect(resolveConditionBoundary(actor,'end',()=>1)[0]).toMatch(/fails/);
 expect(actor.conditions[0].turnsRemaining).toBe(1);
 expect(resolveConditionBoundary(actor,'end',()=>1).join(' ')).toMatch(/no longer poisoned/);
 expect(actor.conditions).toHaveLength(0);
});

it('keeps the condition and duration unchanged if a repeat save result is invalid',()=>{
 const actor:any={name:'Hero'};
 applyCondition(actor,{name:'stunned',source:'Pulse',durationTurns:2,expiresAt:'end',repeatSave:{ability:'constitution',dc:12,modifier:1,timing:'end'}});
 expect(resolveConditionBoundary(actor,'end',()=>0).join(' ')).toMatch(/unresolved/);
 expect(actor.conditions[0].turnsRemaining).toBe(2);
});

it('removes one source or all sources by condition name',()=>{
 const actor:any={name:'Hero'};
 applyCondition(actor,{name:'charmed',source:'fey'});applyCondition(actor,{name:'charmed',source:'potion'});
 expect(removeCondition(actor,'charmed','fey')).toBe(1);expect(removeCondition(actor,'charmed')).toBe(1);
 expect(actor.conditions).toHaveLength(0);
});
