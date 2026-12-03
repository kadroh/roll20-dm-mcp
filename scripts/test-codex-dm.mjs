import { runCodexDm } from './dm-codex.mjs';
import { replySchema, composeCheck } from './dm-sheet.mjs';
import { groupProtocol } from './group-consent.mjs';
import { readFileSync } from 'node:fs';
import { publicCampaignMemory } from './campaign-memory.mjs';
const saved = process.argv.includes('--saved-travel') ? JSON.parse(readFileSync('data/dm-poc/before-gm-recovery.json', 'utf8')) : null;
const instructions = saved ? readFileSync('data/dm-poc/codex-runner/instructions.txt', 'utf8') : null;
const result = await runCodexDm({ schema: replySchema,
  instructions: instructions ?? 'You are a concise D&D DM. Return the supplied schema. No tools. Never invent rolls. All unused fields are null and memoryUpdates is an empty array. ' + groupProtocol,
  context: saved ? { publicHistory: saved.history, campaignMemory: publicCampaignMemory(saved.campaign), incomingPlayerMessage: saved.session.inFlight.message,
    liveScene: { available: false }, verifiedCharacterSheet: { available: false }, groupReadiness: { members: saved.session.group.members, confirmed: true, proposal: null } } : { publicHistory: [{ role: 'dm', content: 'You are at a bridge on the road to Greywater Mill.' }],
    incomingPlayerMessage: { playerid: 'a', content: 'We all leave for the mill.' },
    groupDiscussion: [{ playerid: 'b', content: 'Wait, I want to investigate the hoofprints here.' }],
    groupReadiness: { confirmed: true, members: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], proposal: null } } });
composeCheck(result, { available: false });
if (!result.transition || result.mapRequest !== null || result.npcMove !== null) throw new Error('Expected a consent proposal without immediate board changes');
console.log(JSON.stringify({ passed: true, model: 'gpt-6.2-sol', reasoning: 'medium', transition: result.transition.kind, narration: result.narration, noGameChanges: true }));
