import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
import {castFireball} from '../scripts/story-fireball.mjs';
function setup(){
 const f:any={phase:'attack',turn:0,order:['h','e'],seen:[],heroes:[{id:'h',name:'Hero',hp:30,ac:15,speed:30}],enemies:[{id:'e',name:'Archer',hp:20,attack:{range:80,longRange:320}}]};
 const board={rows:['................'],positions:{h:{x:2,y:0},e:{x:3,y:0}}};
 let i=0;
 const send=(content,die=()=>1)=>storyTurn(f,String(++i),{type:'general',playerid:'h',content},die,board);
 return {f,board,send};
}
it('adds speed after prior movement, spends an action and still provokes',()=>{
 const {f,send}=setup();send('step w');send('step w');
 expect(send('dash')).toContain('50 feet');expect(f.actionSpent).toBe(true);
 send('disengage');expect(f.disengaged).toBeUndefined();
 send('step e');send('step e');delete f.enemies[0].reactionSpent;
 expect(send('step w')).toContain('opportunity attack');
 for(let i=0;i<7;i++)send(i%2?'step w':'step e');
 expect(send('step w')).toContain('No movement left');
});
it('takes the lower archer roll until the dodger starts their next turn',()=>{
 const {f,board,send}=setup();board.positions.e.x=8;
 send('I dodge');const dice=[18,6];expect(send('end turn',()=>dice.shift())).toContain('misses');
 expect(f.heroes[0].hp).toBe(30);expect(f.heroes[0].dodging).toBeUndefined();
});
it('takes the higher Dexterity save against Fireball while dodging',()=>{
 const {f,send}=setup();send('dodge');
 const b={rows:['............'],positions:{e:{x:8,y:0},h:{x:1,y:0}},saves:{h:0},dc:15,slot:{before:1}};
 const caster=f.enemies[0];castFireball(f,caster,'fireball 1 0','p',b,()=>2);
 const rolls=[3,17];castFireball(f,caster,'cast fireball','c',b,s=>s===20?rolls.shift():2);
 expect(f.cast.outcomes[0]).toMatchObject({save:17,damage:8});
});
