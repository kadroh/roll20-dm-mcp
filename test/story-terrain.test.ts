import {it,expect} from 'vitest';
import {attackAC,stepCost} from '../scripts/story-terrain.mjs';
import {meleePositionIssue} from '../scripts/combat-board-policy.mjs';
import {planEnemyTurn} from '../scripts/enemy-turn.mjs';
it('counts the strongest intervening cover for a ranged shot',()=>{
 const b={rows:['.h.H.'],positions:{a:{x:0,y:0},t:{x:4,y:0}}};
 expect(attackAC(b,{id:'a'},{id:'t',ac:12})).toBe(17);
 expect(meleePositionIssue({rows:b.rows,start:b.positions.a,position:b.positions.a,target:b.positions.t,occupied:[],reach:80,longRange:320})).toBeNull();
});
it('charges double for rubble and limits a dashing enemy to its budget',()=>{
 const board={rows:['.rrr.'],positions:{e:{x:0,y:0},h:{x:4,y:0}}};
 expect(stepCost(board.rows,{x:1,y:0})).toBe(10);
 const plan=planEnemyTurn({id:'e',speed:10},[{id:'h',hp:10}],board);
 expect(plan.dash).toBe(true);expect(plan.path.at(-1)).toEqual({x:2,y:0});expect(plan.target).toBeNull();
});
import {storyTurn} from '../scripts/story-turns.mjs';
it.each([1,20])('shove uses a single attack and moves the enemy only on a failed save (%i)',save=>{
 const f:any={order:['p','e'],turn:0,phase:'attack',seen:[],heroes:[{id:'p',name:'Hero',hp:10,strengthMod:3,proficiency:2,attacksPerAction:2}],enemies:[{id:'e',name:'Guard',hp:10}]};
 const b={rows:['....'],positions:{p:{x:0,y:0},e:{x:1,y:0}}};
 storyTurn(f,'push',{playerid:'p',type:'general',content:'shove'},()=>save,b);
 expect(f.attacksLeft).toBe(1);expect(b.positions.e.x).toBe(save===1?2:1);
 expect(f.reaction).toBeUndefined();
});
