import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it('holds an invalid Help attempt and spends the valid one on the first allied swing even on a miss',()=>{
 const a=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8')),id=a.playerid;
 const helper={id:'h',name:'Test Hero',hp:15};
 let f:any={phase:'attack',heroes:[helper,{id,char:a.characterId,name:'Kekha',hp:15}],enemies:[{id:'e',name:'Guard',hp:20,ac:30}],order:['h',id,'e'],turn:0,seen:[]};
 const b={rows:['....','....'],positions:{h:{x:3,y:0},[id]:{x:1,y:1},e:{x:1,y:0}}};
 const send=(k,c)=>storyTurn(f,k,typeof c==='string'?{type:'general',playerid:'h',content:c}:c,()=>1,b);
 expect(send('far','help attack')).toContain('5 feet');expect(f.actionSpent).toBeUndefined();
 b.positions.h.x=0;send('help','distract Guard');expect(f.actionSpent).toBe(true);
 send('end','end turn');f=JSON.parse(JSON.stringify(f));
 expect(send('normal',a)).toContain('Roll with advantage');
 const adv=structuredClone(a);adv.content=adv.content.replaceAll('result--Normal','result--Advantage').replace(/data-result="\d+"/,'data-result="23"');
 adv.rolls.Base.results={resultType:'sum',total:18,rolls:[{type:'R',sides:20,results:[{v:18},{v:4,d:true}]}]};
 expect(send('adv',adv)).toContain('Miss.');expect(f.heroes[0].helpTarget).toBeUndefined();
});
