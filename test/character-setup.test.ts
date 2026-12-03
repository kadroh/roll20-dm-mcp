import { describe, it, expect } from 'vitest';
import { Roll20Emulator } from './roll20-emulator.js';
import { planCharacterSetup, applyCharacterSetup, prepareBoundEncounter, previewBoundAttack, SETUP_CAMPAIGN } from '../scripts/character-setup.mjs';
function fixture() {
  const emu = new Roll20Emulator(); emu.load(); const page = emu.createPage('Test');
  const characterId = emu.createCharacter('Hero', {}, 'alice');
  const token = emu.createToken({ _pageid: page, pageid: page, name: 'Hero', represents: characterId, layer: 'objects', controlledby: '' });
  const binding = { campaignId: SETUP_CAMPAIGN, playerId: 'alice', characterId, tokenId: token.id };
  const read = () => emu.relay<any>({ action: 'getTokenSetup', tokenId: token.id });
  const vision = { sight: true, nightVisionFeet: 0, brightLightFeet: 20, lowLightFeet: 20 };
  const plan = planCharacterSetup(binding, read(), vision);
  const apply = () => emu.relay({ action: 'applyTokenVision', ...plan.binding, expected: plan.expected, vision: plan.desired });
  return { emu, token, binding, plan, read, apply, vision };
}
describe('character and vision binding', () => {
  it('previews without mutation and applies only vision fields', async () => {
    const f = fixture(), before = f.read();
    expect(before.vision.has_bright_light_vision).toBe(false);
    const journal: any = {};
    const binding = await applyCharacterSetup(f.plan, { campaignId: async () => SETUP_CAMPAIGN, apply: async () => f.apply(), read: async () => f.read() }, journal, async () => {});
    expect(binding.visionVerified).toBe(true);
    expect(f.read().vision).toEqual(f.plan.desired);
    expect(f.read().controlledby).toBe(before.controlledby);
    expect(f.read().layer).toBe(before.layer);
    expect(f.read().represents).toBe(before.represents);
  });
  it('refuses shared control and hidden markers', () => {
    const f = fixture();
    expect(() => planCharacterSetup(f.binding, { ...f.read(), charControlledby: 'all' }, f.vision)).toThrow('exclusively');
    expect(() => planCharacterSetup(f.binding, { ...f.read(), layer: 'gmlayer' }, f.vision)).toThrow('staging');
    expect(() => planCharacterSetup(f.binding, { ...f.read(), represents: 'other' }, f.vision)).toThrow('selected character');
  });
  it('requires explicit senses and refuses out-of-range values', () => {
    const f = fixture();
    expect(() => planCharacterSetup(f.binding, f.read(), { ...f.vision, nightVisionFeet: null })).toThrow();
    expect(() => planCharacterSetup(f.binding, f.read(), { ...f.vision, brightLightFeet: 999 })).toThrow();
  });
  it('catches edits between preview and application inside the relay', () => {
    const f = fixture(); f.token.set('controlledby', 'bob');
    expect(f.apply).toThrow('changed');
    expect(f.read().vision.has_bright_light_vision).toBe(false);
  });
  it('rejects fields outside vision without changing the token', () => {
    const f = fixture();
    expect(() => f.emu.relay({ action: 'applyTokenVision', ...f.plan.binding, expected: f.plan.expected, vision: { ...f.plan.desired, bar1_value: 99 } })).toThrow('Only basic vision');
    expect(f.read().vision.has_bright_light_vision).toBe(false);
  });
  it('does not retry an uncertain write', async () => {
    const f = fixture(), journal: any = {}; let writes = 0;
    const adapter = { campaignId: async () => SETUP_CAMPAIGN, apply: async () => { writes++; throw new Error('timeout'); }, read: async () => f.read() };
    await expect(applyCharacterSetup(f.plan, adapter, journal, async () => {})).rejects.toThrow('timeout');
    await expect(applyCharacterSetup(f.plan, adapter, journal, async () => {})).rejects.toThrow('uncertain');
    expect(writes).toBe(1);
  });
  it('uses validated identities for combat previews without changing HP', () => {
    const f = fixture(), bindings = [{ ...f.binding, visionVerified: true }];
    const hero = { id: f.token.id, side: 'player', characterId: f.binding.characterId, playerId: 'alice', hp: 15, hpMax: 15, ac: 14, initiative: 15 };
    const foe = { id: 'enemy', side: 'enemy', hp: 7, hpMax: 7, ac: 12, initiative: 10 };
    const encounter = prepareBoundEncounter(bindings, [hero, foe]);
    const action = { id: 'attack', actorId: hero.id, targetId: foe.id, die: 14, bonus: 2, damage: 3 };
    expect(previewBoundAttack(encounter, bindings, 'alice', action).result.after).toBe(4);
    expect(encounter.roster[1].hp).toBe(7);
    expect(() => previewBoundAttack(encounter, bindings, 'bob', action)).toThrow('cannot act');
    expect(() => prepareBoundEncounter([], [hero, foe])).toThrow('validated binding');
  });
});
