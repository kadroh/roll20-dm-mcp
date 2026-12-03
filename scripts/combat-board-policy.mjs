import {terrain} from './map-builder.mjs';
import {pathToAdjacent} from './combat-controller.mjs';
export function meleePositionIssue({rows,start,position:p,target:e,occupied,budget=6,reach=5,longRange=0,mode='normal'}){
 const walk=p=>Boolean(terrain[rows[p.y]?.[p.x]]?.walkable);
 if(![start,p,e].every(q=>Number.isInteger(q.x)&&Number.isInteger(q.y)))return 'token must be centered in a grid square';
 if(!walk(p)||occupied.some(q=>q.x===p.x&&q.y===p.y))return 'your token occupies a blocked or occupied square';
 const trace=longRange?(q=>walk(q)||terrain[rows[q.y]?.[q.x]]?.cover):walk;
 const dx=e.x-p.x,dy=e.y-p.y,steps=Math.max(Math.abs(dx),Math.abs(dy)),feet=steps*5;
 if(!steps||feet>Math.max(reach,longRange))return reach===5&&!longRange?'your token must be beside the target, including diagonally':'target is outside weapon range';
 if(longRange&&(feet>reach||feet===5)&&mode!=='disadvantage')return 'roll with disadvantage for this distance';
 // Trace every crossed grid boundary, including both sides of a corner.
 let x=p.x,y=p.y,ix=0,iy=0;
 while(x!==e.x||y!==e.y){
  const cross=(1+2*ix)*Math.abs(dy)-(1+2*iy)*Math.abs(dx);
  if(cross===0&&(!trace({x:x+Math.sign(dx),y})||!trace({x,y:y+Math.sign(dy)})))return 'a blocked corner prevents this attack';
  if(cross<=0){x+=Math.sign(dx);ix++;}
  if(cross>=0){y+=Math.sign(dy);iy++;}
  if(!trace({x,y}))return 'terrain blocks this attack';
 }
 if((start.x!==p.x||start.y!==p.y)&&pathToAdjacent(rows,start,p,occupied,budget-1)===null)return 'that position exceeds the rehearsal movement allowance';
 return null;
}
export function resumeIssue(journal,{pageId,hpById,tracker}){
 if(journal.pending||journal.proposedCombat)return 'An earlier write is unresolved';
 if(pageId!==journal.pageId)return 'The player map changed';
 if(!journal.combat?.roster.every(a=>hpById[a.id]===a.hp))return 'Live HP differs from saved combat HP';
 if(journal.combat.status==='active'){
  const s=journal.combat,expected=s.order.slice(s.turn).concat(s.order.slice(0,s.turn));
  if(tracker.length!==expected.length||tracker.some((e,i)=>e.id!==expected[i]||Number(e.pr)!==s.initiatives[e.id]))return 'The initiative tracker changed';
 }
 return null;
}
