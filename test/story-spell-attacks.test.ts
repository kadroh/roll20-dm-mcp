import {it,expect} from 'vitest';
import {resolveSpellAttack,spellRange} from '../scripts/story-spell-attacks.mjs';

const setup=(overrides={})=>{
 const caster={id:'c',hp:20},target={id:'e',name:'Cultist',hp:30,ac:13,defenses:{fire:'resistant'},tempHp:2};
 const board={rows:['........'],positions:{c:{x:0,y:0},e:{x:4,y:0}}};
 return {caster,target,board,attack:{name:'Fire Bolt',range:120,total:16,bonus:2,dice:[14],mode:'normal'},damage:{packets:[{amount:10,type:'fire'}],critical:false},slot:{charId:'c',field:'slot1',before:1},key:'roll',...overrides};
};

it('applies a verified ranged hit through resistance and temporary HP, returning one slot spend proposal',()=>{
 const v=setup(),{result,text}=resolveSpellAttack(v);
 expect(text).toContain('hits Cultist');expect(v.target.hp).toBe(27);expect(v.target.tempHp).toBe(0);
 expect(result.spend).toMatchObject({before:1,after:0,field:'slot1'});expect(result.damage[0]).toMatchObject({damage:5,absorbed:2});
});
it('allows a cantrip without a slot',()=>{
 const v=setup({attack:{name:'Fire Bolt',range:120,total:16,bonus:2,dice:[14],mode:'normal'},slot:null});
 const {result}=resolveSpellAttack(v);expect(result.hit).toBe(true);expect(result.spend).toBeNull();
});
it('misses on a natural one even when its total exceeds AC',()=>{
 const v=setup({attack:{name:'Chromatic Orb',range:90,total:31,bonus:30,dice:[1],mode:'normal'}});
 const {result}=resolveSpellAttack(v);expect(result.hit).toBe(false);expect(v.target.hp).toBe(30);expect(result.spend.after).toBe(0);
});
it('recognizes a natural twenty as a critical hit',()=>{
 const {result}=resolveSpellAttack(setup({attack:{name:'Ray of Frost',range:60,total:22,bonus:2,dice:[20],mode:'normal'},damage:{packets:[{amount:18,type:'cold'}],critical:true}}));
 expect(result).toMatchObject({hit:true,critical:true});
});
it('uses no damage card for a miss but still returns the spell slot spend',()=>{
 const {result}=resolveSpellAttack(setup({attack:{name:'Chromatic Orb',range:90,total:6,bonus:2,dice:[4],mode:'normal'},damage:null}));
 expect(result.hit).toBe(false);expect(result.spend.after).toBe(0);
});
it('selects the higher d20 for advantage and lower for disadvantage',()=>{
 const advantage=resolveSpellAttack(setup({attack:{name:'Fire Bolt',range:120,total:17,bonus:2,dice:[8,15],mode:'advantage'}}));
 const disadvantage=resolveSpellAttack(setup({attack:{name:'Fire Bolt',range:120,total:10,bonus:2,dice:[8,15],mode:'disadvantage'}}));
 expect(advantage.result.hit).toBe(true);expect(disadvantage.result.hit).toBe(false);
});
it('does not spend resources or apply damage when the target is out of range',()=>{
 const v=setup({attack:{name:'Fire Bolt',range:10,total:20,bonus:2,dice:[18],mode:'normal'}});
 expect(resolveSpellAttack(v).error).toMatch(/outside/);expect(v.target.hp).toBe(30);expect(v.target.tempHp).toBe(2);
});
it('rejects a spell attack when a wall blocks its path',()=>{
 const v=setup({board:{rows:['..#....'],positions:{c:{x:0,y:0},e:{x:4,y:0}}}});
 expect(resolveSpellAttack(v).error).toMatch(/clear path/);expect(v.target.hp).toBe(30);
});
it('fails closed on incomplete roll, damage type, target AC or spell slot',()=>{
 expect(resolveSpellAttack(setup({attack:{name:'Fire Bolt',range:120,total:16,dice:[14],mode:'normal'}})).error).toMatch(/roll/);
 expect(resolveSpellAttack(setup({damage:{packets:[{amount:7,type:'unknown'}]}})).error).toMatch(/damage/);
 expect(resolveSpellAttack(setup({slot:{before:0}})).error).toMatch(/slot/);
 expect(resolveSpellAttack(setup({target:{id:'e',name:'Cultist',hp:30}})).error).toMatch(/sheets/);
});
it('measures grid range in five-foot squares and rejects malformed inputs',()=>{
 expect(spellRange('Bolt',60,{x:0,y:0},{x:12,y:3})).toEqual({feet:60,range:60});
 expect(spellRange('Bolt',60,{x:0,y:0},{x:13,y:0})).toBeNull();
 expect(spellRange('Bolt',60,{x:0.5,y:0},{x:1,y:0})).toBeNull();
});
