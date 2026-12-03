import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each(['vex','pass','immune'])('tracks Vex eligibility and expiry: %s',choice=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Vex').replaceAll('Greataxe','Shortbow');d.content=d.content.replaceAll('Greataxe','Shortbow').replaceAll('Slashing','Piercing');
 let f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:10,speed:30,defenses:choice==='immune'?{piercing:'immune'}:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:15,y:0}}};
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>1,b);
 send('a',a);send('d',d);
 if(choice==='immune'){expect(f.phase).toBe('attack');expect(f.enemies[0].hp).toBe(30);return;}
 expect(f.phase).toBe('vex');send('choice',choice);f=JSON.parse(JSON.stringify(f));
 expect(f.heroes[0].vexTurns?.e).toBe(choice==='vex'?2:undefined);
 send('end','end turn');
 expect(f.heroes[0].vexTurns?.e).toBe(choice==='vex'?1:undefined);
 if(choice==='vex'){
   expect(send('normal',a)).toContain('Vex');
   expect(f.heroes[0].vexTurns.e).toBe(1);
   send('end2','end turn');
   expect(f.heroes[0].vexTurns.e).toBeUndefined();
 }
});
