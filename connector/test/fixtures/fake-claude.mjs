#!/usr/bin/env node
// Stands in for `claude -p` in tests: connects to the Legwork tools it was given in --mcp-config (HTTP on
// 127.0.0.1 with a token, the way Claude Code does), answers from from_here and calls reply_in_game, then
// prints Claude Code's JSON result. FAKE_CLAUDE_NO_TOOLS=1 acts like a run that never reached the tools.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import fs from 'fs';
const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1];
const cfg = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.legwork;
if (process.env.FAKE_CLAUDE_LOG) fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, cfg, nested: process.env.CLAUDECODE || null }));
if (process.env.FAKE_CLAUDE_NO_TOOLS) {
  console.log(JSON.stringify({ type: 'result', is_error: false, result: "The Legwork tools aren't available in this session." }));
  process.exit(0);
}
const client = new Client({ name: 'claude-code', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers: cfg.headers } }));
const here = await client.callTool({ name: 'from_here', arguments: {} });
const where = JSON.parse(here.content[0].text).startingPoint?.openWith || 'somewhere';
const qt = Number((/question_time (\d+)/.exec(prompt) || [])[1]);
if (qt) await client.callTool({ name: 'reply_in_game', arguments: { text: `From where you are: ${where}`, question_time: qt } });
await client.close();
console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Replied.' }));
