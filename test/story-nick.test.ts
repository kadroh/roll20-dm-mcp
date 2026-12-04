import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each(['hit','miss','cancel'])('tracks the extra Nick attack: %s',choice=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Nick').replaceAll('Greataxe','Dagger');d.content=d.content.replaceAll('Greataxe','Dagger');
 const f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:12,constitutionSave:2,speed:30,defenses:choice==='immune'?{slashing:'immune'}:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 a.content=a.content.replace('Properties: Heavy, Two-Handed','Properties: Finesse, Light');
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>choice==='tie'?11:10,b);



 send('a',a);send('d',d);
 const before=f.enemies[0].hp;
 send('request','nick');
 expect(send('same',a)).toContain('different');
 if(choice==='cancel'){
   send('cancel','cancel nick');
   expect(f.nickUsed).toBeUndefined();
   return;
 }
 a.action.args[0]='second';d.action.args[0]='second';
 if(choice==='miss')f.enemies[0].ac=30;
 send('second',a);
 if(choice==='hit')send('second-damage',d);
 expect(before-f.enemies[0].hp).toBe(choice==='hit'?30-before-3:0);
 expect(f.nickUsed).toBe(true);
 expect(f.attacksLeft).toBe(0);
 expect(f.bonusSpent).toBeUndefined();
 send('again','nick');
 expect(f.phase).toBe('attack');
});
