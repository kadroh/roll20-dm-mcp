import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
function setup(rows=['.....']){
 const f:any={phase:'attack',order:['p','e'],turn:0,seen:[],heroes:[{id:'p',name:'Hero',hp:12,speed:30}],enemies:[{id:'e',name:'Guard',hp:10,grip:{holder:'p',dc:13}}]};
 const board={rows,positions:{p:{x:2,y:0},e:{x:1,y:0}}};
 const drag=(key='drag')=>storyTurn(f,key,{playerid:'p',type:'general',content:'drag e'},()=>1,board);
 return {f,board,drag};
}
it('moves both tokens, preserves the hold and charges for rubble and dragging once',()=>{
 const {f,board,drag}=setup(['...r.']);expect(drag()).toContain('15 feet of movement');
 expect(board.positions).toEqual({p:{x:3,y:0},e:{x:2,y:0}});
 expect(f.enemies[0].grip.holder).toBe('p');expect(f.enemies[0].reactionSpent).toBeUndefined();
 expect(drag()).toBeUndefined();expect(f.walked).toBe(15);
});
it('does not move either token through walls or with insufficient movement',()=>{
 const wall=setup(['...#.']);expect(wall.drag()).toContain('blocked');
 const {f,board,drag}=setup();f.walked=25;expect(drag()).toContain('No movement left');
 expect(f.walked).toBe(25);expect(board.positions.p.x).toBe(2);expect(board.positions.e.x).toBe(1);
});
