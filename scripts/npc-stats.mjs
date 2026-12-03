// Stat blocks for NPC tokens that have no character sheet. Stored on the token as the named value
// STATS_KEY (src/bridge/token-values.ts: GM-only notes, direct RTDB, no relay redeploy), so the agent
// reads real numbers instead of recalling a stat block from memory turn after turn.
import { opponentProfiles } from './opponent-profiles.mjs';

export const STATS_KEY = 'stats';
const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
const DICE = /^\d{1,2}d(4|6|8|10|12|20)([+-]\d{1,2})?$|^\d{1,3}$/;

const int = (value, min, max, what) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}`);
  return value;
};
const text = (value, max, what) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${what} must be text of at most ${max} characters`);
  return value.trim();
};

// A checked copy of a stat block, or an error naming the first bad field. Unknown fields are dropped.
export function normalizeStatBlock(input) {
  if (!input || typeof input !== 'object') throw new Error('A stat block is an object');
  const attacks = Array.isArray(input.attacks) ? input.attacks : [];
  if (attacks.length > 6) throw new Error('At most 6 attacks');
  const saves = {};
  for (const [ability, bonus] of Object.entries(input.saves ?? {})) {
    if (!ABILITIES.includes(ability)) throw new Error(`Unknown save "${ability}"; use ${ABILITIES.join(', ')}`);
    saves[ability] = int(bonus, -5, 20, `${ability} save`);
  }
  return {
    name: text(input.name, 60, 'name'),
    source: text(input.source ?? 'unspecified', 80, 'source'),
    hp: int(input.hp, 1, 999, 'hp'),
    ac: int(input.ac, 1, 30, 'ac'),
    speed: int(input.speed ?? 30, 0, 120, 'speed'),
    initiative: int(input.initiative ?? 0, -5, 20, 'initiative'),
    ...(Object.keys(saves).length ? { saves } : {}),
    attacks: attacks.map((attack, i) => {
      const damage = text(String(attack?.damage ?? '').replace(/\s+/g, ''), 12, `attack ${i + 1} damage`);
      if (!DICE.test(damage)) throw new Error(`attack ${i + 1} damage must be dice only, like 1d6+1 (the damage type goes in type)`);
      const type = String(attack.type ?? '').trim().toLowerCase();
      if (!DAMAGE_TYPES.includes(type)) throw new Error(`attack ${i + 1} type must be a damage type: ${DAMAGE_TYPES.join(', ')}`);
      const ranged = attack.range !== undefined;
      return {
        name: text(attack.name, 40, `attack ${i + 1} name`),
        bonus: int(attack.bonus, -5, 20, `attack ${i + 1} bonus`),
        damage, type,
        ...(ranged ? { range: int(attack.range, 5, 600, `attack ${i + 1} range`), longRange: int(attack.longRange ?? attack.range, attack.range, 1200, `attack ${i + 1} long range`) }
          : { reach: int(attack.reach ?? 5, 5, 30, `attack ${i + 1} reach`) }),
      };
    }),
    ...(Array.isArray(input.traits) && input.traits.length
      ? { traits: input.traits.slice(0, 6).map((trait, i) => text(trait, 200, `trait ${i + 1}`)) } : {}),
  };
}

const diceText = attack => `${attack.count ?? 1}d${attack.sides ?? 6}${attack.modifier ? (attack.modifier > 0 ? '+' : '') + attack.modifier : ''}`;

// The map builder's opponent profiles (opponent-profiles.mjs) as stat blocks.
export function profileStatBlock(profileName) {
  if (!Object.hasOwn(opponentProfiles, profileName)) return null;
  const p = opponentProfiles[profileName];
  const attack = (a, name) => ({ name, bonus: a.bonus, damage: diceText(a), type: a.damageType,
    ...(a.range ? { range: a.range, longRange: a.longRange } : { reach: a.reach ?? 5 }) });
  const attacks = [attack(p.attack, p.attack.range ? 'Shortbow' : 'Longsword')];
  if (p.meleeAttack) attacks.push(attack(p.meleeAttack, 'Dagger'));
  return normalizeStatBlock({ name: profileName[0].toUpperCase() + profileName.slice(1), source: `map profile "${profileName}"`,
    hp: p.hp, ac: p.ac, speed: p.speed, initiative: p.init, saves: { dex: p.dexSave ?? 0 }, attacks });
}
