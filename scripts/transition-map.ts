import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync, renameSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { rtGet, rtUpdate } from '../src/bridge/roll20-rt.js';
import { relayCommand } from '../src/bridge/roll20.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { dataPath } from '../src/dataDir.js';
import { loadActiveScene, sceneFiles } from './active-scene.mjs';
import { saveMapRequest } from './dm-map-requests.mjs';
import { bindTransitionParty, transitionMap, copiedPlayerProps, activateTransition } from './scene-transition.mjs';
import { approvalStillValid } from './group-consent.mjs';
import { verifyWalls, wallsFor } from './map-visibility.mjs';

const timer = setTimeout(() => process.exit(2), 180000);
let stage = 'preflight';
let lock: number | undefined;
let lockPath = '';
// Set once a preparation has saved its journal: from then on Roll20 may have changed, so a failure
// needs inspection. Before it, nothing was written anywhere and the loop may simply try again.
let journalled = false;
let command: any;
try {
  let input = '';
  for await (const chunk of process.stdin) { input += chunk; if (input.length > 100000) throw new Error(); }
  command = JSON.parse(input);
  if (!['prepare', 'activate'].includes(command.operation) || typeof command.eventKey !== 'string' || command.eventKey.length > 200) throw new Error();
  const checkPermission = () => {
    if (getActiveCampaign().roll20CampaignId !== '22248465') throw new Error();
    const memory = JSON.parse(readFileSync('data/dm-poc/memory.json', 'utf8'));
    const session = memory.session;
    if (command.catchUp) {
      if (session.group.pending || session.inFlight || session.inbox.length || Object.keys(memory.checks.pending).length ||
        session.lastGroupTransition?.id !== command.approval.id || session.lastGroupTransition?.destination !== command.approval.destination) throw new Error();
    } else {
      const committed = command.operation === 'activate' && JSON.stringify(session.inFlight?.committedApproval) === JSON.stringify(command.approval);
      if ((!committed && !approvalStillValid(session.group, command.approval, memory.checks, session.inbox.length)) || session.inFlight?.message.key !== command.eventKey) throw new Error();
    }
    if (!session.group.confirmed) throw new Error();
    return session.group.members;
  };
  let members = checkPermission();
  let bundleId = command.bundleId;
  if (command.operation === 'prepare') bundleId = 'auto-' + createHash('sha256').update(command.eventKey).update(JSON.stringify(command.request)).digest('hex').slice(0, 16);
  const files = sceneFiles(bundleId);
  const folder = resolve('data/scene-transitions'); mkdirSync(folder, { recursive: true });
  const journalPath = join(folder, `${bundleId}.json`);
  lockPath = join(folder, `${bundleId}.lock`); lock = openSync(lockPath, 'wx');
  let journal: any = existsSync(journalPath) ? JSON.parse(readFileSync(journalPath, 'utf8')) : {};
  const save = async (value: any) => { writeFileSync(journalPath + '.tmp', JSON.stringify(value, null, 2)); renameSync(journalPath + '.tmp', journalPath); };
  if (journal.eventKey && journal.eventKey !== command.eventKey) throw new Error();

  if (command.operation === 'prepare') {
    const source = loadActiveScene();
    const campaign = await rtGet<any>('campaign');
    const tokens = await rtGet<any>(`graphics/page/${source.publication.pageId}`);
    const characters = await rtGet<any>('characters');
    const party = bindTransitionParty(members, source.publication, campaign, tokens, characters ?? {});
    const { map, bindings } = transitionMap(command.request, command.approval, party);
    if (!journal.prepared) {
      stage = 'artwork-login check';
      const credential = JSON.parse(readFileSync(dataPath('roll20-upload-cache.json'), 'utf8'));
      if (!credential.cookies || !Object.keys(credential.cookies).length || !Number.isFinite(credential.harvestedAt) || Date.now() - credential.harvestedAt >= 8 * 60 * 60_000) throw new Error();
      stage = 'local map preparation';
      // The adventure's map look, from the DM loop's memory (see applyLook in dm-map-requests.mjs).
      const look = process.env.DM_MAP_LOOK?.trim() || JSON.parse(readFileSync('data/dm-poc/memory.json', 'utf8')).look;
      const proposal = await saveMapRequest({ layout: map }, command.eventKey, resolve('outputs/dm-map-proposals'), [], { look });
      mkdirSync(files.bundle, { recursive: true });
      for (const filename of readdirSync(proposal.folder)) copyFileSync(join(proposal.folder, filename), join(files.bundle, filename));
      journal = { eventKey: command.eventKey, approval: command.approval, members, sourceBundleId: source.bundleId,
        sourcePageId: source.publication.pageId, bundleId, bindings, prepared: false };
      journalled = true;
      await save(journal);
      stage = 'map publication';
      await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/publish-greywater-map.ts', '--adventure', bundleId, '--publish'],
        { windowsHide: true, timeout: 130000, maxBuffer: 128000 });
      const publication = JSON.parse(readFileSync(files.publicationFile, 'utf8'));
      if (!publication.verified || publication.pending) throw new Error();
      journal.prepared = true; journal.pageId = publication.pageId; await save(journal);
    }
    console.log(JSON.stringify({ ok: true, prepared: true, bundleId, pageId: journal.pageId, sourcePageId: journal.sourcePageId }));
  } else {
    if (!journal.prepared || JSON.stringify(journal.approval) !== JSON.stringify(command.approval)) throw new Error();
    const publication = JSON.parse(readFileSync(files.publicationFile, 'utf8'));
    const map = JSON.parse(readFileSync(join(files.bundle, 'map-source.json'), 'utf8'));
    const sourceFiles = sceneFiles(journal.sourceBundleId);
    const sourcePub = JSON.parse(readFileSync(sourceFiles.publicationFile, 'utf8'));
    const expected: Record<string, any> = {};
    const assertPermission = async () => {
      members = checkPermission();
      if (JSON.stringify(members.map((m: any) => m.id)) !== JSON.stringify(journal.members.map((m: any) => m.id))) throw new Error();
      const campaign = await rtGet<any>('campaign');
      if (campaign.playerpageid !== journal.sourcePageId) throw new Error();
    };
    const verifyActive = async () => {
      const campaign = await rtGet<any>('campaign');
      if (campaign.playerpageid !== publication.pageId) throw new Error();
      if (JSON.parse(readFileSync('data/dm-poc/active-scene.json', 'utf8')).bundleId !== bundleId) throw new Error();
    };
    stage = 'destination activation';
    await activateTransition({ journal, save, bindings: journal.bindings, publication, adapter: {
      assertPermission, verifyActive,
      configure: async () => {
        await relayCommand({ action: 'setPageProps', pageId: publication.pageId, dynamic_lighting_enabled: true, daylight_mode_enabled: true, lightupdatedrop: false, lightrestrictmove: true, explorer_mode: 'off', __forceMod: true });
        await rtUpdate(`pages/${publication.pageId}`, { daylightModeOpacity: 1 });
      },
      copyPlayer: async (binding: any) => {
        const campaign = await rtGet<any>('campaign');
        const sourceTokens = await rtGet<any>(`graphics/page/${journal.sourcePageId}`);
        const characters = await rtGet<any>('characters');
        const current = bindTransitionParty(members, sourcePub, campaign, sourceTokens, characters ?? {});
        if (!current.some((b: any) => b.playerId === binding.playerId && b.tokenId === binding.tokenId && b.characterId === binding.characterId)) throw new Error();
        expected[binding.spawnId] = copiedPlayerProps(sourceTokens[binding.tokenId]);
        await relayCommand({ action: 'setTokenProps', tokenId: publication.stagedTokens[binding.spawnId], props: expected[binding.spawnId], __forceMod: true });
      },
      revealNpcs: async () => {
        for (const spawn of map.spawns.filter((s: any) => s.side === 'npc')) {
          await relayCommand({ action: 'setTokenProps', tokenId: publication.stagedTokens[spawn.id], props: { layer: 'objects', name: spawn.id.replaceAll('-', ' '), showname: true, showplayers_name: true }, __forceMod: true });
        }
      },
      verifyPrepared: async () => {
        const tokens = await rtGet<any>(`graphics/page/${publication.pageId}`);
        for (const binding of journal.bindings) {
          const actual = tokens[publication.stagedTokens[binding.spawnId]];
          const props = expected[binding.spawnId];
          if (!actual || Object.entries(props).some(([key, value]) => (actual[key] ?? (value === false || value === 0 || value === '' || value === 'transparent' ? value : undefined)) !== value)) throw new Error();
          const spawn = map.spawns.find((s: any) => s.id === binding.spawnId);
          if (actual.left !== spawn.x * 70 + 35 || actual.top !== spawn.y * 70 + 35) throw new Error();
        }
        const page = await rtGet<any>(`pages/${publication.pageId}`);
        if (!page.dynamic_lighting_enabled || !page.daylight_mode_enabled || page.daylightModeOpacity !== 1) throw new Error();
        verifyWalls(await relayCommand({ action: 'getWalls', pageId: publication.pageId, includePoints: true }), publication.wallIds, wallsFor(map, publication));
      },
      saveRegistry: async () => {
        const path = 'data/dm-poc/active-scene.json';
        writeFileSync(path + '.tmp', JSON.stringify({ bundleId, pageId: publication.pageId, previousBundleId: journal.sourceBundleId }, null, 2)); renameSync(path + '.tmp', path);
      },
      switchPage: async () => {
        const campaign = await rtGet<any>('campaign');
        let overrides = campaign.playerspecificpages;
        const wasString = typeof overrides === 'string'; if (wasString) overrides = JSON.parse(overrides);
        const patch: any = { playerpageid: publication.pageId };
        if (overrides && typeof overrides === 'object') {
          for (const member of members) if (overrides[member.id]) overrides[member.id] = publication.pageId;
          patch.playerspecificpages = wasString ? JSON.stringify(overrides) : overrides;
        }
        await rtUpdate('campaign', patch);
      },
    } });
    console.log(JSON.stringify({ ok: true, verified: true, pageId: publication.pageId, bundleId, playerViewTestRequired: true }));
  }
} catch (error) {
  // Our own validation messages say what was wrong (a layout without a spawn per party member, a
  // split party, combat still running...). Bare checks carry none. Neither holds credentials.
  const detail = error instanceof Error && error.message ? `: ${error.message.slice(0, 200)}` : '';
  const safeToRetry = command?.operation === 'prepare' && !journalled;
  if (safeToRetry && command?.request) {
    try {
      mkdirSync('data/scene-transitions', { recursive: true });
      writeFileSync('data/scene-transitions/rejected-latest.json', JSON.stringify({ at: new Date().toISOString(), stage, error: detail.slice(2) || null, eventKey: command.eventKey, approval: command.approval, request: command.request }, null, 2));
    } catch { /* The report below still goes out. */ }
  }
  console.log(JSON.stringify({ ok: false, safeToRetry, reason: safeToRetry
    ? `The next map was not prepared (${stage}${detail}). Nothing changed in Roll20; resume to try again.`
    : `Stopped during ${stage}${detail}. Current game state must be checked before retrying. Refresh the artwork login if its check failed.` }));
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
}
process.exit(process.exitCode ?? 0);
