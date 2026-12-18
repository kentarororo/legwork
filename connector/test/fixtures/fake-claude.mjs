#!/usr/bin/env node
// Stands in for `claude -p` in tests: starts the Legwork connector it was given in --mcp-config, the way
// Claude Code would, answers from from_here and calls reply_in_game, then prints Claude Code's JSON result.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'fs';
const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1];
const cfg = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.legwork;
if (process.env.FAKE_CLAUDE_LOG) fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, cfg, nested: process.env.CLAUDECODE || null }));
const client = new Client({ name: 'claude-code', version: '1' });
await client.connect(new StdioClientTransport({ command: cfg.command, args: cfg.args, env: { ...process.env, ...cfg.env } }));
const here = await client.callTool({ name: 'from_here', arguments: {} });
const where = JSON.parse(here.content[0].text).startingPoint?.openWith || 'somewhere';
const qt = Number((/question_time (\d+)/.exec(prompt) || [])[1]);
if (qt) await client.callTool({ name: 'reply_in_game', arguments: { text: `From where you are: ${where}`, question_time: qt } });
await client.close();
console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Replied.' }));
