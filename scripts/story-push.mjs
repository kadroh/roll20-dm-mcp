import {damageTypes} from './combat-defenses.mjs';
import {playerStep} from './story-reactions.mjs';

export function hasMasteryCard(html,name){
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].some(([,attrs,body])=>
    /\bdata-sheet-action="mastery"/i.test(attrs) && [...body.matchAll(/<span\b[^>]*>\s*([a-z]+)\s*<\/span>/gi)].some(m=>m[1].toLowerCase()===name));
}

export const hasPushMasteryCard=html=>hasMasteryCard(html,'push');

export function pushPath(board,attacker,target,feet){
  const origin=board?.positions?.[attacker.id], start=board?.positions?.[target.id];
  if(!origin||!start||![5,10].includes(feet))return [];
  const dx=start.x-origin.x,dy=start.y-origin.y;
  if(!dx&&!dy)return [];
  // Continue the attack line on the five-foot grid.
  const length=Math.max(Math.abs(dx),Math.abs(dy));
  const path=[start], positions={...board.positions};
  for(let step=1;step<=feet/5;step++){
    const prev=path.at(-1);
    const x=start.x+Math.sign(dx)*Math.round(Math.abs(dx)*step/length);
    const y=start.y+Math.sign(dy)*Math.round(Math.abs(dy)*step/length);
    const direction=(y<prev.y?'n':y>prev.y?'s':'')+(x<prev.x?'w':x>prev.x?'e':'');
    const leg=playerStep(target,direction,{rows:board.rows,positions});
    if(!leg)break;
    positions[target.id]=leg[1];path.push(leg[1]);
  }
  return path;
}

export function grazeDamage(html){
  if(!hasMasteryCard(html,'graze'))return null;
  const text=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const modifier=text.match(/\b(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+([+-]\s*\d+)\b/i);
  const type=text.match(/\bDamage Type:\s*([a-z]+)\b/i)?.[1].toLowerCase();
  const amount=Number(modifier?.[1].replace(/\s/g,''));
  return amount>0&&damageTypes.has(type)?{amount,type}:null;
}

export const grazePrompt='If you have Graze mastery with this weapon, type graze to deal your ability modifier in damage, or type pass.';
