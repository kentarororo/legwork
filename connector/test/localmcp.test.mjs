import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startLocalMcp, mcpConfigFor } from '../src/localmcp.mjs';

const tools = new Map([['get_character', { cfg: { title: 'Get character', description: 'x', inputSchema: { character: z.string().optional() } },
  handler: async ({ character }) => ({ content: [{ type: 'text', text: `level 54 ${character || 'Hunter-Realm'}` }] }) }]]);
const connect = async (cfg) => {
  const c = new Client({ name: 'claude-code', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers: cfg.headers } }));
  return c;
};

test('Claude Code reaches the running connector\'s tools over 127.0.0.1, one token per run, calls counted', async () => {
  const ep = await startLocalMcp({ tools, version: '0.14.0' });
  try {
    assert.match(ep.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    const run = ep.newRun();
    const cfg = mcpConfigFor(run).mcpServers.legwork;
    assert.equal(cfg.type, 'http');
    const c = await connect(cfg);
    const list = await c.listTools();
    assert.deepEqual(list.tools.map(t => t.name), ['get_character']);
    const r = await c.callTool({ name: 'get_character', arguments: { character: 'Paladin-Realm' } });
    assert.equal(r.content[0].text, 'level 54 Paladin-Realm');
    assert.equal(run.calls(), 1, 'tool calls are counted per run');
    await c.close();
    run.end();
    await assert.rejects(connect(cfg), 'an ended run\'s token is refused');
    await assert.rejects(connect({ url: ep.url, headers: { Authorization: 'Bearer nope' } }), 'a wrong token is refused');
    const other = ep.newRun();
    assert.equal(other.calls(), 0, 'each run counts its own calls');
    other.end();
  } finally { await ep.close(); }
});
