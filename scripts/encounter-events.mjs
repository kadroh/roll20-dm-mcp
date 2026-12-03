import {applyPacket,damageTypes} from './combat-defenses.mjs';

function integer(value,min,max){
  if(!Number.isSafeInteger(value)||value<min||value>max)throw Error('Value outside supported range');
  return value;
}
function packets(target,parts,half=false){
  const totals=new Map();
  for(const {type,amount} of parts){
    if(!damageTypes.has(type))throw Error('Unknown damage type');
    totals.set(type,(totals.get(type)||0)+integer(amount,0,10000));
  }
  const alreadyDown=target.hp===0;
  let damage=0;
  for(const [type,total] of totals){
    damage+=applyPacket(target,half?Math.floor(total/2):total,type).damage;
  }
  if(alreadyDown&&damage>0&&!target.dead){
    target.failures=(target.stable?0:target.failures||0)+1;
    target.stable=false;
    if(target.failures>=3)target.dead=true;
  }
}
export function applyEncounterEvent(previous,event){
  if(!event.id)throw Error('Event needs an ID');
  if(previous.processed?.includes(event.id))return previous;
  const state=structuredClone(previous);
  const find=id=>{const actor=state.roster.find(a=>a.id===id);if(!actor)throw Error('Unknown target');return actor;};
  const actor=find(event.actor);
  if(state.phase==='exploration'){
    if(event.kind!=='hostileAction')throw Error('Encounter is closed');
    const target=find(event.target);
    if(!actor.side||target.side===actor.side||actor.hp<=0||target.hp<=0||target.surrendered)throw Error('Invalid opening hostility');
    if(state.order.length!==state.roster.length||new Set(state.order).size!==state.order.length||state.order.some(id=>!state.roster.some(a=>a.id===id)))throw Error('Invalid initiative order');
    state.phase='combat';state.turnIndex=-1;state.active=null;
    (state.processed??=[]).push(event.id);
    return state;
  }
  actor.conditions??={};
  for(const member of state.roster){
    for(const [name,expires] of Object.entries(member.conditions||{}))if(expires<=state.turnIndex)delete member.conditions[name];
  }
  const available=actor.hp>0&&!actor.dead&&!actor.conditions.incapacitated&&!actor.conditions.stunned&&!actor.conditions.paralyzed;
  if(event.kind==='startTurn'){
    let index=(state.turnIndex??-1)+1;
    for(let skipped=0;skipped<state.order.length;skipped++){
      const next=find(state.order[index%state.order.length]);
      if(!next.dead&&!next.surrendered&&(next.side!=='enemy'||next.hp>0))break;
      index++;
    }
    if(state.order[index%state.order.length]!==actor.id)throw Error('Wrong turn');
    state.turnIndex=index;state.active=actor.id;
    actor.attacksLeft=actor.attacksPerAction??1;actor.reaction=true;
    for(const member of state.roster){for(const [name,expires] of Object.entries(member.conditions||{}))if(expires<=index)delete member.conditions[name];}
    state.trigger=null;
  }else if(event.kind==='surrender'){
    if(actor.side!=='enemy'||actor.hp<=0||actor.surrendered)throw Error('Invalid surrender');
    actor.surrendered=true;
  }else if(event.kind==='opportunity'){
    if(actor.id!==state.active||actor.hp<=0||actor.id===event.reactor)throw Error('Invalid movement trigger');
    find(event.reactor);state.trigger={id:event.id,target:event.reactor,mover:actor.id};
  }else if(event.kind==='deathSave'){
    if(state.active!==actor.id||actor.hp!==0||actor.dead||actor.stable||actor.lastSaveTurn===state.turnIndex)throw Error('No death save due');
    const die=integer(event.die,1,20);actor.lastSaveTurn=state.turnIndex;
    if(die===20){actor.hp=1;actor.successes=actor.failures=0;}
    else if(die>=10){actor.successes=(actor.successes||0)+1;if(actor.successes>=3){actor.stable=true;actor.successes=actor.failures=0;}}
    else{actor.failures=(actor.failures||0)+(die===1?2:1);if(actor.failures>=3)actor.dead=true;}
  }else{
    if(!available)throw Error('Actor cannot act');
    if(event.kind==='reaction'){
      if(!actor.reaction||!state.trigger||state.trigger.target!==actor.id||state.trigger.id!==event.trigger||state.trigger.mover!==event.target)throw Error('No matching reaction opportunity');
      actor.reaction=false;state.trigger=null;
    }else if(state.active!==actor.id||!actor.attacksLeft)throw Error('No action available');
    if(event.kind==='heal'){
      const target=find(event.target);
      if(actor.attacksLeft!==(actor.attacksPerAction??1)||target.dead||!Number.isInteger(target.hpMax))throw Error('Healing unavailable');
      const charges=integer(actor.resources?.[event.resource],1,1000);
      const amount=integer(event.amount,1,1000);
      actor.resources[event.resource]=charges-1;
      target.hp=Math.min(target.hpMax,target.hp+amount);
      target.stable=false;target.failures=0;target.successes=0;actor.attacksLeft=0;
    }else if(event.kind==='spell'){
      if(actor.attacksLeft!==(actor.attacksPerAction??1))throw Error('Action already spent');
      if(!event.targets?.length||new Set(event.targets.map(t=>t.id)).size!==event.targets.length)throw Error('Select distinct targets');
      integer(event.dc,1,40);
      for(const t of event.targets){
        const target=find(t.id),success=integer(t.save,-30,100)>=event.dc;
        if(!success||event.halfOnSave)packets(target,event.damage||[],success);
        if(!success&&event.condition){
          const duration=integer(event.rounds,1,100);
          target.conditions??={};target.conditions[event.condition]=state.turnIndex+duration*state.order.length;
        }
      }
      actor.attacksLeft=0;
    }else if(event.kind==='attack'||event.kind==='reaction'){
      const target=find(event.target);
      if(event.kind==='attack')actor.attacksLeft--;
      const die=integer(event.die,1,20),bonus=integer(event.bonus,-30,100);
      if(die===20||(die!==1&&die+bonus>=target.ac+(target.coverBonus||0)))packets(target,event.damage);
    }else throw Error('Unknown action');
  }
  if(state.phase==='combat'&&state.roster.filter(a=>a.side==='enemy').every(a=>a.hp===0||a.dead||a.surrendered)){
    state.phase='exploration';state.active=null;state.trigger=null;
    state.outcome={eventId:event.id,surrendered:state.roster.filter(a=>a.surrendered).map(a=>a.id),defeated:state.roster.filter(a=>a.side==='enemy'&&a.hp===0).map(a=>a.id)};
  }
  (state.processed??=[]).push(event.id);
  return state;
}
