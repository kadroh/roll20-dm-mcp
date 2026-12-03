import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each([9,10])('resolves Medicine %i from the acting sheet after restart',total=>{
 let f:any={heroes:[{id:'p',char:'sheet',name:'Test Hero',hp:10},{id:'a',name:'Kekha Stormleaper',hp:0,failures:2}],enemies:[{id:'e',name:'Guard',hp:10}],phase:'attack',seen:[],turn:0,order:['p','a','e']};
 const board={rows:['....'],positions:{p:{x:0,y:0},a:{x:2,y:0}}};
 const act={playerid:'p',type:'general',content:'I try to stabilize Kekha.'};
 expect(storyTurn(f,'far',act,undefined,board)).toContain('Move beside');
 board.positions.a.x=1;
 expect(storyTurn(f,'aid',act,undefined,board)).toContain('click Medicine');
 f=JSON.parse(JSON.stringify(f));
 const card={playerid:'p',type:'advancedroll',characterId:'sheet',content:'<div>Medicine Check</div><div>'+total+'</div> Details Total '+total};
 storyTurn(f,'wrong',{...card,characterId:'another'},undefined,board);
 expect(f.phase).toBe('medicine');
 storyTurn(f,'result',card,undefined,board);
 expect(f).toMatchObject({phase:'attack',actionSpent:true,turn:0});
 expect(Boolean(f.heroes[1].stable)).toBe(total>=10);
 expect(f.heroes[1].failures).toBe(total>=10?0:2);
 expect(storyTurn(f,'result',card,undefined,board)).toBeUndefined();
});
