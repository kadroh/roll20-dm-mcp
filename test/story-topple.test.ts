import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each(['fail','tie','pass','immune'])('resolves Topple on a hit: %s',choice=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Topple').replaceAll('Greataxe','Maul');d.content=d.content.replaceAll('Greataxe','Maul');
 const f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:12,constitutionSave:2,speed:30,defenses:choice==='immune'?{slashing:'immune'}:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>choice==='tie'?11:10,b);


 send('attack',a);
 send('damage',d);
 expect(f.phase).toBe('topple');
 expect(f.topple.dc).toBe(13);
 send('choice',choice==='pass'?'pass':'topple');
 expect(Boolean(f.enemies[0].prone)).toBe(choice==='fail'||choice==='immune');
 expect(f.phase).toBe('attack');
 expect(f.actionSpent).toBe(true);
});

it.each(['fail','tie','pass','immune'])('resolves Topple before opportunity movement: %s',choice=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Topple').replaceAll('Greataxe','Maul');d.content=d.content.replaceAll('Greataxe','Maul');
 const f:any={order:[id,'e'],turn:1,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:12,constitutionSave:2,speed:30,defenses:choice==='immune'?{slashing:'immune'}:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>choice==='tie'?11:10,b);


 f.reaction={hero:id,foe:'e',to:{x:2,y:0}};
 f.enemyContinuation={path:[b.positions.e,{x:2,y:0}],dash:true,offered:[]};
 send('attack',a);
 expect(send('damage',d)).toContain('DC 13');
 const hp=f.enemies[0].hp;
 send('choice',choice==='pass'?'pass':'topple');
 const fell=choice==='fail'||choice==='immune';
 expect(Boolean(f.enemies[0].prone)).toBe(fell);
 expect(b.positions.e.x).toBe(fell?1:2);
 expect(f.enemies[0].hp).toBe(hp);
 expect(f.reaction).toBeUndefined();
});
