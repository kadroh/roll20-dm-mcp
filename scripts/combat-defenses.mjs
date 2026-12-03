export const damageTypes = new Set('acid bludgeoning cold fire force lightning necrotic piercing poison psychic radiant slashing thunder'.split(' '));

export function applyPacket(target, amount, type) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw Error('Invalid damage amount');
  const defense = target.defenses?.[type];
  let damage = amount;
  if (defense === 'immune') damage = 0;
  if (defense === 'resistant') damage = Math.floor(amount / 2);
  if (defense === 'vulnerable') damage *= 2;
  const absorbed = Math.min(target.tempHp ?? 0, damage);
  target.tempHp = (target.tempHp ?? 0) - absorbed;
  const before = target.hp;
  target.hp = Math.max(0, before - damage + absorbed);
  return {before, after:target.hp, damage, absorbed};
}

export function configureDefense(actor, setting, value) {
  if (setting === 'cover' && ['none','half','three-quarters'].includes(value)) {
    actor.coverBonus = {none:0,half:2,'three-quarters':5}[value];
    return true;
  }
  if (setting === 'temp-hp' && /^\d{1,3}$/.test(value)) {
    actor.tempHp = Math.max(actor.tempHp ?? 0, Number(value));
    return true;
  }
  if (damageTypes.has(setting) && ['normal','resistant','immune','vulnerable'].includes(value)) {
    actor.defenses ??= {};
    actor.defenses[setting] = value;
    return true;
  }
  return false;
}
