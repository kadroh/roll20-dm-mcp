import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each(['graze','pass','immune'])('resolves Graze on a missed attack: %s',choice=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Graze').replaceAll('Greataxe','Greatsword');d.content=d.content.replaceAll('Greataxe','Greatsword').replaceAll('Slashing','Piercing');
 const f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:25,speed:30,defenses:choice==='immune'?{slashing:'immune'}:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>1,b);

 send('miss',a);
 expect(f.phase).toBe('graze');
 expect(f.actionSpent).toBe(true);
 send('choice',choice==='pass'?'pass':'graze');
 expect(f.enemies[0].hp).toBe(choice==='graze'?27:30);
 expect(f.phase).toBe('attack');
 send('choice','graze');
 expect(f.enemies[0].hp).toBe(choice==='graze'?27:30);
});
