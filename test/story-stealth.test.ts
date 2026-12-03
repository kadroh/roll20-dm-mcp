import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
const attack=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
function setup(){
 const h={id:attack.playerid,char:attack.characterId,name:'Kekha',hp:30,ac:10};
 let f:any={heroes:[h],enemies:[{id:'a',name:'Archer',hp:20},{id:'g',name:'Guard',hp:30,ac:12}],order:[h.id,'a','g'],turn:0,phase:'attack',seen:[]};
 const board={rows:['..#..','..#..'],positions:{[h.id]:{x:1,y:0},g:{x:1,y:1},a:{x:3,y:0}}};
 let k=0;
 const send=(m,die=()=>1)=>storyTurn(f,String(++k),typeof m==='string'?{type:'general',playerid:h.id,content:m}:m,die,board);
 const stealth=n=>({type:'advancedroll',playerid:h.id,characterId:h.char,content:'Stealth Check '+n+' Details Total '+n});
 return {send,stealth,board,get:()=>f,restart:()=>{f=JSON.parse(JSON.stringify(f));}};
}
it('tracks each observer, spends the search action, and reveals an accepted attack after restart',()=>{
 const s=setup();expect(s.send('I hide')).toContain('click Stealth');
 expect(s.send(s.stealth(16))).toContain('hides from Archer');
 s.restart();expect(s.get().heroes[0].hiddenFrom).toEqual({a:16});
 expect(s.send('end turn')).toContain('loses the trail');
 s.send('target 2');s.send(attack);expect(s.get().heroes[0].hiddenFrom).toBeUndefined();
});
it('allows search to locate a hidden hero without a same-turn attack',()=>{
 const s=setup();s.send('hide');s.send(s.stealth(15));
 const report=s.send('end turn',()=>15);
 expect(report).toContain('locates Kekha');expect(report).not.toContain('Archer hits');
 expect(s.get().heroes[0].hiddenFrom).toEqual({});
});
it('rejects exposed hiding and spends an action on a failed legal attempt',()=>{
 const s=setup();s.board.positions.a={x:0,y:0};expect(s.send('hide')).toContain('Find cover');
 expect(s.get().actionSpent).toBeUndefined();s.board.positions.a={x:3,y:0};
 s.send('hide');expect(s.send(s.stealth(14))).toContain('fails to hide');expect(s.get().actionSpent).toBe(true);
});
