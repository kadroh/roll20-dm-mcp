import {damageTypes} from './combat-defenses.mjs';
// Sheet adapters normalize evaluated Roll20 results; no weapon-name allowlist.
export class UnsupportedRoll extends Error {}
export function evaluatedDamage(result) {
 if(!result||result.resultType!=='sum'||!Array.isArray(result.rolls))throw new UnsupportedRoll('Only explicit summed damage is supported');
 const groups=[];let modifier=0;
 for(const part of result.rolls){
  if(part.type==='L')continue;
  if(part.type==='M'){
   if(!/^[+-]?\d+$/.test(String(part.expr).trim()))throw new UnsupportedRoll('Complex damage arithmetic needs review');
   modifier+=Number(part.expr);continue;
  }
  if(part.type!=='R'||![4,6,8,10,12,20,100].includes(part.sides)||!Array.isArray(part.results)||!part.results.length||part.results.length>30)throw new UnsupportedRoll('Unknown dice group');
  if(part.results.some(r=>r.d||!Number.isSafeInteger(r.v)||r.v<1||r.v>part.sides))throw new UnsupportedRoll('Dropped or invalid damage dice');
  groups.push({sides:part.sides,dice:part.results.map(r=>r.v)});
 }
 const total=groups.flatMap(g=>g.dice).reduce((a,b)=>a+b,0)+modifier;
 if(!groups.length||Math.abs(modifier)>100||!Number.isSafeInteger(total)||total<0||total!==result.total)throw new UnsupportedRoll('Damage total does not match dice');
 return {groups,modifier,total};
}
export function parseSheetWeaponRoll(m, expected) {
 try{return inspectSheetWeaponRoll(m,expected).roll;}catch{return null;}
}
export function inspectSheetWeaponRoll(m,{characterId,kind,rowId,critical=false}) {
 const reject=reason=>({roll:null,reason});
 if(m?.type!=='advancedroll'||m.playerid==='API'||m.secret||m.whisper||m.whisperto||m.target||m.target_name||m.secrecy==='private')return reject('A public sheet roll is required');
 if(m.characterId!==characterId||m.rolledByCharacterId!==characterId)return reject('This roll belongs to a different character');
 if(m.action?.action!=='repeating_attack')return reject('This sheet action is not a weapon attack');
 const args=m.action.args;
 if(!Array.isArray(args)||args[1]!=='attack'||(args.includes('dmg')?'damage':'attack')!==kind)return reject('Waiting for a different kind of roll');
 if(args.slice(2).some(a=>!['dmg','crit','critical'].includes(String(a).toLowerCase())))return reject('This weapon effect needs a separate rules adapter');
 if(rowId&&args[0]!==rowId)return reject('Damage must come from the weapon that hit');
 const html=m.content||'',entries=Object.values(m.rolls||{});
 const totals=[...html.matchAll(/data-result="([+-]?\d+)"/g)].map(r=>Number(r[1]));
 const name=html.match(/class="header__title[^\"]*"[^>]*>([^<]+)/)?.[1]?.trim().replace(/ Damage$/,'');
 if(!name||!entries.length)return reject('Missing weapon name or evaluated dice');
 if(kind==='damage'){
  // Critical marking must be explicit, never inferred from a high damage die.
  const markedCritical=args.some(a=>/^(crit|critical)$/i.test(a))||/result--[Cc]ritical|header__title--critical/.test(html);
  if(markedCritical!==critical)return reject(critical?'Use the critical damage result from the attack card':'A critical damage card does not match this normal hit');
  if(totals.length!==1)return reject('Multiple displayed damage totals need an adapter');
  let components;
  try{components=entries.map(e=>evaluatedDamage(e.results));}catch(e){return reject(e.message);}
  const total=components.reduce((sum,c)=>sum+c.total,0);
  if(total!==totals[0])return reject('Damage components do not match the displayed total');
  const groups=components.flatMap(c=>c.groups),bonus=components.reduce((s,c)=>s+c.modifier,0);
  const typed=new Map();
  const labels=[...html.matchAll(/>\s*([a-z]+)\s*<div class="damage-breakdown__total">\s*(\d+)\s*<\/div>/gi)];
  for(const [,label,value] of labels){
    const type=label.toLowerCase();
    if(damageTypes.has(type))typed.set(type,(typed.get(type)??0)+Number(value));
  }
  const packets=labels.length && labels.every(([,label])=>damageTypes.has(label.toLowerCase())) &&
    [...typed.values()].reduce((a,b)=>a+b,0)===total ? [...typed].map(([type,amount])=>({type,amount})) : null;
  return {roll:{dice:groups.flatMap(g=>g.dice),sides:groups.length===1?groups[0].sides:undefined,count:groups.flatMap(g=>g.dice).length,total,bonus,groups,components,packets,critical,rowId:args[0],name,kind:'damage'},reason:null};
 }
 const advantage=/result--Advantage/.test(html),disadvantage=/result--Disadvantage/.test(html);
 if(advantage&&disadvantage)return reject('Ambiguous advantage mode');
 const mode=advantage?'advantage':disadvantage?'disadvantage':'normal';
 if(mode==='normal'&&!html.includes('result--Normal'))return reject('Unknown attack mode');
 // Explicit single evaluated Base group. Other layouts get their own adapter after capture.
 if(entries.length!==1)return reject('Multiple attack result blocks need an adapter');
 const result=entries[0].results,groups=result?.rolls?.filter(r=>r.type==='R');
 if(groups?.length!==1||result.rolls.some(r=>!['R','L'].includes(r.type)))return reject('Unknown attack arithmetic');
 const g=groups[0],results=g.results;
 if(g.sides!==20||results?.length!==(mode==='normal'?1:2)||results.some(r=>!Number.isInteger(r.v)||r.v<1||r.v>20))return reject('Attack dice do not match roll mode');
 const selected=mode==='advantage'?Math.max(...results.map(r=>r.v)):mode==='disadvantage'?Math.min(...results.map(r=>r.v)):results[0].v;
 const kept=results.filter(r=>!r.d);
 if(kept.length!==1||kept[0].v!==selected||result.total!==selected)return reject('Attack die selection is not explicit');
 const bonuses=[...html.matchAll(/class="bonus__value"[^>]*>\s*([+-]?\d+)\s*</g)].map(r=>Number(r[1]));
 const bonus=bonuses.reduce((a,b)=>a+b,0),total=selected+bonus;
 if(totals.length!==1||totals[0]!==total||bonus< -10||bonus>30)return reject('Attack total does not match its bonus');
 return {roll:{dice:[selected],total,bonus,rowId:args[0],name,kind:'attack',mode},reason:null};
}
