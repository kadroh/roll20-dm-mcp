const weapons = new Map();
function add(names, reach, longRange = 0, thrown = false) {
  for (const name of names.split('|')) weapons.set(name, {reach, longRange, thrown});
}
// 2024 Basic Rules, Equipment, weapon tables.
add('club|greatclub|mace|quarterstaff|sickle|battleaxe|flail|greataxe|greatsword|longsword|maul|morningstar|rapier|scimitar|shortsword|warhammer|war pick|unarmed strike',5);
add('glaive|halberd|lance|pike|whip',10);
add('dagger|handaxe|light hammer|spear|trident',20,60,true);
add('javelin',30,120,true);
add('dart',20,60);
add('sling|hand crossbow',30,120);
add('light crossbow|shortbow',80,320);
add('heavy crossbow',100,400);
add('longbow',150,600);
add('blowgun',25,100);
add('musket',40,120);
add('pistol',30,90);

export function weaponDistance(name, content, position, target) {
  const text=String(content).replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ');
  const range=text.match(/\bRange\s*:?\s*(\d{1,3})\s*\/\s*(\d{1,3})\b/i);
  const reach=text.match(/\bReach\s*:?\s*(\d{1,3})\s*(?:ft\b|feet\b)/i);
  const feet=5*Math.max(Math.abs(position.x-target.x),Math.abs(position.y-target.y));
  if(reach && (!range || feet<=Number(reach[1])))return {reach:Number(reach[1])};
  if(range && Number(range[1])>0 && Number(range[2])>=Number(range[1]))return {reach:Number(range[1]),longRange:Number(range[2])};
  const key=name.toLowerCase().replace(/^\+[123]\s+|,?\s+\+[123]$/g,'').trim();
  const weapon=weapons.get(key);
  if(!weapon)return null;
  if(weapon.thrown && feet<=5)return {reach:5};
  return {reach:weapon.reach,longRange:weapon.longRange};
}
