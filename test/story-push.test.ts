import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
import {hasPushMasteryCard} from '../scripts/story-push.mjs';
it.each([['.....',3],['...#.',2]])('resolves the same hit and accounts for terrain in %s',(row,end)=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage');a.content=a.content.replaceAll('Cleave','Push').replaceAll('Greataxe','Warhammer');d.content=d.content.replaceAll('Greataxe','Warhammer');
 const id=a.playerid;
 let f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:10,attacksPerAction:2}],enemies:[{id:'e',name:'Guard',hp:30,ac:12}]};
 const b={rows:[row],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 const send=(key,m)=>storyTurn(f,key,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>1,b);
 send('a',a);expect(send('d',d)).toContain('push 10');
 f=JSON.parse(JSON.stringify(f));send('move','push 10');
 expect(b.positions.e.x).toBe(end);expect(f.attacksLeft).toBe(1);expect(f.enemies[0].hp).toBe(15);
 expect(send('move','push 10')).toBeUndefined();expect(f.reaction).toBeUndefined();
});
it('requires the mastery button rather than a word in the description',()=>{
 expect(hasPushMasteryCard('<button data-sheet-action="mastery"><span>Cleave</span></button><button><span>Push</span></button>')).toBe(false);
});
