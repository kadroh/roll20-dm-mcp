export function toppleDC(html){
  const text=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const ability=text.match(/\b(?:Strength|Dexterity|Intelligence|Wisdom|Charisma|Constitution)\s+([+-]\s*\d+)\b/i);
  const proficiency=text.match(/\bProficiency\s+\+\s*(\d+)\b/i);
  if(!ability||!proficiency)return null;
  return 8+Number(ability[1].replace(/\s/g,''))+Number(proficiency[1]);
}

export function resolveTopple(target,dc,die){
  const total=die(20)+(target.constitutionSave??0);
  target.prone=total<dc;
  return target.name+' rolls '+total+' against DC '+dc+' and '+(target.prone?'falls prone.':'stays standing.');
}
