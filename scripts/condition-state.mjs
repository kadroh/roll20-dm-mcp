const conditions=new Set(['blinded','charmed','deafened','exhaustion','frightened','grappled','incapacitated','invisible','paralyzed','petrified','poisoned','prone','restrained','stunned','unconscious']);
const abilities=new Set(['strength','dexterity','constitution','intelligence','wisdom','charisma']);

function validSave(save){
  return save===undefined||save===null||(
    abilities.has(save.ability)&&Number.isSafeInteger(save.dc)&&save.dc>=1&&save.dc<=40&&
    Number.isSafeInteger(save.modifier)&&save.modifier>=-20&&save.modifier<=30&&
    ['start','end'].includes(save.timing)
  );
}

export function applyCondition(actor,{name,source,durationTurns=1,expiresAt='end',repeatSave=null,key}){
  const condition=String(name??'').toLowerCase().trim();
  if(!actor||!conditions.has(condition))return {error:'Choose a supported condition.'};
  if(typeof source!=='string'||!source.trim()||source.trim().length>120)return {error:'A condition source is required.'};
  if(!Number.isSafeInteger(durationTurns)||durationTurns<1||durationTurns>100||!['start','end'].includes(expiresAt))return {error:'Condition duration must be 1–100 turns and expire at turn start or end.'};
  if(!validSave(repeatSave))return {error:'Repeat save needs a valid ability, DC, modifier, and turn timing.'};
  if(!Array.isArray(actor.conditions))actor.conditions=[];
  if(!Array.isArray(actor.conditionEvents))actor.conditionEvents=[];
  if(key!==undefined&&(typeof key!=='string'||!key.trim()||key.length>200))return {error:'Condition event key is invalid.'};
  if(key&&actor.conditionEvents.includes(key))return {condition:actor.conditions.find(c=>c.key===key)??null,duplicate:true};
  if(key){actor.conditionEvents.push(key);if(actor.conditionEvents.length>100)actor.conditionEvents.splice(0,actor.conditionEvents.length-100);}
  const effect={name:condition,source:source.trim(),turnsRemaining:durationTurns,expiresAt,
    repeatSave:repeatSave?{...repeatSave,ability:repeatSave.ability.toLowerCase()}:null,key};
  const existing=actor.conditions.findIndex(c=>c.name===condition&&c.source===effect.source);
  if(existing>=0)actor.conditions[existing]=effect;else actor.conditions.push(effect);
  return {condition:effect,duplicate:false};
}

export function removeCondition(actor,name,source){
  if(!actor||!Array.isArray(actor.conditions))return 0;
  const before=actor.conditions.length;
  actor.conditions=actor.conditions.filter(c=>!(c.name===String(name).toLowerCase()&&(!source||c.source===source)));
  return before-actor.conditions.length;
}

// Called exactly once at each actor's start/end boundary. State is serializable
// with the encounter, so a restart cannot reroll or tick the same saved turn.
export function resolveConditionBoundary(actor,boundary,die){
  if(!actor||!['start','end'].includes(boundary)||typeof die!=='function')return [];
  const messages=[];if(!Array.isArray(actor.conditions))actor.conditions=[];
  for(const effect of actor.conditions){
    if(effect.repeatSave?.timing===boundary){
      const roll=die(20);
      if(!Number.isSafeInteger(roll)||roll<1||roll>20){messages.push(actor.name+' has an unresolved '+effect.name+' save; the condition remains active.');continue;}
      const total=roll+effect.repeatSave.modifier;
      if(total>=effect.repeatSave.dc){
        effect.remove=true;
        messages.push(actor.name+' succeeds on the '+effect.repeatSave.ability+' save and is no longer '+effect.name+'.');
      }else messages.push(actor.name+' fails the '+effect.repeatSave.ability+' save against '+effect.name+' ('+total+' vs DC '+effect.repeatSave.dc+').');
    }
    if(!effect.remove&&effect.expiresAt===boundary){
      effect.turnsRemaining--;
      if(effect.turnsRemaining<=0){effect.remove=true;messages.push(actor.name+' is no longer '+effect.name+'.');}
    }
  }
  actor.conditions=actor.conditions.filter(effect=>!effect.remove);
  return messages;
}

export function activeConditions(actor){
  return (actor?.conditions??[]).map(({name,source,turnsRemaining,expiresAt,repeatSave})=>({name,source,turnsRemaining,expiresAt,repeatSave}));
}
