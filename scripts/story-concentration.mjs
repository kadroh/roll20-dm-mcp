import {parseCombatRoll} from './combat-controller.mjs';
export function endConcentration(hero){
  const spell=hero.concentration;
  if(hero.heldCure){delete hero.heldCure;delete hero.readyCondition;}
  if(hero.heldFireball){
    delete hero.heldFireball;delete hero.readiedTarget;
  }
  delete hero.concentration;
  delete hero.concentrationDCs;
  hero.concentrationBreaks=(hero.concentrationBreaks??0)+1;
  return hero.name+' loses concentration on '+spell+'.';
}

export function concentrationDamage(hero,amount){
  if(!hero.concentration||amount<=0)return '';
  if(!hero.hp)return endConcentration(hero);
  (hero.concentrationDCs??=[]).push(Math.min(30,Math.max(10,Math.floor(amount/2))));
  return '';
}

export function concentrationPrompt(hero){
  const bonus=hero.constitutionSave;
  const manual=Number.isSafeInteger(bonus)?' For a normal save you can instead type /roll 1d20'+(bonus>=0?'+':'')+bonus+' [Concentration].':'';
  return hero.name+', click Constitution Save on your sheet for '+hero.concentration+' (DC '+hero.concentrationDCs[0]+').'+manual+' To let the spell end, type drop concentration.';

}

function sheetTotal(hero,m){
  if(m.type!=='advancedroll'||!hero.char||m.characterId!==hero.char||
     (m.rolledByCharacterId&&m.rolledByCharacterId!==hero.char))return null;
  const text=String(m.content).replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
  const match=text.match(/\bConstitution Sav(?:e|ing Throw)\s+([+-]?\d+)\s*(?:Details\b|$)/i);
  if(!match)return null;
  const total=Number(match[1]);
  if(!Number.isSafeInteger(total)||[...text.matchAll(/\bTotal\s+([+-]?\d+)/gi)].some(v=>Number(v[1])!==total))return null;
  return total;
}

export function resolveConcentration(hero,m){
  if(m.type==='general' && /^drop concentration[.!]?$/i.test(m.content.trim()))return endConcentration(hero);
  let total;
  if(m.type==='rollresult' && Number.isSafeInteger(hero.constitutionSave)){
    let raw;
    try{raw=JSON.parse(m.content);}catch{return null;}
    const labeled=/\[concentration\]/i.test(m.origRoll??raw?.origRoll??'')||
      raw?.rolls?.some?.(r=>r.type==='L' && /^concentration$/i.test(String(r.text??'').trim()));
    if(!labeled)return null;
    total=parseCombatRoll(m,{kind:'save',sides:20,count:1,bonus:hero.constitutionSave})?.total;
  }else total=sheetTotal(hero,m);
  if(!Number.isSafeInteger(total))return null;
  const dc=hero.concentrationDCs.shift();
  return total+' vs DC '+dc+'. '+(total>=dc?hero.name+' maintains '+hero.concentration+'.':endConcentration(hero));
}
