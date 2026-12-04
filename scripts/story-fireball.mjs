import {coverBonus} from './story-terrain.mjs';
import {blocksSight} from './map-builder.mjs';
import {hasDodge} from './story-maneuvers.mjs';
import {concentrationDamage,endConcentration} from './story-concentration.mjs';
import {resolveHeroInjury} from './hero-injury.mjs';
import {applyPacket} from './combat-defenses.mjs';

function clear(rows,a,b){
  let x=a.x,y=a.y,ix=0,iy=0;
  const dx=b.x-x,dy=b.y-y;
  const open=(x,y)=>rows[y]?.[x]&&!blocksSight(rows[y][x]);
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
export function inBlast(rows,center,cell){
  return Math.hypot(cell.x-center.x,cell.y-center.y)<=4 && clear(rows,center,cell);
}
export function blastPreview(board,actor,x,y){
  const center={x,y},origin=board.positions[actor];
  if(!origin||!Number.isInteger(x)||!Number.isInteger(y)||Math.hypot(x-origin.x,y-origin.y)>30||!clear(board.rows,origin,center))throw Error('Choose a visible map cell within 150 feet.');
  return Object.entries(board.positions).filter(([,p])=>inBlast(board.rows,center,p)).map(([id])=>id).sort();
}
export function castFireball(f,hero,command,key,board,die){
  if(command==='cancel cast'){delete f.preview;return {text:'Cast canceled.'};}
  const onEntry=command==='hold fireball on entry';
  const holding=onEntry||command==='hold fireball';
  const releasing=command==='release fireball';
  const preview=releasing?hero.heldFireball:f.preview;
  const aim=/^fireball (\d+)[ ,]+(\d+)$/.exec(command);
  if(!aim&&!((holding||releasing||command==='cast fireball')&&preview?.actor===hero.id))return null;
  if(!board||board.error)return {text:board?.error||'Cannot verify the map and caster sheet.'};
  const x=aim?Number(aim[1]):preview.x,y=aim?Number(aim[2]):preview.y;
  let targets;try{targets=blastPreview(board,hero.id,x,y);}catch(e){return {text:e.message};}
  const actors=[...f.heroes,...f.enemies];
  if(!targets.length&&!aim&&!onEntry)return {text:'No combatants in the blast. Choose another center.'};
  if(!releasing && (!Number.isInteger(board.slot?.before)||board.slot.before<1||!Number.isInteger(board.dc)||board.dc<1||board.dc>30))return {text:'A readable remaining level-three slot and spell save DC are required.'};
  if(targets.some(id=>!Number.isSafeInteger(board.saves?.[id])))return {text:'Missing a Dexterity save modifier. No slot spent.'};
  if(aim||JSON.stringify(targets)!==JSON.stringify(preview.targets)){
    if(aim&&!targets.length){
      f.preview={actor:hero.id,x,y,targets};
      return {text:'The blast area is empty. Type hold fireball on entry to wait for the selected enemy, or choose another center.'};
    }
    if(releasing){
      preview.targets=targets;
      return {text:'Blast now includes '+targets.map(id=>actors.find(a=>a.id===id).name).join(', ')+'. Type release fireball again or pass.'};
    }
    f.preview={actor:hero.id,x,y,targets};return {text:'Fireball includes '+targets.map(id=>actors.find(a=>a.id===id).name+(f.heroes.some(h=>h.id===id)?' (party)':'')).join(', ')+'. Type cast fireball now, hold fireball for the selected enemy�s turn, hold fireball on ALLY, hold fireball on entry, or cancel cast.'};
  }
  if(holding){
    if(hero.reactionSpent)return {text:'Your reaction is unavailable.'};
    if(hero.concentration)endConcentration(hero);
    hero.heldFireball={...preview,dc:board.dc,onEntry};
    hero.concentration='held Fireball';
    f.cast={key,spend:{...board.slot,after:board.slot.before-1}};
    delete f.preview;
    return {spent:true,text:'Fireball held. The slot is spent and you are concentrating.'};
  }
  const dc=releasing?preview.dc:board.dc;
  if(releasing){
    endConcentration(hero);hero.reactionSpent=true;
  }
  const damage=Array.from({length:8},()=>die(6)).reduce((a,b)=>a+b,0);
  const outcomes=targets.map(id=>{
    const target=actors.find(a=>a.id===id),isHero=f.heroes.includes(target);
    const save=isHero&&target.hp===0?null:(hasDodge(target)?Math.max(die(20),die(20)):die(20))+board.saves?.[id]+Math.max(target.coverBonus??0,coverBonus(board,{x,y},board.positions[id]));
    const packet=applyPacket(target,save!==null&&save>=dc?Math.floor(damage/2):damage,'fire');
    const injury=isHero?[resolveHeroInjury(target,packet),concentrationDamage(target,packet.damage)].filter(Boolean).join(' '):'';
    return {id,name:target.name,save,injury,damage:packet.damage,hp:target.hp};
  });
  if(!releasing)f.cast={key,damage,outcomes,spend:{...board.slot,after:board.slot.before-1}};delete f.preview;
  return {spent:true,text:'Fireball rolled '+damage+' fire damage. '+outcomes.map(o=>o.name+(o.save===null?' automatically failed':(' rolled '+o.save))+' ('+o.damage+' damage)'+(o.injury?' '+o.injury:'')).join(', ')+'.'};
}
