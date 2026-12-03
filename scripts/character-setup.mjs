import { createHash } from 'node:crypto';
import { createEncounter } from './dm-combat.mjs';
import { previewAttack } from './dm-combat-preview.mjs';
export const SETUP_CAMPAIGN = '22248465';
const controllers = value => String(value ?? '').split(',').map(id => id.trim()).filter(Boolean);

export function planCharacterSetup(binding, snapshot, vision) {
  if (!binding || binding.campaignId !== SETUP_CAMPAIGN || !binding.playerId || !binding.characterId || !binding.tokenId) throw new Error('Explicit test-campaign binding required');
  if (!snapshot || snapshot.id !== binding.tokenId || snapshot.represents !== binding.characterId || !snapshot.pageId) throw new Error('Token does not match the selected character');
  if (!['objects', 'tokens'].includes(snapshot.layer)) throw new Error('Use a player token on the object layer, not a hidden staging marker');
  const owners = controllers(snapshot.charControlledby), tokenOwners = controllers(snapshot.controlledby);
  if (owners.length !== 1 || owners[0] !== binding.playerId || tokenOwners.some(id => id !== binding.playerId)) throw new Error('Character must be exclusively assigned to the selected player');
  if (!vision || typeof vision.sight !== 'boolean') throw new Error('Choose sight explicitly');
  for (const key of ['nightVisionFeet', 'brightLightFeet', 'lowLightFeet']) if (!Number.isInteger(vision[key]) || vision[key] < 0 || vision[key] > 120) throw new Error('Explicit vision/light distances from 0–120 required');
  const desired = { has_bright_light_vision: vision.sight, has_night_vision: vision.nightVisionFeet > 0,
    night_vision_distance: vision.nightVisionFeet, emits_bright_light: vision.brightLightFeet > 0,
    bright_light_distance: vision.brightLightFeet, emits_low_light: vision.lowLightFeet > 0, low_light_distance: vision.lowLightFeet };
  const plan = { version: 1, binding: { ...binding, pageId: snapshot.pageId },
    expected: structuredClone(snapshot), desired, playerViewTestRequired: true };
  return { ...plan, fingerprint: createHash('sha256').update(JSON.stringify(plan)).digest('hex') };
}

export async function applyCharacterSetup(plan, adapter, journal, save) {
  const { fingerprint, ...body } = plan;
  if (fingerprint !== createHash('sha256').update(JSON.stringify(body)).digest('hex')) throw new Error('Setup plan changed; prepare it again');
  if (await adapter.campaignId() !== SETUP_CAMPAIGN || plan.binding.campaignId !== SETUP_CAMPAIGN) throw new Error('Wrong campaign');
  if (journal.pending) throw new Error('Previous setup outcome uncertain; inspect before retrying');
  if (journal.fingerprint && journal.fingerprint !== fingerprint) throw new Error('Different setup already recorded');
  journal.verified = false;
  if (!journal.applied) {
    journal.fingerprint = fingerprint; journal.pending = true; await save(journal);
    await adapter.apply(plan); // Relay checks ownership, page, layer and old values immediately before mutation.
    journal.applied = true; delete journal.pending; await save(journal);
  }
  const actual = await adapter.read(plan.binding.tokenId);
  planCharacterSetup(plan.binding, actual, { sight: plan.desired.has_bright_light_vision, nightVisionFeet: plan.desired.night_vision_distance, brightLightFeet: plan.desired.bright_light_distance, lowLightFeet: plan.desired.low_light_distance });
  if (actual.represents !== plan.binding.characterId || actual.pageId !== plan.binding.pageId || Object.entries(plan.desired).some(([key, value]) => actual.vision[key] !== value)) throw new Error('Vision readback failed');
  journal.verified = true; await save(journal);
  return { ...plan.binding, visionVerified: true, playerViewTestRequired: true };
}

export function prepareBoundEncounter(bindings, combatants) {
  const seen = new Set();
  for (const member of combatants) {
    if (member.side !== 'player') continue;
    const binding = bindings.find(item => item.characterId === member.characterId && item.tokenId === member.id && item.playerId === member.playerId);
    if (!binding || !binding.visionVerified || binding.campaignId !== SETUP_CAMPAIGN || seen.has(member.playerId)) throw new Error('Every player combatant needs a unique validated binding');
    seen.add(member.playerId);
  }
  return createEncounter(combatants);
}

export function previewBoundAttack(encounter, bindings, playerId, action) {
  const binding = bindings.find(item => item.playerId === playerId && item.tokenId === action.actorId && item.campaignId === SETUP_CAMPAIGN && item.visionVerified);
  const actor = encounter.roster.find(item => item.id === action.actorId);
  if (!binding || actor?.side !== 'player' || actor.playerId !== playerId || actor.characterId !== binding.characterId) throw new Error('Player cannot act for this combatant');
  return previewAttack(encounter, action);
}
