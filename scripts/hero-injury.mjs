export function resolveHeroInjury(hero, packet, critical = false) {
  if (hero.dead || hero.hp > 0 || packet.damage === 0) return '';
  const overflow = packet.damage - packet.absorbed - packet.before;
  if (Number.isSafeInteger(hero.hpMax) && hero.hpMax > 0 && overflow >= hero.hpMax) {
    hero.dead = true;
    hero.stable = false;
    return hero.name + ' dies from massive damage.';
  }
  if (packet.before > 0) return hero.name + ' drops unconscious.';
  if (hero.stable) {
    hero.stable = false;
    hero.successes = 0;
    hero.failures = 0;
  }
  hero.failures = Math.min(3, (hero.failures ?? 0) + (critical ? 2 : 1));
  if (hero.failures === 3) {
    hero.dead = true;
    return hero.name + ' dies after three failed death saves.';
  }
  return hero.name + ' has ' + hero.failures + ' failed death save(s).';
}
