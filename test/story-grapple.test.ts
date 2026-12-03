import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
function setup(){
 const f:any={order:['p','e'],turn:0,phase:'attack',seen:[],heroes:[{id:'p',name:'Hero',hp:12,strengthMod:3,proficiency:2,attacksPerAction:2}],enemies:[{id:'e',name:'Guard',hp:10,speed:30}]};
 const b={rows:['...'],positions:{p:{x:1,y:0},e:{x:2,y:0}}};
 let i=0;
 return {f,send:(content,n=1)=>storyTurn(f,String(++i),{playerid:'p',type:'general',content},()=>n,b)};
}
it('grapples at a wall and spends the enemy action on each escape attempt',()=>{
 const {f,send}=setup();send('grapple');expect(f.enemies[0].grip).toEqual({holder:'p',dc:13});
 expect(f.attacksLeft).toBe(1);expect(send('end turn')).toContain('remains grappled');
 expect(send('end turn',19)).toContain('escapes');expect(f.enemies[0].grip).toBeUndefined();expect(f.heroes[0].hp).toBe(12);
});
it('can knock a held creature prone and release without spending another attack',()=>{
 const {f,send}=setup();send('grapple');send('shove prone');expect(f.enemies[0].prone).toBe(true);expect(f.attacksLeft).toBe(0);
 send('release grapple');expect(f.enemies[0].grip).toBeUndefined();expect(send('end turn')).toContain('stands');
});
it('a successful initial save spends one attack without imposing a hold',()=>{
 const {f,send}=setup();send('grapple',20);expect(f.attacksLeft).toBe(1);expect(f.enemies[0].grip).toBeUndefined();
});
