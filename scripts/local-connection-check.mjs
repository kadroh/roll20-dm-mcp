import 'dotenv/config';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const client = new Client({ name: 'local-connection-check', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(new URL('http://127.0.0.1:39200/mcp'), {
  requestInit: { headers: { Authorization: `Bearer ${process.env.ROLL20_MCP_TOKEN}` } },
});
try {
  await client.connect(transport);
  const tools = await client.listTools();
  if (process.argv.includes('--skills')) {
    console.log('SKILLS', JSON.stringify(await client.callTool({ name: 'get_sheet_item', arguments: {
      charSheetId: '-P7BorS4KSdCoCtRiTse', names: ['investigation', 'investigation_base', 'investigation_bonus', 'investigation_prof', 'investigation_type', 'intelligence_mod', 'pb', 'perception', 'perception_base', 'perception_bonus', 'perception_prof'],
    } })));
  }
  if (process.argv.includes('--move-test')) {
    const tokenId = '-P7Br_fAuAxxLz8Dh4dK';
    const readPosition = async () => {
      const result = await client.callTool({ name: 'get_token', arguments: { tokenId } });
      if (result.isError) throw new Error('Token read failed');
      const token = JSON.parse(result.content.find(item => item.type === 'text').text);
      if (token.name !== 'Test Hero' || !Number.isFinite(token.left) || !Number.isFinite(token.top)) {
        throw new Error('Unexpected token or invalid coordinates');
      }
      return { left: token.left, top: token.top };
    };
    const original = await readPosition();
    const destination = { left: original.left + 70, top: original.top };
    console.log('POSITION_BEFORE', JSON.stringify(original));
    try {
      const moved = await client.callTool({ name: 'set_token_props', arguments: { tokenId, ...destination } });
      const actual = await readPosition();
      console.log('POSITION_MOVED', JSON.stringify(actual));
      if (moved.isError || actual.left !== destination.left || actual.top !== destination.top) {
        throw new Error('Movement did not verify');
      }
      await new Promise(resolve => setTimeout(resolve, 3000));
    } finally {
      const restored = await client.callTool({ name: 'set_token_props', arguments: { tokenId, ...original } });
      const actual = await readPosition();
      console.log('POSITION_RESTORED', JSON.stringify(actual));
      if (restored.isError || actual.left !== original.left || actual.top !== original.top) {
        throw new Error('Position restoration needs attention');
      }
    }
  }
  if (process.argv.includes('--hp-read')) {
    console.log('HP_READBACK', JSON.stringify(await client.callTool({ name: 'get_sheet_item', arguments: {
      charSheetId: '-P7BorS4KSdCoCtRiTse', names: ['hp', 'hp_current', 'hp_max'],
    } })));
  }
  if (process.argv.includes('--hp-test')) {
    const target = { charSheetId: '-P7BorS4KSdCoCtRiTse' };
    const readHp = async () => {
      const result = await client.callTool({ name: 'get_sheet_item', arguments: { ...target, names: ['hp_current'] } });
      if (result.isError) throw new Error('HP read failed');
      const data = JSON.parse(result.content.find(item => item.type === 'text').text);
      const value = data.values.hp_current;
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('HP is not numeric');
      return value;
    };
    const original = await readHp();
    const testValue = original > 1 ? original - 1 : original + 1;
    console.log('HP_BEFORE', original);
    try {
      const changed = await client.callTool({ name: 'set_sheet_item', arguments: { ...target, attributes: { hp_current: testValue } } });
      console.log('HP_WRITE', JSON.stringify(changed));
      const observed = await readHp();
      console.log('HP_OBSERVED', observed);
      if (changed.isError || observed !== testValue) throw new Error('HP change did not verify');
    } finally {
      const restored = await client.callTool({ name: 'set_sheet_item', arguments: { ...target, attributes: { hp_current: original } } });
      console.log('HP_RESTORE', JSON.stringify(restored));
      console.log('HP_RESTORED', await readHp());
      if (restored.isError || await readHp() !== original) throw new Error('HP restoration needs attention');
    }
  }
  if (process.argv.includes('--sheet')) {
    console.log('SHEET_SUMMARY', JSON.stringify(await client.callTool({ name: 'get_sheet_summary', arguments: {} })));
    console.log('HP', JSON.stringify(await client.callTool({ name: 'get_sheet_item', arguments: { characterName: 'Test Hero', names: ['hp', 'ac'] } })));
  }
  if (process.argv.includes('--characters')) {
    console.log('CHARACTERS', JSON.stringify(await client.callTool({ name: 'list_characters', arguments: {} })));
  }
  if (process.argv.includes('--read-chat')) {
    console.log('CHAT', JSON.stringify(await client.callTool({ name: 'get_recent_chat', arguments: { limit: 5 } })));
  }
  if (process.argv.includes('--chat-test')) {
    console.log('NARRATION', JSON.stringify(await client.callTool({ name: 'send_narration', arguments: {
      text: 'Connection test: your AI DM bridge is online. This is a setup check, not the start of the adventure.',
      speakAs: 'AI DM Test', style: 'narration',
    } })));
    console.log('DICE', JSON.stringify(await client.callTool({ name: 'roll_dice', arguments: {
      rolls: [{ label: 'Connection test', formula: '1d20' }], speakAs: 'AI DM Test',
    } })));
  }
  console.log('STATUS', JSON.stringify(await client.callTool({ name: 'transport_status', arguments: {} })));
  console.log('TOKENS', JSON.stringify(await client.callTool({ name: 'list_tokens', arguments: {} })));
  console.log('STATUS_AFTER', JSON.stringify(await client.callTool({ name: 'transport_status', arguments: {} })));
} finally {
  await client.close();
}
