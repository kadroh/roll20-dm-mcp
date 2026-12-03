import {clearShot} from './enemy-turn.mjs';
import {sheetSkillRoll} from './dm-loop-policy.mjs';

function sight(observer,subject,board){
  const a=board?.positions?.[observer.id], b=board?.positions?.[subject.id];
  if(!board?.rows||!a||!b)return undefined;
  return !observer.blinded && clearShot(board.rows,a,b);
}
export function coverObservers(hero,enemies,board){
  return enemies.filter(e=>e.hp>0&&!e.surrendered&&sight(e,hero,board)===false);
}
export function refreshSight(f,board){
  for(const hero of f.heroes){
    if(!hero.hiddenFrom)continue;
    for(const foe of f.enemies){
      if(sight(foe,hero,board))delete hero.hiddenFrom[foe.id];
    }
  }
}
export function combatSkill(card,hero,skill){
  if(card.type!=='advancedroll'||!hero.char||card.characterId!==hero.char||
      (card.rolledByCharacterId&&card.rolledByCharacterId!==hero.char))return null;
  const text=String(card.content).replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim();
  const roll=sheetSkillRoll(text);
  return roll?.skill===skill?roll:null;
}
export function searchForHero(foe,heroes,die){
  const hero=heroes.find(h=>h.hp>0 && h.hiddenFrom?.[foe.id]!==undefined);
  if(!hero)return null;
  const total=die(20)+(foe.perception??0);
  if(total<hero.hiddenFrom[foe.id])return foe.name+' searches but loses the trail.';
  delete hero.hiddenFrom[foe.id];
  return foe.name+' spends its action searching and locates '+hero.name+'.';
}
