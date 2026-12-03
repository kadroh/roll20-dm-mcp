import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each(['end turn','step w','pass'])('resolves Sap on the sheet path: %s',command=>{
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Sap').replaceAll('Greataxe','Longsword');d.content=d.content.replaceAll('Greataxe','Longsword');
 let f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:30,ac:10}]};
 const b={rows:['....'],positions:{[id]:{x:1,y:0},e:{x:2,y:0}}};
 const dice=[18,2,3];const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>dice.shift()??1,b);
 send('a',a);expect(send('d',d)).toContain('type sap');send('confirm',command==='pass'?'pass':'sap');
 f=JSON.parse(JSON.stringify(f));send('next',command==='pass'?'end turn':command);
 expect(f.heroes[0].hp===20).toBe(command!=='pass');expect(f.enemies[0].sapSources?.length??0).toBe(0);
});
it('expires an unused Sap when its source starts a turn',()=>{
 const f:any={order:['b','a','e'],turn:0,phase:'attack',seen:[],heroes:['a','b'].map(id=>({id,name:id,hp:10})),enemies:[{id:'e',name:'guard',hp:10,sapSources:['a','b']}]};
 storyTurn(f,'end',{playerid:'b',type:'general',content:'end turn'});
 expect(f.enemies[0].sapSources).toEqual(['b']);
});
