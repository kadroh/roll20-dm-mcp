import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
const attack=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
const damage=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
function setup(){
 const h={id:attack.playerid,char:attack.characterId,name:'Kekha',hp:20,ac:14};
 const e={id:'archer',name:'Archer',hp:11,ac:12,attack:{range:80,longRange:320}};
 const f:any={heroes:[h],enemies:[e],order:[h.id,e.id],turn:0,phase:'attack',seen:[]};
 const b={rows:['.....','.....','.....'],positions:{[h.id]:{x:1,y:1},archer:{x:2,y:1}}};
 const send=(key:string,content:string)=>storyTurn(f,key,{playerid:h.id,type:'general',content},()=>1,b);
 return {f,b,h,send};
}
it('pauses the archer before leaving reach and persists a sheet reaction through restart',()=>{
 const {f,b,send}=setup();
 expect(send('end','end turn')).toContain('leaving your reach');
 expect(b.positions.archer).toEqual({x:2,y:1});
 const saved=JSON.parse(JSON.stringify(f));
 expect(storyTurn(saved,'atk',attack,()=>1,b)).toContain('Damage');
 expect(storyTurn(saved,'atk',attack,()=>1,b)).toBeUndefined();
 expect(storyTurn(saved,'dmg',damage,()=>1,b)).toContain('defeated');
 expect(b.positions.archer).toEqual({x:2,y:1});
});
it('pass resumes movement and the enemy attack',()=>{
 const {f,b,send}=setup();send('end','end turn');
 expect(send('pass','pass')).toContain('misses');
 expect(f.turn).toBe(0);expect(b.positions.archer).not.toEqual({x:2,y:1});
});
it('checks departure on each step and refreshes the enemy reaction on its turn',()=>{
 const {f,send}=setup();
 send('n','step n');expect(f.enemies[0].reactionSpent).toBeUndefined();
 expect(send('w','step w')).toContain('misses the opportunity attack');
 send('e','step e');expect(send('w2','step w')).not.toContain('misses the opportunity attack');
 send('end','end turn');expect(f.enemies[0].reactionSpent).toBeUndefined();
});
it('disengage spends the action and protects subsequent movement this turn',()=>{
 const {f,send}=setup();send('d','disengage');
 expect(f.actionSpent).toBe(true);expect(send('w','step w')).not.toContain('misses the opportunity attack');
 expect(f.enemies[0].reactionSpent).toBeUndefined();
});

