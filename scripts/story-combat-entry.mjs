import {fightStatus} from './story-turns.mjs';
const normalize = text => text.toLowerCase().replace(/^the\s+/,'').replace(/[.!?]+$/,'').trim();
export function declaredTarget(content){
  const match=/^(?:i\s+(?:(?:want to|will|try to)\s+)?)?(?:attack|strike|shoot(?:\s+at)?|charge)\s+(.+?)(?:\s+with\s+my\s+.+)?[.!]?$/i.exec(content.trim());
  return match && normalize(match[1]);
}
export function entryStatus(entry){
  if(entry.fight)return fightStatus(entry.fight);
  if(entry.phase==='select')return 'Which target? '+entry.choices.map((a,i)=>String(i+1)+'. '+a.name+' ('+a.x+', '+a.y+')').join(', ')+'. The declaring player can type target followed by its number.';
  return 'Initiative for '+entry.actorName+' attacking '+entry.target.name+'. GM: resolve initiative in the Roll20 tracker. Story is paused for combat.';
}
export function combatEntry(session,message,scene,players){
  const prior=session.combatEntry;
  if(prior?.phase==='initiative')return entryStatus(prior);
  const player=players.find(p=>p.playerId===message.playerid);
  if(!player)return 'Only an active party member can declare an attack.';
  if(!scene.available)return 'The current map could not be verified. Check the map and declare the attack again.';
  let entry=prior;
  if(entry){
    if(entry.pageId!==scene.pageId){delete session.combatEntry;return 'The map changed. Declare the attack again.';}
    if(entry.playerId!==message.playerid)return 'Waiting for '+entry.actorName+' to select a target.';
    const n=/^target\s+(\d+)$/i.exec(message.content.trim());
    if(!n)return entryStatus(entry);
    const choice=entry.choices[Number(n[1])-1];
    if(!choice)return entryStatus(entry);
    const current=scene.actors.find(a=>a.actor===choice.actor&&a.side!=='player');
    if(!current){delete session.combatEntry;return 'That target left the map. Declare the attack again.';}
    entry.target=current;
  }else{
    const query=declaredTarget(message.content);
    if(!query)return null;
    const matches=scene.actors.filter(a=>a.side!=='player'&&normalize(a.name).includes(query));
    const exact=matches.filter(a=>normalize(a.name)===query);
    const choices=exact.length?exact:matches;
    if(!choices.length)return 'No matching target on the current map. Use the token name.';
    entry={phase:'select',eventId:message.key,pageId:scene.pageId,playerId:player.playerId,characterId:player.characterId,actorName:player.characterName,choices};
    session.combatEntry=entry;
    if(choices.length!==1)return entryStatus(entry);
    entry.target=choices[0];
  }
  entry.phase='initiative';
  return entryStatus(entry);
}
