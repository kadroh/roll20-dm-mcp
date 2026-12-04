import {stepCost} from './story-terrain.mjs';
import {terrain, blocksSight} from './map-builder.mjs';
import {meleePositionIssue} from './combat-board-policy.mjs';

// Crossed grid boundaries block sight at walls, solid obstacles and closed corners.
export function clearShot(rows, from, to) {
  const clear=(x,y)=>rows[y]?.[x] && !blocksSight(rows[y][x]);
  const dx=to.x-from.x,dy=to.y-from.y;
  let {x,y}=from,ix=0,iy=0;
  while(x!==to.x || y!==to.y){
    const crossing=(2*ix+1)*Math.abs(dy)-(2*iy+1)*Math.abs(dx);
    if(crossing===0 && (!clear(x+Math.sign(dx),y)||!clear(x,y+Math.sign(dy))))return false;
    if(crossing<=0){x+=Math.sign(dx);ix++;}
    if(crossing>=0){y+=Math.sign(dy);iy++;}
    if(!clear(x,y))return false;
  }
  return true;
}

// Breadth-first search finds the fewest grid steps to a legal attacking square.
export function planEnemyTurn(foe, heroes, board) {
  const start=board?.positions?.[foe.id];
  if(!start || !board.rows)return null;
  const key=p=>p.x+','+p.y;
  const occupied=new Set(Object.entries(board.positions).filter(([id])=>id!==foe.id).map(([,p])=>key(p)));
  const open=(x,y)=>Boolean(terrain[board.rows[y]?.[x]]?.walkable);
  const queue=[start], parents=new Map([[key(start),null]]);
  const choices=heroes.filter(h=>h.hp>0 && board.positions[h.id]);
  if(!choices.length || !open(start.x,start.y))return null;
  const budget=Math.floor((foe.speed??30)/5);
  const reach=foe.attack?.reach??5;
  for(let i=0;i<queue.length;i++){
    const cell=queue[i];
    const distance=h=>5*Math.max(Math.abs(cell.x-board.positions[h.id].x),Math.abs(cell.y-board.positions[h.id].y));
    const ranged=foe.attack?.longRange>0;
    const threatened=ranged && choices.some(h=>distance(h)<=5 && clearShot(board.rows,cell,board.positions[h.id]));
    const legal=ranged
      ? choices.filter(h=>distance(h)<=foe.attack.longRange && clearShot(board.rows,cell,board.positions[h.id]))
      : choices.filter(h=>!meleePositionIssue({rows:board.rows,start:cell,position:cell,target:board.positions[h.id],occupied:[],reach}));
    const target=legal.find(h=>!ranged||distance(h)<=foe.attack.range)??legal[0];
    if(target && ranged && threatened && i===0 && budget>0){
      // Step clear for a normal shot if a single legal step suffices.
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const next={x:cell.x+dx,y:cell.y+dy};
        if(!open(next.x,next.y)||occupied.has(key(next))||stepCost(board.rows,next)>budget*5)continue;
        if(dx&&dy&&(!open(next.x,cell.y)||!open(cell.x,next.y)))continue;
        const feet=h=>5*Math.max(Math.abs(next.x-board.positions[h.id].x),Math.abs(next.y-board.positions[h.id].y));
        if(choices.some(h=>feet(h)<=5 && clearShot(board.rows,next,board.positions[h.id])))continue;
        const shot=choices.find(h=>feet(h)<=foe.attack.range && clearShot(board.rows,next,board.positions[h.id]));
        if(shot)return {target:shot,path:[cell,next],dash:false,disadvantage:false};
      }
    }
    if(target){
      const path=[];
      for(let p=cell;p;p=parents.get(key(p)))path.push(p);
      path.reverse();
      const dash=path.slice(1).reduce((sum,p)=>sum+stepCost(board.rows,p),0)>budget*5;
      let left=budget*5*(dash?2:1),end=1;
      while(end<path.length && left>=stepCost(board.rows,path[end])){
        left-=stepCost(board.rows,path[end++]);
      }
      return {disadvantage:ranged&&(threatened||distance(target)>foe.attack.range),target:dash?null:target,path:path.slice(0,end),dash};
    }
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const next={x:cell.x+dx,y:cell.y+dy},k=key(next);
      if(parents.has(k)||occupied.has(k)||!open(next.x,next.y))continue;
      if(dx&&dy&&(!open(next.x,cell.y)||!open(cell.x,next.y)))continue;
      parents.set(k,cell);queue.push(next);
    }
  }
  return null;
}
