import { describe, it, expect } from 'vitest';
import { publicMessage, safeNarration } from '../scripts/dm-loop-policy.mjs';

const event = (type = 'general', content = 'Hello') => ({ type: 'chat-message', message: { key: 'one', playerid: 'player', who: 'Hero', type, content } });
describe('DM public boundary', () => {
  it('recognizes the actual D&D 2024 Insight card without adding its modifier twice', () => {
    const result = publicMessage(event('advancedroll', 'Test Hero Insight Check 18 Details Skill Breakdown 1d20 17 Wisdom Bonus +1 Proficiency: +0 Total 18'));
    expect(result?.roll).toEqual({ skill: 'insight', total: 18 });
    expect(result?.content).toContain('total 18');
    expect(result?.playerid).toBe('player');
    expect(result?.key).toBe('one');
  });
  it('accepts a truncated breakdown when the card heading still contains the total', () => {
    expect(publicMessage(event('advancedroll', 'Hero Sleight of Hand Check 12 Details Skill Breakdown'))?.roll).toEqual({ skill: 'sleight_of_hand', total: 12 });
  });
  it('rejects conflicting totals, multiple cards and unrecognized cards', () => {
    expect(publicMessage(event('advancedroll', 'Hero Insight Check 18 Details Total 19'))).toBeNull();
    expect(publicMessage(event('advancedroll', 'Insight Check 18 Details Insight Check 20 Details'))).toBeNull();
    expect(publicMessage(event('advancedroll', 'Attack 18'))).toBeNull();
  });
  it('does not treat an ordinary typed card as a verified roll', () => {
    expect(publicMessage(event('general', 'Insight Check 18 Details'))?.roll).toBeUndefined();
  });
  it('excludes private advanced roll types and targeted cards', () => {
    expect(publicMessage(event('advancedgmroll', 'Insight Check 18 Details'))).toBeNull();
    const privateCard = event('advancedroll', 'Insight Check 18 Details');
    Object.assign(privateCard.message, { target: 'gm' });
    expect(publicMessage(privateCard)).toBeNull();
  });
  it('excludes whispers and private rolls before model input', () => {
    expect(publicMessage(event('whisper'))).toBeNull();
    expect(publicMessage(event('gmrollresult'))).toBeNull();
  });
  it('ignores API output and commands', () => {
    const output = event();
    output.message.playerid = 'API';
    expect(publicMessage(output)).toBeNull();
    expect(publicMessage(event('general', '!ai-relay {}'))).toBeNull();
  });
  it('accepts public messages and normalizes real rolls', () => {
    expect(publicMessage(event())?.content).toBe('Hello');
    expect(publicMessage(event('rollresult', '{"total":3}'))?.content).toBe('Roll20 dice result: 3');
    expect(publicMessage(event('rollresult', '{broken'))).toBeNull();
  });
  it('neutralizes active chat markup', () => {
    const text = safeNarration('<script>[[1d20]] @{secret}');
    expect(text).not.toContain('<script>');
    expect(text).not.toContain('[[');
    expect(text).not.toContain('@{');
  });
  it('renders emphasis and paragraph breaks without allowing arbitrary HTML', () => {
    expect(safeNarration('A **bold** clue.\n\n*Quiet.*')).toBe('A <strong>bold</strong> clue.<br><br><em>Quiet.</em>');
    expect(safeNarration('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(safeNarration('**<script>**')).toBe('<strong>&lt;script&gt;</strong>');
  });
});
