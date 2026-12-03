import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
const make=()=>({heroes:['A','B'].map(id=>({id,name:id,hp:10})),enemies:[{id:'g',name:'Guard',hp:4,hpMax:16},{id:'s',name:'Scout',hp:10}],order:['A','g','s','B'],turn:0,phase:'attack',seen:[]});
it('keeps a living captive, continues against the scout and records both when the party retreats',()=>{
 let f:any=make();let i=0;
 const send=(p,c)=>storyTurn(f,String(++i),{playerid:p,type:'general',content:c},()=>1);
 expect(send('A','demand surrender Guard')).toContain('offers');
 send('A','accept');f=JSON.parse(JSON.stringify(f));send('A','accept');
 expect(f.parley).toBeDefined();send('B','accept');
 expect(f.enemies[0]).toMatchObject({hp:4,surrendered:true});expect(f.order).toEqual(['A','s','B']);
 send('A','end turn');expect(f.order[f.turn]).toBe('B');
 send('B','retreat');send('A','accept');send('B','accept');
 expect(f.outcome).toMatch(/Party retreated.*Guard surrendered alive.*Scout remains hostile/);
});
it('allows refusal, dissent and ending combat by accepting the last surrender',()=>{
 const f:any=make();f.enemies.pop();f.order=['A','g','B'];f.enemies[0].hp=16;
 const send=(p,c,k)=>storyTurn(f,k,{playerid:p,type:'general',content:c});
 expect(send('A','demand surrender','1')).toContain('refuses');
 f.enemies[0].hp=3;send('A','demand surrender','2');send('B','decline','3');
 expect(f.phase).toBe('attack');expect(f.parley).toBeUndefined();
 send('A','demand surrender','4');send('B','accept','5');send('A','accept','6');
 expect(f.phase).toBe('done');expect(f.outcome).toContain('Guard surrendered alive');
 expect(send('A','accept','6')).toBeUndefined();
});
