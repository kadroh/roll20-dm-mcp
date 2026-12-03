import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
function setup(distance=1,slot=2){
 const f:any={heroes:[{id:'p',name:'Caster',hp:20,char:'c'},{id:'a',name:'Ally',hp:0,hpMax:20,failures:2}],enemies:[{id:'e',name:'Guard',hp:40}],phase:'attack',turn:0,order:['p','a','e'],seen:[]};
 const board={positions:{p:{x:0,y:0},a:{x:distance,y:0},e:{x:5,y:0}},slot1:{before:2,field:'slot1',charId:'c'},slot2:{before:slot,field:'slot2',charId:'c'},spellMod:3};
 const send=(key,content)=>storyTurn(f,key,{playerid:'p',type:'general',content},()=>4,board);
 return {f,board,send};
}
it('casts Healing Word as a ranged bonus action, spending the configured slot once',()=>{
 const {f,send}=setup();send('cast','cast healing word Ally');
 expect(f.heroes[1].hp).toBe(7);expect(f.heroes[1].failures).toBe(0);expect(f.bonusSpent).toBe(true);
 expect(f.cast.spend).toMatchObject({field:'slot1',before:2,after:1});
});
it('upcasts Healing Word using the selected slot and adds one d4 per slot level',()=>{
 const {f,send}=setup(1,2);send('cast','cast healing word level 2 Ally');
 expect(f.heroes[1].hp).toBe(11);expect(f.cast.spend.field).toBe('slot2');
});
it('rejects a target beyond 60 feet without spending a slot or bonus action',()=>{
 const {f,send}=setup(13);send('cast','cast healing word Ally');
 expect(f.heroes[1].hp).toBe(0);expect(f.cast).toBeUndefined();expect(f.bonusSpent).toBeUndefined();
});
it('rejects a second bonus action spell in the same turn',()=>{
 const {f,send}=setup();f.bonusSpent=true;send('cast','cast healing word Ally');
 expect(f.heroes[1].hp).toBe(0);expect(f.cast).toBeUndefined();
});
it('requires an injured living target',()=>{
 const {f,send}=setup();f.heroes[1].hp=20;send('cast','cast healing word Ally');
 expect(f.cast).toBeUndefined();expect(f.heroes[1].hp).toBe(20);
});
