import {applyPacket,damageTypes} from './combat-defenses.mjs';
import {attackAC} from './story-terrain.mjs';
import {blocksSight} from './map-builder.mjs';

function clearPath(rows,a,b){
  let x=a.x,y=a.y,ix=0,iy=0;
  const dx=b.x-x,dy=b.y-y,open=(cx,cy)=>rows[cy]?.[cx]&&!blocksSight(rows[cy][cx]);
  if(!open(x,y)||!open(b.x,b.y))return false;
  while(x!==b.x||y!==b.y){
    const cross=(1+2*ix)*Math.abs(dy)-(1+2*iy)*Math.abs(dx);
    if(!cross&&(!open(x+Math.sign(dx),y)||!open(x,y+Math.sign(dy))))return false;
    if(cross<=0){x+=Math.sign(dx);ix++;}
    if(cross>=0){y+=Math.sign(dy);iy++;}
    if(!open(x,y))return false;
  }
  return true;
}

// Grid distance follows the table's 5-foot square movement convention.
export function spellRange(name,range,origin,target){
  if(typeof name!=='string'||!name.trim()||!Number.isSafeInteger(range)||range<5||range>5280||
    !Number.isSafeInteger(origin?.x)||!Number.isSafeInteger(origin?.y)||
    !Number.isSafeInteger(target?.x)||!Number.isSafeInteger(target?.y))return null;
  const feet=5*Math.max(Math.abs(origin.x-target.x),Math.abs(origin.y-target.y));
  return feet<=range?{feet,range}:null;
}

function validRoll(attack){
  if(!attack||!Number.isSafeInteger(attack.total)||!Array.isArray(attack.dice)||
    !['normal','advantage','disadvantage'].includes(attack.mode))return false;
  const expected=attack.mode==='normal'?1:2;
  return attack.dice.length===expected&&attack.dice.every(d=>Number.isSafeInteger(d)&&d>=1&&d<=20)&&
    Number.isSafeInteger(attack.bonus)&&attack.bonus>=-10&&attack.bonus<=30&&
    attack.total===(attack.mode==='advantage'?Math.max(...attack.dice):attack.mode==='disadvantage'?Math.min(...attack.dice):attack.dice[0])+attack.bonus;
}

export function resolveSpellAttack({caster,target,board,attack,damage,slot=null,key}){
  const origin=board?.positions?.[caster?.id],destination=board?.positions?.[target?.id];
  if(!caster||!target||!Number.isSafeInteger(target.hp)||!Number.isSafeInteger(target.ac)||!origin||!destination||!Array.isArray(board?.rows))
    return {error:'Verify caster and target sheets and token positions.'};
  if(!validRoll(attack))return {error:'A verified public spell attack roll with its bonus and dice is required.'};
  if(slot!==null&&(!Number.isSafeInteger(slot.before)||slot.before<1||!slot.field||!slot.charId))
    return {error:'A verified remaining spell slot is required.'};
  const profile=spellRange(attack.name,attack.range,origin,destination);
  if(!profile)return {error:'Target is outside this spell’s range.'};
  if(!clearPath(board.rows,origin,destination))return {error:'The spell has no clear path to the target.'};
  const totalAC=attackAC(board,caster,target);
  if(!Number.isSafeInteger(totalAC)||totalAC<1)return {error:'Target AC and cover could not be verified.'};
  const die=attack.mode==='advantage'?Math.max(...attack.dice):attack.mode==='disadvantage'?Math.min(...attack.dice):attack.dice[0];
  const critical=die===20,hit=die!==1&&(critical||attack.total>=totalAC);
  if(hit&&(!damage||!Array.isArray(damage.packets)||!damage.packets.length||damage.packets.some(p=>!damageTypes.has(p.type)||!Number.isSafeInteger(p.amount)||p.amount<0)||
    typeof damage.critical!=='boolean'||damage.critical!==critical))
    return {error:critical?'A matching critical damage card with verified damage types and totals is required.':'Spell damage must include verified damage types and totals.'};
  const result={key,hit,critical,attackTotal:attack.total,ac:totalAC,range:profile,
    spend:slot?{...slot,after:slot.before-1}:null,damage:[]};
  if(hit)for(const packet of damage.packets){
    const applied=applyPacket(target,packet.amount,packet.type);
    result.damage.push({type:packet.type,...applied});
  }
  const damageText=result.damage.map(d=>target.name+' takes '+d.damage+' '+d.type+' damage.').join(' ');
  return {result,text:hit?attack.name+' hits '+target.name+(critical?' (critical hit).':'.')+' '+damageText:attack.name+' misses '+target.name+'.'};
}
