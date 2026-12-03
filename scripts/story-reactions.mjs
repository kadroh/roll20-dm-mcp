import {toppleDC,resolveTopple} from './story-topple.mjs';
import {grazeDamage,grazePrompt,hasMasteryCard} from './story-push.mjs';
import {attackAC} from './story-terrain.mjs';
import {helpingActors,helpHint} from './story-help.mjs';
import {terrain} from './map-builder.mjs';
import {meleePositionIssue} from './combat-board-policy.mjs';
import {weaponDistance} from './weapon-distance.mjs';
import {parseSheetWeaponRoll} from './combat-sheet-rolls.mjs';

const directions={n:[0,-1],ne:[1,-1],e:[1,0],se:[1,1],s:[0,1],sw:[-1,1],w:[-1,0],nw:[-1,-1]};
export function playerStep(hero,dir,board){
  const p=board?.positions?.[hero.id],offset=directions[dir];
  if(!p||!offset)return null;
  const q={x:p.x+offset[0],y:p.y+offset[1]};
  const open=(x,y)=>terrain[board.rows[y]?.[x]]?.walkable;
  if(!open(q.x,q.y)||(offset[0]&&offset[1]&&(!open(p.x,q.y)||!open(q.x,p.y))))return null;
  return Object.values(board.positions).some(t=>t.x===q.x&&t.y===q.y)?null:[p,q];
}

export function leavingReach(reactor,from,to,board){
  const origin=board.positions[reactor.id];
  if(!origin || reactor.hp<=0 || reactor.reactionSpent)return false;
  const reach=reactor.meleeReach??reactor.attack?.reach??5;
  const within=target=>!meleePositionIssue({rows:board.rows,position:origin,start:origin,target,reach,occupied:[]});
  return within(from)&&!within(to);
}

export function reactionPrompt(f){
  const r=f.reaction,h=f.heroes.find(h=>h.id===r.hero),e=f.enemies.find(e=>e.id===r.foe);
  if(r.toppleChoice)return h.name+', if you have Topple mastery with this weapon, type topple for a DC '+r.toppleDC+' Constitution save, or type pass.';
  if(r.graze)return h.name+', you missed. '+grazePrompt;
  if(r.vexChoice)return h.name+', if you have Vex mastery with this weapon, type vex. Otherwise type pass.';
  if(r.cure)return h.name+', type release cure wounds or pass.';
  if(r.fireball)return h.name+', '+(r.ally?f.heroes.find(a=>a.id===r.ally):e).name+(r.approach?' enters the blast area.':r.ally?' starts their turn.':' starts its turn.')+' Type release fireball or pass.';
  if(r.declared&&r.move)return h.name+', trigger confirmed. Type move followed by compass directions or pass.';
  if(r.declared&&!r.row)return h.name+', trigger confirmed. Click one weapon attack against '+e.name+' or type pass.';
  if(r.move)return h.name+', '+(r.ally?f.heroes.find(a=>a.id===r.ally):e).name+' starts their turn. Type move followed by compass directions (for example move N NE E), or pass.';
  if(r.ally&&r.readied&&!r.row)return h.name+', '+f.heroes.find(a=>a.id===r.ally).name+' starts their turn. Click one weapon attack against '+e.name+' or type pass.';
  if(r.readied)return h.name+(r.row?', click Damage on your readied attack.':', '+e.name+(r.approach?' comes within 5 feet.':' starts its turn.')+' Click one weapon attack or type pass.');
  return h.name+(r.row?', click Damage on your opportunity attack.':', '+e.name+' is leaving your reach. Click a melee attack on your sheet or type pass.'+helpHint(f,h,e)+(h.vexTurns?.[e.id]?' Vex applies to this attack.':''));
}

export function respondToReaction(f,hero,m,board,deal,die){
  const r=f.reaction,foe=f.enemies.find(e=>e.id===r.foe);
  if(hero.id!==r.hero)return null;
  if(r.toppleChoice){
    if(m.type!=='general'||!/^(topple|pass)$/i.test(m.content.trim()))return null;
    if(m.content.trim().toLowerCase()==='pass')return {done:true,text:hero.name+' passes on Topple.'};
    const text=resolveTopple(foe,r.toppleDC,die);
    return {done:true,text,toppled:foe.prone};
  }
  if(r.graze){
    if(m.type!=='general'||!/^(graze|pass)$/i.test(m.content.trim()))return null;
    return {done:true,text:m.content.trim().toLowerCase()==='graze'?deal(foe,r.graze.amount,r.graze.type):hero.name+' passes on Graze.'};
  }
  if(r.vexChoice){
    if(m.type!=='general'||!/^(vex|pass)$/i.test(m.content.trim()))return null;
    if(m.content.trim().toLowerCase()==='pass')return {done:true,text:hero.name+' passes on Vex.'};
    (hero.vexTurns??={})[foe.id]=1;
    return {done:true,text:hero.name+' vexes '+foe.name+'.'};
  }
  if(!r.row && m.type==='general' && /^pass[.!]?$/i.test(m.content.trim()))return {done:true,text:hero.name+' lets '+foe.name+' pass.'};
  const kind=r.row?'damage':'attack';
  const roll=parseSheetWeaponRoll(m,{characterId:hero.char,kind,rowId:r.row,critical:r.critical});
  if(!roll)return null;
  if(!r.row){
    const origin=board?.positions?.[hero.id],from=board?.positions?.[foe.id];
    if(!origin||!from)return null;
    const profile=weaponDistance(roll.name,m.content,origin,from);
    if(!profile)return null;
    if(!r.readied&&(profile.longRange||!leavingReach({...hero,meleeReach:profile.reach},from,r.to,board)))return null;
    const helpers=helpingActors(f,hero,foe);
    const adjacent=Math.max(Math.abs(origin.x-from.x),Math.abs(origin.y-from.y))<=1;
    const advantage=Boolean(helpers.length||hero.vexTurns?.[foe.id]||(foe.prone&&adjacent));
    const feet=5*Math.max(Math.abs(origin.x-from.x),Math.abs(origin.y-from.y));
    const disadvantage=(foe.prone&&!adjacent)||(profile.longRange&&(adjacent||feet>profile.reach));
    if(r.readied){
      const issue=meleePositionIssue({rows:board.rows,start:origin,position:origin,target:from,occupied:[],...profile,mode:advantage&&disadvantage?'disadvantage':roll.mode});
      if(issue)return {done:false,text:'Readied attack held: '+issue+'. Retry or type pass.'};
    }
    if((advantage||disadvantage)&&roll.mode!==(advantage&&disadvantage?'normal':advantage?'advantage':'disadvantage'))return null;
    if(hero.vexTurns)delete hero.vexTurns[foe.id];
    for(const helper of helpers)delete helper.helpTarget;
    delete hero.hiddenFrom;hero.reactionSpent=true;
    const d=roll.dice[0];
    if(d===1 || (d!==20 && roll.total<attackAC(board,hero,foe))){
      r.graze=grazeDamage(m.content);
      if(r.graze)return {done:false,text:reactionPrompt(f)};
      return {done:true,text:hero.name+' misses.'};
    }
    const topple=!foe.prone&&hasMasteryCard(m.content,'topple');
    if(topple)r.toppleDC=toppleDC(m.content);
    r.vex=hasMasteryCard(m.content,'vex');r.row=roll.rowId;r.critical=d===20;
    const review=topple&&r.toppleDC===null?'GM review needed for Topple: the sheet did not show both save DC modifiers. ':'';
    return {done:false,text:review+reactionPrompt(f)};
  }
  if(!roll.packets && Object.values(foe.defenses??{}).some(v=>v!=='normal'))return null;
  const before=foe.hp+(foe.tempHp??0);
  const text=(roll.packets??[{amount:roll.total,type:null}]).map(p=>deal(foe,p.amount,p.type)).join(' ');
  if(Number.isInteger(r.toppleDC)&&foe.hp>0&&!foe.prone){
    r.toppleChoice=true;
    return {done:false,text:text+' '+reactionPrompt(f)};
  }
  if(r.vex&&foe.hp>0&&foe.hp+(foe.tempHp??0)<before){
    r.vexChoice=true;
    return {done:false,text:text+' '+reactionPrompt(f)};
  }
  return {done:true,text};
}
