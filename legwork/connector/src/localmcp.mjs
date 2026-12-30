// Legwork's tools over HTTP on 127.0.0.1, for the Claude Code run that answers a question typed in game.
//
// Claude Code used to start a second copy of the connector over stdio. That needs a real Node binary,
// and inside Claude desktop the connector runs on the app's own built-in Node: process.execPath is
// the app itself, so the second copy never started and Claude Code answered with no tools (issue #2).
// Now Claude Code connects back to the connector that is already running. Each run gets its own token,
// which stops working when the run ends, and the tool calls it makes are counted, so a run that never
// reached the tools is treated as a failure, not as an answer.
import http from 'node:http';
import crypto from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

const MAX_BODY = 1024 * 1024;

export async function startLocalMcp({ tools, instructions = '', version = '0', name = 'legwork' }) {
  const runs = new Map(); // token -> { calls }
  const srv = http.createServer(async (req, res) => {
    try {
      const run = runs.get(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
      if (!run) { res.writeHead(401).end(); return; }
      if (!String(req.url || '').startsWith('/mcp')) { res.writeHead(404).end(); return; }
      // Stateless: every request is a POST with its own server; there's no stream to resume.
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
      let body = '';
      for await (const c of req) { body += c; if (body.length > MAX_BODY) { res.writeHead(413).end(); return; } }
      let json; try { json = JSON.parse(body); } catch { res.writeHead(400).end(); return; }
      const m = new McpServer({ name, version }, { instructions });
      for (const [tool, { cfg, handler }] of tools) {
        m.registerTool(tool, cfg, async (args, extra) => { run.calls++; return handler(args, extra); });
      }
      const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { t.close().catch(() => {}); m.close().catch(() => {}); });
      await m.connect(t);
      await t.handleRequest(req, res, json);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500).end(String(e?.message || e)); else res.end();
    }
  });
  await new Promise((ok, bad) => { srv.once('error', bad); srv.listen(0, '127.0.0.1', ok); });
  srv.unref();
  const url = `http://127.0.0.1:${srv.address().port}/mcp`;
  return {
    url,
    // One Claude Code run: its own token, a count of the Legwork tools it called, and end() to revoke it.
    newRun() {
      const token = crypto.randomBytes(24).toString('hex');
      const run = { calls: 0 };
      runs.set(token, run);
      return { url, token, calls: () => run.calls, end: () => runs.delete(token) };
    },
    close: () => new Promise(r => srv.close(() => r())),
  };
}

// The --mcp-config Claude Code gets for one run.
export function mcpConfigFor(run) {
  return { mcpServers: { legwork: { type: 'http', url: run.url, headers: { Authorization: `Bearer ${run.token}` } } } };
}
