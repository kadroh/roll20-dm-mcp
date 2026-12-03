import {meleePositionIssue} from './combat-board-policy.mjs';

export function cleaveOffer(html,roll,first,reach){
  if(!/data-sheet-action="mastery"[^]*?<span class="roll-action__label">\s*Cleave\s*<\/span>/i.test(html))return null;
  const text=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const ability=text.match(/\b(?:Strength|Dexterity)\s+([+-]\s*\d+)\b/i);
  if(!ability)return null;
  return {first,row:roll.rowId,name:roll.name,reach,ability:Number(ability[1].replace(/\s/g,''))};
}

export function cleaveTargets(f,hero,board){
  const offer=f.cleave,origin=board?.positions?.[hero.id],first=board?.positions?.[offer?.first];
  if(!offer||!origin||!first||!board.rows)return [];
  return f.enemies.filter(e=>{
    const p=board.positions[e.id];
    return p&&e.id!==offer.first&&e.hp>0&&!e.surrendered&&Math.max(Math.abs(first.x-p.x),Math.abs(first.y-p.y))<=1&&
      !meleePositionIssue({rows:board.rows,start:origin,position:origin,target:p,occupied:[],reach:offer.reach});
  });
}
