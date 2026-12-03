import {toppleDC,resolveTopple} from './story-topple.mjs';
import {grazeDamage,grazePrompt,hasMasteryCard,pushPath} from './story-push.mjs';
import {stepCost,attackAC} from './story-terrain.mjs';
import {combatSkill,coverObservers,refreshSight,searchForHero} from './story-stealth.mjs';
import {helpingActors,helpHint} from './story-help.mjs';
import {dodgesAttacker,remainingMovement} from './story-maneuvers.mjs';
import {concentrationDamage,concentrationPrompt,resolveConcentration,endConcentration} from './story-concentration.mjs';
import {cleaveOffer,cleaveTargets} from './story-cleave.mjs';
import {hostile,beginParley,offerText,vote} from './story-parley.mjs';
import {opponentProfiles,enemyDamage} from './opponent-profiles.mjs';
import {playerStep,leavingReach,reactionPrompt,respondToReaction} from './story-reactions.mjs';
import {sheetSkillRoll} from './dm-loop-policy.mjs';
import {resolveHeroInjury} from './hero-injury.mjs';
import {applyPacket,damageTypes} from './combat-defenses.mjs';
import {planEnemyTurn} from './enemy-turn.mjs';
import {weaponDistance} from './weapon-distance.mjs';
import {meleePositionIssue} from './combat-board-policy.mjs';
import {castFireball,inBlast} from './story-fireball.mjs';
import {randomInt} from 'node:crypto';
import {parseCombatRoll} from './combat-controller.mjs';
import {parseSheetWeaponRoll} from './combat-sheet-rolls.mjs';
import {resolveConditionBoundary} from './condition-state.mjs';

function weaponDamage(target,amount,type,heroHit=false,critical=false){
  const result=applyPacket(target,amount,type);
  const absorption=result.absorbed?' Temporary HP absorbed '+result.absorbed+'.':'';
  const injury=heroHit?resolveHeroInjury(target,result,critical):'';
  const loss=heroHit?concentrationDamage(target,result.damage):'';
  return target.name+' takes '+result.damage+(type?' '+type:'')+' damage.'+absorption+(injury?' '+injury:'')+(loss?' '+loss:'');
}

function enemyAttack(actor){
  const attack=actor.attack;
  if(Number.isInteger(attack?.range)&&attack.range>0&&Number.isInteger(attack.longRange)&&attack.longRange>=attack.range)
    return {range:attack.range,longRange:attack.longRange};
  if(!attack && /\barcher\b/i.test(actor.name))return {range:80,longRange:320};
  return {reach:Number.isInteger(attack?.reach)&&attack.reach>=5?attack.reach:5};
}

export function startStoryFight(entry, players, die=sides=>randomInt(1,sides+1), actors=[]){
  if(entry.fight)return;
  const heroes=players.map(p=>({id:p.playerId,char:p.characterId,token:p.tokenId,name:p.characterName,...p.combatStats}));
  if(!heroes.length||heroes.some(h=>!Number.isInteger(h.hp)||h.hp<=0||!Number.isInteger(h.init)||!Number.isInteger(h.ac)))throw Error('Combat needs readable HP, AC and initiative for each player.');
  const opponents=[entry.target,...actors.filter(a=>a.side==='enemy'&&a.actor!==entry.target.actor)];
  const enemies=opponents.map((a,i)=>({id:i?'enemy-'+i:'enemy',actor:a.actor,name:a.name,hp:11,constitutionSave:Number.isSafeInteger(a.constitutionSave)?a.constitutionSave:0,ac:12,speed:Number.isInteger(a.speed)&&a.speed>=0?a.speed:30,defenses:a.defenses,tempHp:Number.isSafeInteger(a.tempHp)&&a.tempHp>0?a.tempHp:0,attack:{...enemyAttack(a),damageType:damageTypes.has(a.attack?.damageType)?a.attack.damageType:undefined},
    ...(Object.hasOwn(opponentProfiles,a.opponentProfile)?structuredClone(opponentProfiles[a.opponentProfile]):{})}));
  for(const foe of enemies)foe.hpMax=foe.hp;
  entry.fight={heroes,enemies,initiative:Object.fromEntries(enemies.map(e=>[e.id,die(20)+(e.init??1)])),seen:[],turn:0,phase:'initiative'};

}
function canGiveAid(hero,ally,board){
  const position=board?.positions?.[hero.id], target=board?.positions?.[ally.id];
  return board?.rows && position && target && !meleePositionIssue({
    rows:board.rows,start:position,position,target,occupied:[],reach:5
  });
}

function cureWounds(caster,target,board,modifier,die,level=1){
  if(target.dead||!Number.isSafeInteger(target.hpMax)||target.hp>=target.hpMax)return null;
  if(target.id!==caster.id&&!canGiveAid(caster,target,board))return null;
  let amount=modifier;
  for(let i=0;i<2*level;i++)amount+=die(8);
  const healed=Math.min(target.hpMax-target.hp,Math.max(0,amount));
  target.hp+=healed;
  if(target.hp>0){target.successes=0;target.failures=0;target.stable=false;}
  return target.name+' regains '+healed+' HP from Cure Wounds.';
}

function healingWord(caster,target,board,modifier,die,level=1){
  if(target.dead||!Number.isSafeInteger(target.hpMax)||target.hp>=target.hpMax)return null;
  const from=board?.positions?.[caster.id],to=board?.positions?.[target.id];
  if(!from||!to||5*Math.max(Math.abs(from.x-to.x),Math.abs(from.y-to.y))>60)return null;
  let amount=modifier;
  for(let i=0;i<level;i++)amount+=die(4);
  const healed=Math.min(target.hpMax-target.hp,Math.max(0,amount));target.hp+=healed;
  if(target.hp>0){target.successes=0;target.failures=0;target.stable=false;}
  return target.name+' regains '+healed+' HP from Healing Word.';
}

function finishSwing(f,hero){
  if(f.nickSwing){
    delete f.nickSwing;
    f.phase='attack';
    return;
  }
  const count=hero.attacksPerAction;
  const limit=Number.isInteger(count)&&count>=1&&count<=4?count:1;
  f.attacksLeft=(f.attacksLeft??limit)-1;
  f.actionSpent=true;
  f.phase='attack';
}

export function fightStatus(f){
  const saving=f.heroes.find(h=>h.concentrationDCs?.length);
  if(saving)return concentrationPrompt(saving);
  if(f.parley)return offerText(f);
  if(f.reaction)return reactionPrompt(f);
  if(f.preview)return 'Fireball preview open. Type cast fireball, hold fireball on ALLY, hold fireball on entry, hold fireball, fireball X Y, or cancel cast.';
  if(f.phase==='initiative')return 'Roll initiative on your sheet. Waiting for '+f.heroes.filter(h=>f.initiative[h.id]===undefined).map(h=>h.name+' (/roll 1d20'+(h.init>=0?'+':'')+h.init+')').join(', ')+'.';
  if(f.phase==='done')return f.outcome;
  const hero=f.heroes.find(h=>h.id===f.order[f.turn]);
  if(!hero.hp)return hero.name+', roll a death save with /roll 1d20.';
  if(f.phase==='stealth')return hero.name+', click Stealth on your sheet, or type cancel hide.';
  if(f.phase==='medicine')return hero.name+', click Medicine on your sheet to stabilize '+f.heroes.find(h=>h.id===f.aidTarget)?.name+', or type cancel aid.';
  if(f.phase==='topple')return hero.name+', if you have Topple mastery with this weapon, type topple to force a DC '+f.topple.dc+' Constitution save, or type pass.';
  if(f.phase==='graze')return hero.name+', you missed. '+grazePrompt;
  if(f.phase==='vex')return hero.name+', if you have Vex mastery with this weapon, type vex. Otherwise type pass.';
  if(f.phase==='slow')return hero.name+', if you have Slow mastery with this weapon, type slow. Otherwise type pass.';
  if(f.phase==='sap')return hero.name+', if you have Sap mastery with this weapon, type sap. Otherwise type pass.';
  if(f.phase==='push')return hero.name+', if you have Push mastery with this weapon, type push 5 or push 10. Type pass to leave the target in place.';
  if(f.phase==='cleave')return hero.name+', roll '+f.cleave.name+' from your sheet for Cleave, or type cancel cleave.';
  if(f.phase==='offhand')return hero.name+', click a different Light weapon on your sheet, or type cancel offhand.';
  if(f.phase==='nick')return hero.name+', click a different Light weapon with Nick mastery on your sheet, or type cancel nick.';
  if(f.phase==='damage')return hero.name+', click Damage on your '+f.weapon+' attack card.';
  if(f.phase==='attack' && f.lightRows?.length && !f.nickUsed)return hero.name+', type offhand to use your bonus action, or if you have Nick mastery type nick for your extra Light weapon attack. '+(f.attacksLeft?'You can also use a remaining regular attack. ':'')+'For two physical weapons sharing one sheet row, add pair to the command. If your sheet grants Two-Weapon Fighting, add style. You can move or end turn.';
  if(f.actionSpent && !f.attacksLeft)return hero.name+', your action is spent. Use step N (or NE/E/SE/S/SW/W/NW) if you have movement left, type heal NAME for a potion, type bonus used after resolving another eligible bonus action, or type end turn.'+(f.bonusSpent?' Bonus action spent.':'');
  const living=(f.enemies??[f.enemy]).filter(hostile);
  const target=living.find(e=>e.id===f.targetId)??living[0];
  const options=living.length>1?' Type target N to choose: '+living.map((e,i)=>(i+1)+' '+e.name).join(', ')+'.':'';
  if(f.attacksLeft>0)return hero.name+', '+f.attacksLeft+' attack(s) left. Attack '+target.name+' from your sheet, move, or end turn.'+options+helpHint(f,hero,target);
  return hero.name+', type ready move when EVENT or ready attack when EVENT for a player-confirmed trigger, type ready attack on approach to strike when the target comes within 5 feet, type ready move on ALLY or ready attack on ALLY to react when that ally starts their turn, type ready move or ready attack to react when '+target.name+' starts its turn, attack '+target.name+' from your sheet, type hide behind cover, help attack to distract that enemy, step N (or NE/E/SE/S/SW/W/NW) to move, grapple to hold the selected enemy, drag N to take it with you, shove prone to knock them down, shove to push them, dash for extra movement, dodge for defense, disengage to avoid opportunity attacks, type heal followed by an ally name to use a potion, or type end turn. To negotiate, type demand surrender for the selected enemy or retreat for the party.'+options+helpHint(f,hero,target)+(f.heroes.some(h=>h.hp===0&&!h.stable&&!h.dead)?' To help a downed ally, type stabilize NAME.':'');
}
function movementReactions(f,hero,path,board,die,say,held,disengaged){
    for(const foe of f.enemies){
      if(foe===held || hero.hiddenFrom?.[foe.id]!==undefined || !hostile(foe) || disengaged || !hero.hp || !leavingReach(foe,...path,board))continue;
      foe.reactionSpent=true;
      const dodge=dodgesAttacker(hero,foe,board)||foe.sapSources?.length;
      delete foe.sapSources;
      const d=dodge?Math.min(die(20),die(20)):die(20);
      const melee=foe.meleeAttack??(foe.attack?.range?null:foe.attack);
      if(d!==1 && (d===20 || d+(melee?.bonus??3)>=attackAC(board,foe,hero))){
        const damage=enemyDamage(melee,d===20,die);
        say.push(foe.name+' makes an opportunity attack. '+weaponDamage(hero,damage,melee?.damageType??(foe.attack?.reach?'slashing':'bludgeoning'),true,d===20));
      }else say.push(foe.name+' misses the opportunity attack.');
    }
}

function readiedMove(f,hero,command,board,key,die){
  if(command.toLowerCase()==='pass')return {done:true,text:hero.name+' holds position.'};
  const words=command.toLowerCase().split(/\s+/);
  if(words.shift()!=='move'||!words.length||!board?.positions?.[hero.id])return null;
  const preview={...board,positions:{...board.positions}};
  const path=[preview.positions[hero.id]];
  let cost=0;
  for(const direction of words){
    if(!/^(n|ne|e|se|s|sw|w|nw)$/.test(direction))return null;
    const step=playerStep(hero,direction,preview);
    if(!step)return {done:false,text:'That route is blocked. Choose another route or type pass.'};
    cost+=stepCost(board.rows,step[1]);
    if(cost>(hero.speed??30))return {done:false,text:'That route exceeds your speed. Shorten it or type pass.'};
    preview.positions[hero.id]=step[1];path.push(step[1]);
  }
  hero.reactionSpent=true;
  const say=[],walked=[path[0]];
  for(const next of path.slice(1)){
    movementReactions(f,hero,[walked.at(-1),next],board,die,say);
    if(!hero.hp)break;
    walked.push(next);board.positions[hero.id]=next;
    refreshSight(f,board);
  }
  if(walked.length>1)hero.move={key,path:walked};
  say.push(hero.name+' moves '+(walked.length-1)*5+' feet with their readied movement.');
  return {done:true,text:say.join(' ')};
}

function readyAlly(f,hero,name){
  const allies=f.heroes.filter(h=>h.id!==hero.id&&h.hp>0);
  const matching=allies.filter(h=>h.name.toLowerCase()===name);
  if(matching.length===1)return matching[0];
  return {error:'Choose one conscious ally by character name: '+allies.map(h=>h.name).join(', ')+'.'};
}

export function storyTurn(f,key,m,die=sides=>randomInt(1,sides+1),board=null){
  if(f.seen.includes(key)||f.phase==='done'||m.secret||m.whisper||m.target||m.whisperto||m.target_name||m.secrecy==='private')return;
  const hero=f.heroes.find(h=>h.id===m.playerid);
  if(!hero)return;
  f.enemies??=[f.enemy];delete f.enemy;
  refreshSight(f,board);
  const living=f.enemies.filter(hostile);
  const enemy=living.find(e=>e.id===f.cleaveSwing)??living.find(e=>e.id===f.targetId)??living[0];
  const command=m.type==='general'?m.content.trim():'';
  const say=[];const advance=()=>{
    const ending=[...f.heroes,...f.enemies].find(a=>a.id===f.order[f.turn]);
    say.push(...resolveConditionBoundary(ending,'end',die));
    for(const target of Object.keys(ending?.vexTurns??{})){
      if(--ending.vexTurns[target]<=0)delete ending.vexTurns[target];
    }
    delete f.nickUsed;delete f.lightRows;delete f.nickSwing;
    delete f.cleave;delete f.cleaveUsed;delete f.cleaveSwing;delete f.attacksLeft;delete f.walked;delete f.dashed;delete f.disengaged;delete f.preview;delete f.manualHeal;delete f.actionSpent;delete f.bonusSpent;f.phase='attack';f.turn=(f.turn+1)%f.order.length;const next=[...f.heroes,...f.enemies].find(a=>a.id===f.order[f.turn]);say.push(...resolveConditionBoundary(next,'start',die));if(next.heldFireball||next.heldCure)say.push(endConcentration(next));delete next.readyCondition;delete next.readiedTarget;delete next.readiedMove;delete next.readiedFoe;delete next.readyApproach;delete next.reactionSpent;delete next.dodging;delete next.helpTarget;for(const e of f.enemies){if(e.sapSources)e.sapSources=e.sapSources.filter(id=>id!==next.id);if(e.slowSources)e.slowSources=e.slowSources.filter(id=>id!==next.id);}};
  const saving=f.heroes.find(h=>h.concentrationDCs?.length);
  if(saving){
    const result=saving===hero && resolveConcentration(hero,m);
    if(!result)return concentrationPrompt(saving);
    say.push(result);
  }else if(f.parley){
    const result=vote(f,hero,command);say.push(result.text);
    if(f.parley){f.seen.push(key);return result.text;}
  }else if(f.reaction){
    let spellResult;
    if(f.reaction.cure && f.reaction.hero===hero.id){
      if(command.toLowerCase()==='pass')spellResult={done:true,text:endConcentration(hero)};
      else if(command.toLowerCase()==='release cure wounds'){
        const target=f.heroes.find(h=>h.id===hero.heldCure?.target);
        const text=target&&cureWounds(hero,target,board,hero.heldCure.modifier,die,hero.heldCure.level);
        if(text){endConcentration(hero);hero.reactionSpent=true;}
        spellResult={done:Boolean(text),text:text||'The target must be injured, alive and within touch range. Type pass to let the spell end.'};
      }
    }
    if(f.reaction.fireball && f.reaction.hero===hero.id){
      if(!hero.heldFireball)spellResult={done:true,text:'The held Fireball has expired.'};
      else if(command.toLowerCase()==='pass')spellResult={done:true,text:endConcentration(hero)};
      else if(command.toLowerCase()==='release fireball'){
        const cast=castFireball(f,hero,'release fireball',key,board,die);
        spellResult={done:Boolean(cast?.spent),text:cast?.text??'Unable to release Fireball.'};
      }
    }
    const result=(f.reaction.fireball||f.reaction.cure)?spellResult:f.reaction.move
      ? (hero.id===f.reaction.hero && m.type==='general' && readiedMove(f,hero,command,board,key,die))
      : respondToReaction(f,hero,m,board,weaponDamage,die);
    if(!result)return reactionPrompt(f);
    if(!result.done){f.seen.push(key);return result.text;}
    say.push(result.text);
    if(result.toppled && f.reaction.approach)f.enemyContinuation.holdPosition=true;
    if(!f.reaction.readied){
      if(result.toppled)f.enemyContinuation.holdPosition=true;
      f.enemyContinuation.offered.push(hero.id);
    }
    delete f.reaction;
  }else if(f.phase==='initiative'){
    const roll=parseCombatRoll(m,{kind:'initiative',sides:20,count:1,bonus:hero.init,name:hero.name});
    if(!roll||f.initiative[hero.id]!==undefined)return;
    f.initiative[hero.id]=roll.total;say.push(hero.name+' initiative '+roll.total+'.');
    if(f.heroes.every(h=>f.initiative[h.id]!==undefined)){f.order=Object.keys(f.initiative).sort((a,b)=>f.initiative[b]-f.initiative[a]||a.localeCompare(b));f.phase='attack';const first=[...f.heroes,...f.enemies].find(a=>a.id===f.order[0]);say.push(...resolveConditionBoundary(first,'start',die));}
  }else if(command.toLowerCase()==='trigger ready' && hero.readyCondition){
    if(!hero.hp||hero.reactionSpent)return 'Your readied reaction is unavailable.';
    if(f.phase!=='attack'||f.preview)return 'Finish the pending roll or spell preview before triggering Ready.';
    if(hero.readiedFoe&&!living.some(e=>e.id===hero.readiedFoe))return 'The enemy you readied against is no longer available.';
    f.reaction={hero:hero.id,foe:hero.readiedFoe,move:hero.readiedMove,cure:Boolean(hero.heldCure),readied:true,declared:true};
    delete hero.readyCondition;delete hero.readiedFoe;delete hero.readiedMove;
    f.seen.push(key);
    return reactionPrompt(f);
  }else if(f.order[f.turn]!==hero.id)return;
  else if(!hero.hp){
    const roll=parseCombatRoll(m,{kind:'death',sides:20,count:1,bonus:0,name:hero.name});
    if(!roll)return;
    const d=roll.dice[0];
    if(d===20){hero.hp=1;hero.successes=hero.failures=0;say.push(hero.name+' regains 1 HP.');}
    else{
      if(d<10)hero.failures=(hero.failures??0)+(d===1?2:1);else hero.successes=(hero.successes??0)+1;
      hero.dead=hero.failures>=3;hero.stable=hero.successes>=3;
      say.push(hero.name+' death save '+d+' ('+(hero.successes??0)+' successes, '+(hero.failures??0)+' failures).');
      if(hero.stable){hero.successes=hero.failures=0;say.push(hero.name+' is stable.');}
      advance();
    }
  }else if(f.phase==='topple'){
    if(!/^(topple|pass)$/i.test(command))return fightStatus(f);
    const target=f.enemies.find(e=>e.id===f.topple.target);
    if(command.toLowerCase()==='topple' && target?.hp>0 && !target.prone){
      say.push(resolveTopple(target,f.topple.dc,die));
    }
    delete f.topple;f.phase='attack';
  }else if(f.phase==='graze'){
    if(!/^(graze|pass)$/i.test(command))return fightStatus(f);
    const target=f.enemies.find(e=>e.id===f.graze.target);
    if(command.toLowerCase()==='graze'&&target?.hp>0)
      say.push(weaponDamage(target,f.graze.amount,f.graze.type));
    delete f.graze;f.phase='attack';
  }else if(f.phase==='vex'){
    if(!/^(vex|pass)$/i.test(command))return fightStatus(f);
    if(command.toLowerCase()==='vex'){
      (hero.vexTurns??={})[f.vexTarget]=2;
      say.push(hero.name+' has advantage on their next attack against '+enemy.name+' before their next turn ends.');
    }
    delete f.vexTarget;f.phase='attack';
  }else if(f.phase==='slow'){
    if(!/^(slow|pass)$/i.test(command))return fightStatus(f);
    if(command.toLowerCase()==='slow'){
      const target=f.enemies.find(e=>e.id===f.slowTarget);
      target.slowSources=[...new Set([...(target.slowSources??[]),hero.id])];
      say.push(target.name+' loses 10 feet of speed until '+hero.name+' starts another turn.');
    }
    delete f.slowTarget;f.phase='attack';
  }else if(f.phase==='sap'){
    if(!/^(sap|pass)$/i.test(command))return fightStatus(f);
    const target=f.enemies.find(e=>e.id===f.sapTarget);
    if(command.toLowerCase()==='sap'){
      target.sapSources=[...new Set([...(target.sapSources??[]),hero.id])];
      say.push(target.name+' has disadvantage on its next attack before '+hero.name+' starts another turn.');
    }
    delete f.sapTarget;f.phase='attack';
  }else if(f.phase==='push'){
    if(!/^(?:pass|push (?:5|10))$/i.test(command))return fightStatus(f);
    const target=f.enemies.find(e=>e.id===f.pushTarget);
    if(command.toLowerCase()!=='pass'){
      const path=pushPath(board,hero,target,Number(command.slice(5)));
      if(path.length<2)return 'No open square behind the target. Type pass to continue.';
      target.move={key,path};board.positions[target.id]=path.at(-1);refreshSight(f,board);
      say.push(hero.name+' pushes '+target.name+' '+(path.length-1)*5+' feet.');
    }
    delete f.pushTarget;f.phase='attack';
  }else if(f.phase==='stealth'){
    if(/^cancel hide$/i.test(command)){f.phase='attack';say.push('Hide canceled.');}
    else{
      const roll=combatSkill(m,hero,'stealth');
      if(!roll)return fightStatus(f);
      const observers=coverObservers(hero,living,board);
      if(!observers.length){f.phase='attack';say.push('Cover changed. Your action is still available.');}
      else{
        f.actionSpent=true;f.phase='attack';
        hero.hiddenFrom=Object.fromEntries(roll.total>=15?observers.map(e=>[e.id,roll.total]):[]);
        say.push(roll.total>=15?hero.name+' hides from '+observers.map(e=>e.name).join(', ')+'.':hero.name+' fails to hide.');
      }
    }
  }else if(f.phase==='attack' && /^(?:i (?:try to )?)?hide(?: behind .+)?[.!]?$/i.test(command)){
    if(f.actionSpent)return fightStatus(f);
    if(!coverObservers(hero,living,board).length)return 'Find cover that blocks at least one enemy’s view before hiding.';
    delete f.preview;f.phase='stealth';
  }else if(f.phase==='medicine'){
    const ally=f.heroes.find(h=>h.id===f.aidTarget);
    if(/^cancel aid$/i.test(command)){
      say.push('Stabilization canceled.');
    }else{
      if(m.type!=='advancedroll'||!hero.char||m.characterId!==hero.char||
         (m.rolledByCharacterId && m.rolledByCharacterId!==hero.char))return fightStatus(f);
      const text=String(m.content).replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim();
      const roll=sheetSkillRoll(text);
      if(roll?.skill!=='medicine')return fightStatus(f);
      if(!ally||ally.hp!==0||ally.dead||ally.stable||!canGiveAid(hero,ally,board)){
        say.push('The ally is no longer eligible or within reach. Your action is still available.');
      }else{
        f.actionSpent=true;
        if(roll.total>=10){ally.stable=true;ally.failures=ally.successes=0;}
        say.push(hero.name+' rolled '+roll.total+' on Medicine. '+ally.name+(ally.stable?' is stable at 0 HP.':' is still dying.'));
      }
    }
    delete f.aidTarget;f.phase='attack';
  }else if(f.phase==='attack' && /^concentrate on .{1,80}$/i.test(command)){
    const spell=command.slice(15).trim();
    if(!spell)return 'Name the concentration spell.';
    if(hero.concentration!==spell && hero.concentration)say.push(endConcentration(hero));
    hero.concentration=spell;say.push(hero.name+' is tracking concentration on '+spell+'.');
  }else if(f.phase==='attack' && /^(?:party )?retreat[.!]?$/i.test(command)){
    delete f.preview;delete f.manualHeal;
    f.seen.push(key);return beginParley(f,'Party retreat');
  }else if(f.phase==='attack' && /^demand surrender(?: .+)?$/i.test(command)){
    const name=command.slice('demand surrender'.length).trim().toLowerCase();
    const matches=name?living.filter(e=>e.name.toLowerCase()===name):[enemy];
    if(matches.length!==1||!matches[0])return 'Select one hostile target with target N, then type demand surrender.';
    const foe=matches[0];
    if(foe.hp>Math.floor((foe.hpMax??11)/2))return foe.name+' refuses to yield.';
    delete f.preview;delete f.manualHeal;f.seen.push(key);
    return foe.name+' offers to surrender. '+beginParley(f,foe.name+' surrender',foe);
  }else if(f.phase==='attack' && /^release grapple[.!]?$/i.test(command)){
    const held=f.enemies.find(e=>e.grip?.holder===hero.id);
    if(!held)return 'You are not holding an enemy.';
    delete held.grip;say.push(hero.name+' releases '+held.name+'.');
  }else if(f.phase==='attack' && /^(step|drag) (n|ne|e|se|s|sw|w|nw)$/i.test(command)){
    const path=playerStep(hero,command.slice(5).toLowerCase(),board);
    if(!path)return 'That step is blocked or the token position is unavailable.';
    const dragging=/^drag /i.test(command);
    const held=dragging?f.enemies.find(e=>hostile(e)&&e.grip?.holder===hero.id):null;
    if(dragging&&!held)return 'Grapple an enemy before trying to drag it.';
    let follow;
    if(held){
      if(!canGiveAid(hero,held,board))return 'The held enemy is no longer within reach.';
      const occupied=Object.entries(board.positions).some(([id,p])=>id!==hero.id&&p.x===path[0].x&&p.y===path[0].y);
      if(occupied)return 'The square your captive would enter is occupied.';
      follow=[board.positions[held.id],path[0]];
    }
    const cost=stepCost(board.rows,path[1])+(held?5:0);
    if(remainingMovement(f,hero)<cost)return 'No movement left for this step.';
    movementReactions(f,hero,path,board,die,say,held,f.disengaged);
    if(hero.hp){
      hero.move={key,path};board.positions[hero.id]=path[1];
      if(held){held.move={key,path:follow};board.positions[held.id]=follow[1];}
      refreshSight(f,board);f.walked=(f.walked??0)+cost;
      say.push(held?hero.name+' drags '+held.name+' 5 feet, spending '+cost+' feet of movement.':hero.name+' moves 5 feet.');
    }
    else advance();
  }else if(f.phase==='attack' && /^(?:help attack|distract)(?: (.+))?$/i.test(command)){
    if(f.actionSpent)return fightStatus(f);
    const name=command.replace(/^(?:help attack|distract)/i,'').trim().toLowerCase();
    const targets=name?living.filter(e=>e.name.toLowerCase()===name):[enemy];
    if(targets.length!==1)return 'Select one enemy with target N, then type help attack.';
    const foe=targets[0];
    if(!canGiveAid(hero,foe,board))return 'Move within 5 feet of '+foe.name+' with a clear path to distract them.';
    f.actionSpent=true;hero.helpTarget=foe.id;
    say.push(hero.name+' distracts '+foe.name+'. The next ally to attack that enemy has advantage before '+hero.name+' starts another turn.');
  }else if(f.phase==='attack' && /^(?:shove(?: away| prone)?|grapple)[.!]?$/i.test(command)){
    if(f.actionSpent&&!f.attacksLeft)return fightStatus(f);
    const grappling=/^grapple/i.test(command),prone=/prone/i.test(command);
    if(!canGiveAid(hero,enemy,board))return 'Move beside the selected enemy first.';
    if(prone&&enemy.prone)return enemy.name+' is already prone.';
    if(grappling&&(enemy.grip||f.enemies.some(e=>e.grip?.holder===hero.id)))return 'This grapple is unavailable. Release the existing hold first.';
    if(!Number.isInteger(hero.strengthMod)||!Number.isInteger(hero.proficiency))return 'Cannot verify your Strength modifier and proficiency on the sheet.';
    const from=board.positions[hero.id],start=board.positions[enemy.id];
    const dx=Math.sign(start.x-from.x),dy=Math.sign(start.y-from.y);
    const direction=(dy<0?'n':dy>0?'s':'')+(dx<0?'w':dx>0?'e':'');
    const path=playerStep(enemy,direction,board);
    if(!path&&!prone&&!grappling)return 'There is no open square to push the target into.';
    const dc=8+hero.strengthMod+hero.proficiency;
    const save=die(20)+Math.max(enemy.strSave??0,enemy.dexSave??1);
    if(save>=dc)say.push(enemy.name+' resists ('+save+' vs DC '+dc+').');
    else if(grappling){enemy.grip={holder:hero.id,dc};say.push(hero.name+' grapples '+enemy.name+'.');}
    else if(prone){enemy.prone=true;say.push(enemy.name+' falls prone.');}
    else{
      enemy.move={key,path};board.positions[enemy.id]=path[1];refreshSight(f,board);
      say.push(hero.name+' pushes '+enemy.name+' 5 feet.');
    }
    finishSwing(f,hero);
  }else if(f.phase==='attack' && /^(?:i )?(dash|dodge)[.!]?$/i.test(command)){
    if(f.actionSpent)return fightStatus(f);
    f.actionSpent=true;
    if(/dash/i.test(command)){
      f.dashed=true;say.push(hero.name+' dashes. '+remainingMovement(f,hero)+' feet of movement remaining.');
    }else{
      hero.dodging=true;say.push(hero.name+' dodges until the start of their next turn.');
    }
  }else if(f.phase==='attack' && /^disengage$/i.test(command)){
    if(f.actionSpent)return fightStatus(f);
    f.actionSpent=true;f.disengaged=true;say.push(hero.name+' disengages for the rest of this turn.');
  }else if(f.phase==='attack'&&/^ready (?:move|attack) when(?: |$)/i.test(command)){
    if(f.actionSpent||hero.reactionSpent)return 'Ready requires an available action and reaction.';
    const condition=command.replace(/^ready (?:move|attack) when/i,'').trim();
    if(!condition||condition.length>200)return 'Describe a visible or audible trigger in 1 to 200 characters.';
    hero.readyCondition=condition;
    hero.readiedMove=/^ready move/i.test(command);
    if(!hero.readiedMove)hero.readiedFoe=enemy.id;
    f.actionSpent=true;
    say.push(hero.name+' is ready. When your declared event happens, type trigger ready before your next turn.');
  }else if(f.phase==='attack'&&/^ready (?:move|attack) on(?: |$)/i.test(command)&&command.toLowerCase()!=='ready attack on approach'){
    if(f.actionSpent||hero.reactionSpent)return 'Ready requires an available action and reaction.';
    const name=command.replace(/^ready (?:move|attack) on/i,'').trim().toLowerCase();
    const ally=readyAlly(f,hero,name);
    if(!ally.id)return ally.error;
    hero.readiedTarget=ally.id;
    hero.readiedMove=/^ready move/i.test(command);
    if(!hero.readiedMove)hero.readiedFoe=enemy.id;
    f.actionSpent=true;
    const response=hero.readiedMove?'movement':'an attack against '+enemy.name;
    say.push(hero.name+' readies '+response+' for the start of the turn of '+ally.name+'.');
  }else if(f.phase==='attack'&&/^ready (attack(?: on approach)?|move)$/i.test(command)){
    if(f.actionSpent||hero.reactionSpent)return 'Ready requires an available action and reaction.';
    hero.readyApproach=/on approach$/i.test(command);hero.readiedMove=/move$/i.test(command);hero.readiedTarget=enemy.id;f.actionSpent=true;
    say.push(hero.name+(hero.readiedMove?' readies movement when ':' readies one weapon attack when ')+enemy.name+(hero.readyApproach?' comes within 5 feet.':' starts its turn.'));
  }else if(f.phase==='attack'&&/^end turn$/i.test(command))advance();
  else if(f.phase==='attack'&&/^bonus used$/i.test(command)){
    if(f.bonusSpent)return 'Bonus action already spent.';
    f.bonusSpent=true;say.push(hero.name+' marked their bonus action used.');
  }else if(f.phase==='attack'&&/^cleave(?: |$)/i.test(command)){
    const targets=cleaveTargets(f,hero,board);
    const choice=targets[Number(command.split(/\s+/)[1])-1]??(targets.length===1&&command.toLowerCase()==='cleave'?targets[0]:null);
    if(!choice)return targets.length?'Choose '+targets.map((e,i)=>'cleave '+(i+1)+' for '+e.name).join(', '):'No eligible Cleave target.';
    f.cleaveSwing=choice.id;f.phase='cleave';
  }else if(f.phase==='cleave'&&/^cancel cleave$/i.test(command)){
    delete f.cleaveSwing;f.phase='attack';
  }else if(f.phase==='attack'&&/^(nick|offhand)(?: (?:pair|style)){0,2}$/i.test(command)&&f.lightRows?.length&&!f.nickUsed){
    const [mode,...options]=command.toLowerCase().split(' ');
    if(mode==='offhand'&&f.bonusSpent)return 'Bonus action already spent.';
    f.phase=mode;
    f.lightOptions={pair:options.includes('pair'),style:options.includes('style')};
  }else if(['nick','offhand'].includes(f.phase)&&command.toLowerCase()==='cancel '+f.phase){
    delete f.lightOptions;f.phase='attack';
  }else if(f.phase==='attack'&&f.actionSpent&&!/^heal /i.test(command)&&!(f.attacksLeft>0&&(m.type==='advancedroll'||/^target /i.test(command)))&&!(f.lightRows?.length&&!f.nickUsed&&/^target /i.test(command))){
    return fightStatus(f);
  }else if(f.phase==='attack' && /^(?:i (?:try to |want to )?)?stabili[sz]e\s+/i.test(command)){
    const name=command.replace(/^(?:i (?:try to |want to )?)?stabili[sz]e\s+/i,'').replace(/[.!?]+$/,'').trim().toLowerCase();
    const exact=f.heroes.filter(h=>h.name.toLowerCase()===name);
    const matches=exact.length?exact:f.heroes.filter(h=>h.name.toLowerCase().startsWith(name+' '));
    if(matches.length!==1)return 'Name one ally to stabilize. Use their full character name if needed.';
    const ally=matches[0];
    if(ally.hp!==0||ally.dead||ally.stable)return 'Choose a living, unstable ally at 0 HP.';
    if(!canGiveAid(hero,ally,board))return 'Move beside '+ally.name+' with a clear path, then try again.';
    delete f.preview;delete f.manualHeal;
    f.phase='medicine';f.aidTarget=ally.id;
  }else if(f.phase==='attack'&&/^cast healing word /i.test(command)){
    const match=/^cast healing word (?:level (\d+) )?(.+)$/i.exec(command);
    const level=Number(match?.[1]??1),name=match?.[2]?.trim().toLowerCase();
    if(!match||level<1||level>9)return 'Use cast healing word [level N] CHARACTER.';
    if(f.bonusSpent)return 'Bonus action already spent.';
    const targets=f.heroes.filter(h=>h.name.toLowerCase()===name&&!h.dead);
    if(targets.length!==1)return 'Choose one living character by full name.';
    const slot=board?.['slot'+level],modifier=board?.spellMod;
    if(!Number.isSafeInteger(slot?.before)||slot.before<1||!Number.isSafeInteger(modifier))return 'Check the level '+level+' slot and spellcasting modifier using the spell sheet mapping.';
    const text=healingWord(hero,targets[0],board,modifier,die,level);
    if(!text)return 'Choose an injured living character within 60 feet with verified maximum HP.';
    f.cast={key,spend:{...slot,after:slot.before-1}};f.bonusSpent=true;say.push(text);
  }else if(f.phase==='attack'&&/^(hold|cast) cure wounds /i.test(command)){
    if(f.actionSpent)return fightStatus(f);
    const match=/^(hold|cast) cure wounds (.+?)(?: when (.+))?$/i.exec(command);
    if(!match)return 'Use cast cure wounds NAME or hold cure wounds NAME when EVENT.';
    const targetSpec=match[2].trim();
    const upcast=/^level (\d+) (.+)$/i.exec(targetSpec);
    const level=upcast?Number(upcast[1]):1;
    if(level<1||level>9)return 'Choose a slot level from 1 through 9.';
    const targetName=(upcast?upcast[2]:targetSpec).toLowerCase();
    const holding=match[1].toLowerCase()==='hold';
    if(holding!==Boolean(match[3])||holding&&(hero.reactionSpent||match[3].length>200))return 'Holding Cure Wounds requires an available reaction and a trigger of 1 to 200 characters.';
    const targets=f.heroes.filter(h=>h.name.toLowerCase()===targetName&&!h.dead);
    if(targets.length!==1)return 'Choose one living character by full name.';
    const target=targets[0],slot=board?.['slot'+level],modifier=board?.spellMod;
    if(!Number.isSafeInteger(slot?.before)||slot.before<1||!Number.isSafeInteger(modifier))return 'Check the level '+level+' slot and spellcasting modifier using the spell sheet mapping.';
    if(holding){
      if(hero.concentration)endConcentration(hero);
      hero.concentration='held Cure Wounds';hero.heldCure={target:target.id,modifier,level};
      hero.readyCondition=match[3];say.push('Cure Wounds held for '+target.name+'. When your event happens, type trigger ready.');
    }else{
      const text=cureWounds(hero,target,board,modifier,die,level);
      if(!text)return 'Choose an injured living character within touch range with verified maximum HP.';
      say.push(text);
    }
    f.cast={key,spend:{...slot,after:slot.before-1}};f.actionSpent=true;delete f.preview;
  }else if(f.phase==='attack'&&/^(fireball |cast fireball$|hold fireball(?: on .+)?$|cancel cast$)/i.test(command)){
    const spellCommand=command.toLowerCase();
    const allyName=spellCommand.startsWith('hold fireball on ') && spellCommand!=='hold fireball on entry'
      ? spellCommand.slice('hold fireball on '.length).trim() : null;
    const ally=allyName?readyAlly(f,hero,allyName):null;
    if(ally?.error)return ally.error;
    const cast=castFireball(f,hero,ally?'hold fireball':spellCommand,key,board,die);
    if(!cast)return 'Use fireball X Y to preview a map cell.';
    if(!cast.spent)return cast.text;
    if(spellCommand.startsWith('hold fireball'))hero.readiedTarget=ally?.id??enemy.id;
    if(ally)say.push('Waiting for '+ally.name+' to start their turn.');
    delete hero.hiddenFrom;say.push(cast.text);f.actionSpent=true;
  }else if(f.phase==='attack'&&/^target /i.test(command)){
    const chosen=living[Number(command.slice(7))-1];if(!chosen)return fightStatus(f);
    f.targetId=chosen.id;
  }else if(f.phase==='attack'&&/^heal /i.test(command)){
    if(f.bonusSpent)return 'Bonus action already spent.';
    const targets=f.heroes.filter(h=>h.name.toLowerCase()===command.replace(/^heal (confirmed )?/i,'').trim().toLowerCase());
    const ally=targets[0];
    if(targets.length!==1||ally.dead||!Number.isInteger(ally.hpMax)||ally.hp>=ally.hpMax )return 'Choose one living injured ally.';
    const supply=board?.potion;
    if(!supply){
      if(board?.manual&&f.manualHeal?.target===ally.id&&f.manualHeal.actor===hero.id&&command.toLowerCase().startsWith('heal confirmed ')){delete f.manualHeal;}
      else if(board?.manual){f.manualHeal={actor:hero.id,target:ally.id};return 'Mark one healing potion off your sheet, then type heal confirmed '+ally.name+'.';}
      else return 'Could not verify the potion supply.';
    }else{
      if(!Number.isSafeInteger(supply.before)||supply.before<1)return 'No verified healing potion available.';
      f.potionSpend={key,spend:{...supply,after:supply.before-1}};
    }
    hero.potionUsed=true;ally.hp=Math.min(ally.hpMax,ally.hp+die(4)+die(4)+2);
    ally.successes=ally.failures=0;ally.stable=false;say.push(hero.name+' heals '+ally.name+' to '+ally.hp+' HP.');f.bonusSpent=true;
  }
  else{
    const damage=f.phase==='damage';
    const roll=parseSheetWeaponRoll(m,{characterId:hero.char,kind:damage?'damage':'attack',rowId:damage?f.row:f.cleaveSwing?f.cleave.row:undefined,critical:damage&&f.critical});
    if(!roll)return m.type==='advancedroll'?'Card did not match the pending action. '+fightStatus(f):undefined;
    if(!damage){
      const helpers=helpingActors(f,hero,enemy);
      if(board){
        const position=board.positions?.[hero.id],target=board.positions?.[enemy.id];
        if(!position||!target||!board.rows)return 'Could not verify token positions. Check the active map and retry.';
        const profile=weaponDistance(roll.name,m.content,position,target);
        if(!profile)return 'GM review needed for '+roll.name+': the sheet card did not identify its reach or range. Your action is still available.';
        const feet=5*Math.max(Math.abs(position.x-target.x),Math.abs(position.y-target.y));
        const advantage=Boolean(hero.vexTurns?.[enemy.id] || helpers.length || (enemy.prone&&feet<=5));
        const disadvantage=Boolean((enemy.prone&&feet>5)||(profile.longRange&&(feet===5||feet>profile.reach)));
        const canceled=advantage&&disadvantage;
        if(enemy.prone && roll.mode!==(canceled?'normal':advantage?'advantage':'disadvantage'))
          return 'Target is prone. Roll with '+(canceled?'normal dice':advantage?'advantage':'disadvantage')+'.';
        if(hero.vexTurns?.[enemy.id] && roll.mode!==(canceled?'normal':'advantage'))return canceled?'Vex cancels disadvantage. Roll normally.':'Roll with advantage from Vex.';
        if(helpers.length && roll.mode!==(canceled?'normal':'advantage'))
          return canceled?'Help cancels distance disadvantage. Roll normally.':'Roll with advantage from Help.';
        const issue=meleePositionIssue({rows:board.rows,start:position,position,target,occupied:Object.entries(board.positions).filter(([id])=>id!==hero.id).map(([,p])=>p),...profile,mode:canceled?'disadvantage':roll.mode});
        if(!issue&&!profile.longRange)hero.meleeReach=profile.reach;
        if(issue)return 'Attack held: '+issue+'. Your action is still available.';
      }
      if(!board && hero.vexTurns?.[enemy.id] && roll.mode!=='advantage')return 'Roll with advantage from Vex.';
      const properties=m.content.match(/\bProperties:\s*([^<\r\n]*)/i)?.[1]??'';
      const light=properties.split(',').some(property=>property.trim().toLowerCase()==='light');
      if(f.phase==='nick'||f.phase==='offhand'){
        if(!light||(f.phase==='nick'&&!hasMasteryCard(m.content,'nick'))||!roll.rowId||(!f.lightOptions?.pair&&!f.lightRows.some(row=>row!==roll.rowId)))
          return 'Choose a different eligible Light weapon, or type cancel '+f.phase+'.';
        const ability=m.content.replace(/<[^>]+>/g,' ').match(/\b(?:Strength|Dexterity|Intelligence|Wisdom|Charisma|Constitution)\s+([+-]\s*\d+)\b/i);
        if(!ability)return 'Cannot verify the attack ability modifier for Nick. Type cancel nick or retry the sheet card.';
        if(f.phase==='offhand')f.bonusSpent=true;
        f.nickSwing={style:f.lightOptions?.style,ability:Number(ability[1].replace(/\s/g,''))};
        delete f.lightOptions;f.nickUsed=true;
      }else if(light && roll.rowId && !f.cleaveSwing){
        f.lightRows=[...new Set([...(f.lightRows??[]),roll.rowId])];
      }
      if(f.cleaveSwing){
        if(!cleaveTargets(f,hero,board).some(e=>e.id===f.cleaveSwing))return 'Cleave target moved. Type cancel cleave.';
        f.cleaveUsed=true;
      }else{
        delete f.cleave;
        if(board&&!f.cleaveUsed&&roll.dice[0]!==1&&(roll.dice[0]===20||roll.total>=attackAC(board,hero,enemy))){
          const profile=weaponDistance(roll.name,m.content,board.positions[hero.id],board.positions[enemy.id]);
          if(!profile.longRange)f.cleave=cleaveOffer(m.content,roll,enemy.id,profile.reach);
        }
      }
      if(hero.vexTurns)delete hero.vexTurns[enemy.id];
      for(const helper of helpers)delete helper.helpTarget;
      delete hero.hiddenFrom;
      const d=roll.dice[0];f.critical=d===20;
      if(d!==1&&(f.critical||roll.total>=attackAC(board,hero,enemy))){
        if(!f.cleaveSwing&&!enemy.prone&&hasMasteryCard(m.content,'topple')){
          const dc=toppleDC(m.content);
          if(dc!==null)f.topple={target:enemy.id,dc};
          else say.push('GM review needed for Topple: the sheet did not show both save DC modifiers.');
        }
        if(!f.cleaveSwing&&hasMasteryCard(m.content,'push'))f.pushTarget=enemy.id;else if(!f.cleaveSwing&&hasMasteryCard(m.content,'sap'))f.sapTarget=enemy.id;else if(!f.cleaveSwing&&hasMasteryCard(m.content,'slow'))f.slowTarget=enemy.id;else if(!f.cleaveSwing&&hasMasteryCard(m.content,'vex'))f.vexTarget=enemy.id;f.targetId=enemy.id;f.row=roll.rowId;f.weapon=roll.name;f.phase='damage';say.push('Hit.');}
      else{say.push('Miss.');if(f.cleaveSwing){delete f.cleaveSwing;delete f.cleave;f.phase='attack';}else{
        finishSwing(f,hero);
        const graze=grazeDamage(m.content);
        if(graze){f.graze={...graze,target:enemy.id};f.phase='graze';}
      }}
    }else{
      if(!roll.packets && Object.values(enemy.defenses??{}).some(v=>v!=='normal'))
        return 'GM review needed: damage types could not be verified for this target. The hit is still pending.';
      if(f.cleaveSwing && (roll.components.length!==1||roll.packets?.length!==1||roll.bonus!==f.cleave.ability))
        return 'GM review needed for this Cleave damage breakdown.';
      let nickReduction=0;
      if(f.nickSwing?.style && f.nickSwing.ability>0 && roll.bonus===0){
        if(roll.packets?.length!==1)return 'Choose a single verified weapon damage type for the style bonus.';
        nickReduction=-f.nickSwing.ability;
      }else if(f.nickSwing && !f.nickSwing.style && f.nickSwing.ability>0 && roll.bonus!==0){
        if(roll.bonus!==f.nickSwing.ability||roll.packets?.length!==1||roll.components.length!==1)
          return 'GM review needed for the Nick damage modifier. Retry with the extra attack damage from the sheet.';
        nickReduction=f.nickSwing.ability;
      }
      const healthBefore=enemy.hp+(enemy.tempHp??0);
      for(const packet of roll.packets??[{type:null,amount:roll.total}]){
        say.push(weaponDamage(enemy,Math.max(0,packet.amount-nickReduction-(f.cleaveSwing?Math.max(0,f.cleave.ability):0)),packet.type));
      }
      if(f.cleaveSwing){delete f.cleaveSwing;delete f.cleave;f.phase='attack';}
      else{
        finishSwing(f,hero);
        if(f.vexTarget){
          if(enemy.hp>0 && enemy.hp+(enemy.tempHp??0)<healthBefore)f.phase='vex';
          else delete f.vexTarget;
        }
        if(f.topple){
          if(enemy.hp>0)f.phase='topple';
          else delete f.topple;
        }
        if(f.slowTarget){
          if(enemy.hp>0 && enemy.hp+(enemy.tempHp??0)<healthBefore)f.phase='slow';
          else delete f.slowTarget;
        }
        if(f.sapTarget){if(enemy.hp>0)f.phase='sap';else delete f.sapTarget;}
        if(f.pushTarget){
          if(enemy.hp>0 && pushPath(board,hero,enemy,10).length>1)f.phase='push';
          else delete f.pushTarget;
        }
        const choices=cleaveTargets(f,hero,board);
        if(choices.length)say.push('If you have mastery with this weapon, use '+choices.map((e,i)=>'cleave '+(i+1)+' for '+e.name).join(', ')+'.');
      }
    }
  }
  for(const held of f.enemies.filter(e=>e.grip)){
    const holder=f.heroes.find(h=>h.id===held.grip.holder);
    if(!holder?.hp||!hostile(held)||(board?.positions && !canGiveAid(holder,held,board))){
      delete held.grip;say.push('The grapple on '+held.name+' ends.');
    }
  }
  f.seen.push(key);
  while(!f.heroes.some(h=>h.concentrationDCs?.length)&&f.order&&f.enemies.some(hostile)&&f.heroes.some(h=>!h.dead&&!h.stable)){
    const id=f.order[f.turn],player=f.heroes.find(h=>h.id===id);

    const foe=f.enemies.find(e=>e.id===id);
    const waiting=f.heroes.find(h=>h.readiedTarget===id&&(!h.readiedFoe||f.enemies.some(e=>e.id===h.readiedFoe&&hostile(e)))&&!h.readyApproach&&!h.heldFireball?.onEntry&&h.hp>0&&!h.reactionSpent);
    if(waiting&&(player?player.hp>0:hostile(foe))&&!f.enemyContinuation){
      delete waiting.readiedTarget;
      f.reaction={hero:waiting.id,...(player?{ally:id,foe:waiting.readiedFoe}:{foe:id}),readied:true,fireball:Boolean(waiting.heldFireball),move:waiting.readiedMove};delete waiting.readiedMove;delete waiting.readiedFoe;
      return [...say,reactionPrompt(f)].join(' ');
    }
    if(player){if(!player.dead&&!player.stable)break;advance();continue;}
    const arrivals=f.enemyContinuation?.arrivals;
    while(arrivals?.length&&hostile(foe)){
      const responderId=arrivals.shift();
      const responder=f.heroes.find(h=>h.id===responderId);
      if(!responder?.hp||responder.reactionSpent||responder.readiedTarget!==id)continue;
      delete responder.readiedTarget;delete responder.readyApproach;
      f.reaction={hero:responder.id,foe:id,readied:true,approach:true,fireball:Boolean(responder.heldFireball?.onEntry)};
      return [...say,reactionPrompt(f)].join(' ');
    }
    let speed=Math.max(0,(foe.speed??30)-(foe.slowSources?.length?10:0));
    if(foe.grip && foe.hp){
      const holder=f.heroes.find(h=>h.id===foe.grip.holder);
      if(holder?.hp && board?.positions && canGiveAid(holder,foe,board)){
        const check=die(20)+Math.max(foe.athletics??foe.strMod??0,foe.acrobatics??foe.dexMod??0);
        if(check>=foe.grip.dc){delete foe.grip;say.push(foe.name+' escapes the grapple.');}
        else say.push(foe.name+' tries to escape and remains grappled.');
        advance();continue;
      }
      if(board?.positions||!holder?.hp)delete foe.grip;
    }
    if(foe.prone && !foe.grip && speed>0 && !f.enemyContinuation){
      delete foe.prone;speed=Math.floor(speed/2);say.push(foe.name+' stands, spending half its movement.');
    }
    let plan=foe.hp && planEnemyTurn({...foe,speed:f.enemyContinuation?.holdPosition?0:speed},f.heroes.filter(h=>h.hiddenFrom?.[id]===undefined),board);
    const resume=f.enemyContinuation;
    if(resume && !resume.holdPosition && foe.hp)plan={path:resume.path,target:f.heroes.find(h=>h.id===resume.target),dash:resume.dash,disadvantage:resume.disadvantage};
    if(resume?.holdPosition && resume.dash && plan)plan.target=null;
    delete f.enemyContinuation;
    if(plan){
      for(let i=1;i<plan.path.length;i++){
        const offered=i===1?(resume?.offered??[]):[];
        const reactor=f.heroes.find(h=>!offered.includes(h.id)&&leavingReach(h,plan.path[i-1],plan.path[i],board));
        if(!reactor){
          const arrivals=f.heroes.filter(h=>{
            const pos=board.positions[h.id];
            if(!pos||!h.hp||h.reactionSpent||h.readiedTarget!==id||(!h.readyApproach&&!h.heldFireball?.onEntry))return false;
            if(h.heldFireball?.onEntry)return !inBlast(board.rows,h.heldFireball,plan.path[i-1])&&inBlast(board.rows,h.heldFireball,plan.path[i]);
            const within=cell=>!meleePositionIssue({rows:board.rows,start:pos,position:pos,target:cell,occupied:[],reach:5});
            return !within(plan.path[i-1])&&within(plan.path[i]);
          }).map(h=>h.id);
          if(!arrivals.length)continue;
          foe.move={key,path:plan.path.slice(0,i+1)};
          board.positions[id]=plan.path[i];refreshSight(f,board);
          f.enemyContinuation={path:plan.path.slice(i),target:plan.target?.id,dash:plan.dash,disadvantage:plan.disadvantage,offered:[],arrivals};
          break;
        }
        if(i>1){foe.move={key,path:plan.path.slice(0,i)};board.positions[id]=plan.path[i-1];}
        f.enemyContinuation={path:plan.path.slice(i-1),target:plan.target?.id,dash:plan.dash,disadvantage:plan.disadvantage,offered};
        f.reaction={hero:reactor.id,foe:id,to:plan.path[i]};
        return [...say,reactionPrompt(f)].join(' ');
      }
    }
    if(f.enemyContinuation?.arrivals?.length)continue;
    if(plan && plan.path.length>1){
      foe.move={key,path:plan.path};
      board.positions[id]=plan.path.at(-1);refreshSight(f,board);
      say.push(foe.name+(plan.dash?' dashes ':' moves ')+(plan.path.length-1)*5+' feet.');
    }
    if(foe.hp&&!plan)say.push(searchForHero(foe,f.heroes,die)??(foe.name+' holds position without attacking.'));
    const target=plan?.target;
    if(target){
      const disadvantaged=foe.prone||plan.disadvantage||dodgesAttacker(target,foe,board)||foe.sapSources?.length;
      delete foe.sapSources;
      const d=disadvantaged?Math.min(die(20),die(20)):die(20);
      if(disadvantaged)say.push(foe.name+' rolls with disadvantage.');
      if(d!==1&&(d===20||d+(foe.attack?.bonus??3)>=attackAC(board,foe,target))){const amount=enemyDamage(foe.attack,d===20,die);const type=foe.attack?.damageType??(foe.attack?.longRange?'piercing':'slashing');say.push(foe.name+' hits. '+weaponDamage(target,amount,type,true,d===20));}
      else say.push(foe.name+' misses '+target.name+'.');
    }
    advance();
  }
  if(f.heroes.some(h=>h.concentrationDCs?.length))return [...say,fightStatus(f)].join(' ');
  if(f.retreated||!f.enemies.some(hostile)||f.heroes.every(h=>h.dead||h.stable)){
    f.phase='done';
    const results=f.enemies.map(e=>e.name+(e.hp===0?' defeated.':e.surrendered?' surrendered alive.':' remains hostile at '+e.hp+' HP.'));
    if(f.retreated)results.unshift('Party retreated.');
    else if(f.enemies.some(hostile))results.unshift('Party incapacitated.');
    f.outcome=results.join(' ')+' '+f.heroes.map(h=>h.name+' '+h.hp+' HP'+(h.dead?' (dead)':h.stable?' (stable)':'')+(h.potionUsed?' (potion used)':'')).join(', ');
  }
  return [...say,fightStatus(f)].join(' ');
}
