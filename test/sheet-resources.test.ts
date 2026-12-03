import { describe, it, expect } from 'vitest';
import { readSnapshot, planResourceChange, planRest, snapshotFields } from '../scripts/sheet-resources.mjs';

const err = '&{template:error} {{message=nope}}';
// Shaped like Kekha's live sheet (2026-12-03), plus a caster's slots.
const values: Record<string, unknown> = {
  lvl1_slots_total: 4, lvl1_slots_expended: 1, lvl2_slots_total: 2, lvl2_slots_expended: 2, lvl3_slots_total: 0,
  hit_dice: 1, hit_dice_max: 3, hp_temp: 5, inspiration: 1, exhaustion: null,
  deathsave_succ1: 1, deathsave_succ2: 0, deathsave_succ3: 0, deathsave_fail1: 1, deathsave_fail2: 1, deathsave_fail3: 0,
  'repeating_resource_$0_name': 'Rage', 'repeating_resource_$0_current': 1, 'repeating_resource_$0_max': 2, 'repeating_resource_$0_reset': 'long',
  'repeating_resource_$1_name': 'Second Wind', 'repeating_resource_$1_current': 0, 'repeating_resource_$1_max': 1, 'repeating_resource_$1_reset': 'short',
  'repeating_resource_$2_name': err,
};
const snap = readSnapshot(values);

describe('reading sheet resources', () => {
  it('reads slots, dice, saves and class resources, ignoring sheet error strings', () => {
    expect(snap.slots).toEqual({ 1: { total: 4, expended: 1 }, 2: { total: 2, expended: 2 } });
    expect(snap.hitDice).toEqual({ current: 1, max: 3 });
    expect(snap.deathSaves).toEqual({ successes: 1, failures: 2 });
    expect(snap.exhaustion).toBe(0);
    expect(snap.resources.map(r => r.name)).toEqual(['Rage', 'Second Wind']);
    expect(snapshotFields()).toContain('repeating_resource_$11_reset');
  });
});

describe('one resource change', () => {
  it('spends a spell slot by raising expended, and refuses one that is gone', () => {
    expect(planResourceChange(snap, 'slot:1', { use: 1 }).writes).toEqual({ lvl1_slots_expended: 2 });
    expect(() => planResourceChange(snap, 'slot:2', { use: 1 })).toThrow(/only 0 left/);
    expect(() => planResourceChange(snap, 'slot:3', { use: 1 })).toThrow(/No level 3/);
    expect(planResourceChange(snap, 'slot:2', { regain: 5 }).writes).toEqual({ lvl2_slots_expended: 0 });
  });
  it('uses a class resource by name, case-insensitively', () => {
    expect(planResourceChange(snap, 'rage', { use: 1 })).toEqual({ writes: { 'repeating_resource_$0_current': 0 }, summary: 'Rage 0/2' });
    expect(() => planResourceChange(snap, 'Ki', { use: 1 })).toThrow(/Rage, Second Wind/);
  });
  it('caps a regain at the maximum but refuses a set above it', () => {
    expect(planResourceChange(snap, 'hit_dice', { regain: 9 }).writes).toEqual({ hit_dice: 3 });
    expect(() => planResourceChange(snap, 'hit_dice', { set: 4 })).toThrow(/most is 3/);
  });
  it('marks death saves as boxes', () => {
    expect(planResourceChange(snap, 'death_save_failures', { regain: 1 }).writes).toEqual({ deathsave_fail1: 1, deathsave_fail2: 1, deathsave_fail3: 1 });
    expect(planResourceChange(snap, 'death_save_successes', { set: 0 }).writes).toEqual({ deathsave_succ1: 0, deathsave_succ2: 0, deathsave_succ3: 0 });
  });
  it('needs exactly one whole-number change', () => {
    expect(() => planResourceChange(snap, 'temp_hp', {})).toThrow(/exactly one/);
    expect(() => planResourceChange(snap, 'temp_hp', { use: 1, set: 2 })).toThrow(/exactly one/);
    expect(() => planResourceChange(snap, 'temp_hp', { set: -1 })).toThrow(/whole number/);
  });
});

describe('rests', () => {
  const hp = { field: 'hp', current: 4, max: 15 };
  it('a short rest restores only short-rest resources', () => {
    expect(planRest('short', snap, null).writes).toEqual({ 'repeating_resource_$1_current': 1 });
  });
  it('a long rest restores everything the 2024 rules say', () => {
    expect(planRest('long', snap, hp).writes).toEqual({
      'repeating_resource_$0_current': 2, 'repeating_resource_$1_current': 1, hp: 15, hp_temp: 0,
      lvl1_slots_expended: 0, lvl2_slots_expended: 0, hit_dice: 3,
      deathsave_succ1: 0, deathsave_succ2: 0, deathsave_succ3: 0, deathsave_fail1: 0, deathsave_fail2: 0, deathsave_fail3: 0,
    });
  });
  it('lowers exhaustion by one, and refuses a long rest with no maximum HP', () => {
    expect(planRest('long', readSnapshot({ ...values, exhaustion: 2 }), hp).writes.exhaustion).toBe(1);
    expect(() => planRest('long', snap, { field: 'hp', current: 4, max: 0 })).toThrow(/maximum HP/);
    expect(() => planRest('nap', snap, hp)).toThrow();
  });
  it('says so when there is nothing to restore', () => {
    const rested = readSnapshot({ hit_dice: 3, hit_dice_max: 3 });
    expect(planRest('long', rested, { field: 'hp', current: 15, max: 15 })).toEqual({ writes: {}, summary: ['nothing to restore'] });
  });
});
