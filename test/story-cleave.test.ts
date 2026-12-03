import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it('cleaves only a reachable neighbor and preserves Extra Attack after a restart',()=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 let f:any={heroes:[{id,char:a.characterId,hp:20,name:'Kekha',attacksPerAction:2}],enemies:['Guard','Scout','Distant'].map(name=>({name,id:name,hp:25,ac:10})),seen:[],order:[id,'Guard','Scout','Distant'],turn:0,phase:'attack'};
 const board={rows:['....','....'],positions:{[id]:{x:0,y:0},Guard:{x:1,y:0},Scout:{x:1,y:1},Distant:{x:2,y:0}}};
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{type:'general',playerid:id,content:m}:m,()=>1,board);
 send('a',a);const offer=send('d',d);expect(offer).toContain('cleave 1 for Scout');expect(offer).not.toContain('for Distant');
 send('choice','cleave 1');f=JSON.parse(JSON.stringify(f));send('second',a);send('second-d',d);
 expect(f.enemies[1].hp).toBe(13);expect(f.attacksLeft).toBe(1);
 expect(send('again','cleave')).toContain('No eligible');
});
