import {createHash} from 'node:crypto';
const owners=v=>String(v??'').split(',').map(s=>s.trim()).filter(Boolean);
export function assessPlayerReadiness({group,campaign,page,tokens,characters,sheets={},receipts={}}){
 const issues=[],players=[];
 if(!group?.confirmed||!group.members?.length)issues.push('GM must confirm the active party with party all.');
 if((group?.members?.length??0)>6)issues.push('Automatic map setup currently supports at most six players.');
 let overrides=campaign.playerspecificpages;
 try{if(typeof overrides==='string')overrides=JSON.parse(overrides);}catch{issues.push('Player page assignments could not be read.');overrides={};}
 for(const member of group?.members??[]){
  const problems=[],name=member.name||member.id;
  const matches=Object.entries(tokens).filter(([,t])=>t.layer==='objects'&&t.represents&&owners(characters[t.represents]?.controlledby).includes(member.id));
  if(overrides?.[member.id]&&overrides[member.id]!==campaign.playerpageid)problems.push('assigned to a different map');
  if(matches.length!==1){problems.push(matches.length?'multiple controlled character tokens; select one active character':'no controlled character token on this map');players.push({playerId:member.id,name,problems,ready:false});continue;}
  const [tokenId,t]=matches[0],c=characters[t.represents],sheet=sheets[t.represents];
  if(owners(c.controlledby).length!==1||owners(t.controlledby).some(id=>id!==member.id))problems.push('ambiguous or shared token/character control');
  if(c.archived)problems.push('character is archived');
  if(t.width!==70||t.height!==70)problems.push('token size is not supported by the current map mover');
  if(t.has_bright_light_vision!==true)problems.push('token Vision is not enabled');
  const night=t.has_night_vision===true&&Number(t.night_vision_distance)>0;
  const daylight=page.daylight_mode_enabled===true&&Number(page.daylightModeOpacity??1)>0;
  const lights=Object.values(tokens).filter(x=>['objects','map','gmlayer'].includes(x.layer)&&((x.emits_bright_light&&Number(x.bright_light_distance)>0)||(x.emits_low_light&&Number(x.low_light_distance)>0)));
  if(page.dynamic_lighting_enabled&&!night&&!daylight&&!lights.length)problems.push('no daylight, night vision, or light source; GM must provide appropriate lighting');
  if(!sheet||sheet.sheet?.sheetName!=='dnd2024byroll20')problems.push('character sheet could not be read or is unsupported');
  else{const v=sheet.values||{};if(!['hp_current','hp_max','ac','initiative_bonus'].every(k=>Number.isSafeInteger(v[k]))||v.hp_max<=0||v.hp_current<0||v.hp_current>v.hp_max||v.ac<=0)problems.push('HP, AC or initiative data is incomplete');}
  // A receipt is specific to this character/token/page and vision/lighting setup.
  const vision=Object.fromEntries(Object.entries(t).filter(([k])=>/vision|light/.test(k)).sort(([a],[b])=>a.localeCompare(b)));
  const lighting=Object.fromEntries(Object.entries(page).filter(([k])=>/light|fog|daylight/.test(k)).sort(([a],[b])=>a.localeCompare(b)));
  const fingerprint=createHash('sha256').update(JSON.stringify({player:member.id,page:campaign.playerpageid,tokenId,char:t.represents,owners:c.controlledby,tokenOwners:t.controlledby,vision,lighting,lights:lights.map(l=>({layer:l.layer,bright:l.emits_bright_light,brightFeet:l.bright_light_distance,low:l.emits_low_light,lowFeet:l.low_light_distance})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))})).digest('hex');
  const confirmed=receipts[member.id]?.fingerprint===fingerprint;
  players.push({playerId:member.id,name,characterId:t.represents,characterName:c.name,combatStats:{strengthMod:sheet?.values?.strength_mod,proficiency:sheet?.values?.pb,...(String(t.statusmarkers??'').split(',').includes('Concentrating::4444313')?{concentration:'active spell'}:{}),constitutionSave:sheet?.values?.constitution_save_bonus,attacksPerAction:sheet?.values?.attacks_per_action,hpMax:sheet?.values?.hp_max,hp:sheet?.values?.hp_current,init:sheet?.values?.initiative_bonus,ac:sheet?.values?.ac},tokenId,fingerprint,problems,structuralReady:problems.length===0,viewConfirmed:confirmed,ready:!problems.length&&confirmed,missingDefaultVision:t.has_bright_light_vision===undefined&&!/blind/i.test(String(t.statusmarkers??''))});
 }
 return {ready:!issues.length&&players.length>0&&players.every(p=>p.ready),issues,players};
}
export function readinessSummary(report){
 const lines=[...report.issues];
 for(const p of report.players){if(p.problems.length)lines.push(`${p.name}: ${p.problems.join('; ')}.`);else if(!p.viewConfirmed)lines.push(`${p.name}: check you can see the map, control your token and open/edit your sheet, then type player ready in Roll20 chat.`);}
 return lines.length?lines.join('\n'):'All active players passed setup checks and confirmed their view.';
}
