import { randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import { FeatureSettingsStore } from './feature-settings.js';
import { projectStorage } from './project-memory.js';
import { retryReaderLabels } from './retry-client.js';
import { retryAccess, retryLookup, retryTool } from './retry-mcp.js';

const protocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const maxBody = 64 * 1024;
const idleMs = 15 * 60_000;
type Session = { labels: string[]; version: string; used: number; ready: boolean };
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const validId = (value: unknown) => typeof value === 'string' || Number.isSafeInteger(value);

function send(res: ServerResponse, status: number, value?: unknown) {
  if (value !== undefined) res.setHeader('Content-Type', 'application/json');
  res.writeHead(status);
  res.end(value === undefined ? undefined : JSON.stringify(value));
}

function error(res: ServerResponse, status: number, id: unknown, code: number, message: string) {
  send(res, status, { jsonrpc: '2.0', id: validId(id) ? id : null, error: { code, message } });
}

// A separate transport for a single project. No orchestrator, global memory,
// activity journal, command execution, session writes or client profile access.
export async function startRetryHttp(directory: string, token: string | undefined, clock = () => performance.now()) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/u.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) {
    throw new TypeError('Set SHADOW_BRAIN_MCP_TOKEN to 32 random bytes encoded as base64url.');
  }
  const expected = Buffer.from('Bearer ' + token);
  const { root, projectId, settingsPath } = projectStorage(directory);
  const original = lstatSync(root, { bigint: true });
  const settings = new FeatureSettingsStore({ filePath: settingsPath });
  const sessions = new Map<string, Session>();
  let host: string;

  function permissions(session: Session) {
    try {
      const current = lstatSync(root, { bigint: true });
      if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== original.dev ||
          current.ino !== original.ino || realpathSync.native(root) !== root) return;
      const store = projectStorage(root);
      if (store.projectId === projectId) return retryAccess(store, session.labels, settings);
    } catch { /* Unavailable project controls deny access. */ }
  }

  function dispatch(res: ServerResponse, value: unknown, sid?: string, version?: string) {
    if (!object(value) || value.jsonrpc !== '2.0' || typeof value.method !== 'string' ||
        (value.id !== undefined && !validId(value.id)) ||
        (value.params !== undefined && !object(value.params))) {
      return error(res, 400, null, -32600, 'Invalid request.');
    }
    const { method, id } = value;
    const params = object(value.params) ? value.params : {};
    const reply = (result: unknown) => send(res, 200, { jsonrpc: '2.0', id, result });
    const reject = (code: number, message: string) => error(res, 200, id, code, message);
    if (method === 'server/discover') return error(res, 404, id, -32601, 'Method not found.');
    if (method === 'initialize' && id !== undefined) {
      if (sid !== undefined) return send(res, 400);
      const info = params.clientInfo;
      if (!object(info) || typeof info.name !== 'string' || typeof info.version !== 'string' || !info.version.trim() ||
          !object(params.capabilities) || typeof params.protocolVersion !== 'string' || !params.protocolVersion.trim()) {
        return reject(-32602, 'Supply a protocol version, capabilities and named client with version.');
      }
      const labels = retryReaderLabels(info.name);
      if (!labels.length) return reject(-32602, 'A named client is required.');
      if (sessions.size >= 16) return send(res, 429);
      const key = randomBytes(24).toString('base64url');
      const protocolVersion = protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols[0];
      sessions.set(key, { labels, version: protocolVersion, used: clock(), ready: false });
      res.setHeader('Mcp-Session-Id', key);
      return reply({ protocolVersion, capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'shadow-brain-retry', version: '7.31.0-rc.1' } });
    }
    const session = sid === undefined ? undefined : sessions.get(sid);
    if (!session || clock() - session.used >= idleMs) {
      if (sid !== undefined) sessions.delete(sid);
      return send(res, sid === undefined ? 400 : 404);
    }
    if (version !== undefined && session.version !== version) return send(res, 400);
    session.used = clock();
    if (id === undefined) {
      if (method === 'notifications/initialized') session.ready = true;
      return send(res, 202);
    }
    if (method === 'ping') return reply({});
    if (!session.ready) return reject(-32002, 'Send notifications/initialized first.');
    if (method !== 'tools/list' && method !== 'tools/call') return reject(-32601, 'Method not found.');
    const access = permissions(session);
    if (method === 'tools/list') return reply({ tools: access ? [{ ...retryTool, annotations: {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    } }] : [] });
    if (!access || params.name !== retryTool.name) return reject(-32601, 'Tool unavailable.');
    if (!object(params.arguments) || Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key))) {
      return reject(-32602, 'Supply only the task ID.');
    }
    try {
      const result = retryLookup(access, params.arguments);
      return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result });
    } catch (cause) {
      return cause instanceof TypeError ? reject(-32602, 'Supply only a lowercase task ID.')
        : reject(-32603, 'The retry summary could not be read.');
    }
  }

  async function receive(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const h = req.headers;
    if (['host', 'origin', 'authorization', 'mcp-session-id', 'mcp-protocol-version'].some(name =>
      (req.headersDistinct[name]?.length ?? 0) > 1)) return send(res, 400);
    if (h.host !== host || (h.origin !== undefined && h.origin !== 'http://' + host) ||
        h['sec-fetch-site'] === 'cross-site') return send(res, 403);
    const supplied = Buffer.from(h.authorization ?? '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="local-retry"');
      return send(res, 401);
    }
    if (req.url !== '/mcp') return send(res, 404);
    const sid = h['mcp-session-id'], version = h['mcp-protocol-version'];
    if (Array.isArray(sid) || Array.isArray(version)) return send(res, 400);
    const now = clock();
    for (const [id, entry] of sessions) if (now - entry.used >= idleMs) sessions.delete(id);
    if (req.method === 'DELETE') return send(res, sid && sessions.delete(sid) ? 204 : 404);
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, DELETE');
      return send(res, 405);
    }
    if (!/^application\/json(?:\s*;|$)/i.test(h['content-type'] ?? '') || h['content-encoding'] !== undefined) {
      return send(res, 415);
    }
    const oversized = () => { res.setHeader('Connection', 'close'); send(res, 413); };
    // Drain modest overflows without buffering them. Closing a Windows socket
    // while the client is still writing can discard the 413 response.
    if (Number(h['content-length']) > 2 * maxBody) return oversized();
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      length += chunk.length;
      if (length > 2 * maxBody) return oversized();
      if (length <= maxBody) chunks.push(chunk);
    }
    if (length > maxBody) return oversized();
    let value: unknown;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { return error(res, 400, null, -32700, 'Invalid JSON.'); }
    dispatch(res, value, sid, version);
  }

  const server = createServer({ headersTimeout: 5000, requestTimeout: 15000, keepAliveTimeout: 4000, maxHeaderSize: 16384 },
    (req, res) => { receive(req, res).catch(() => res.headersSent ? res.destroy() : send(res, 500)); });
  server.maxConnections = 32;
  server.on('checkContinue', (_req, res) => send(res, 417));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('Could not bind local retry server.'));
      host = '127.0.0.1:' + address.port;
      resolve();
    });
  });
  return { url: 'http://' + host! + '/mcp', close: () => new Promise<void>(resolve => {
    sessions.clear();
    server.close(() => resolve());
    server.closeAllConnections();
  }) };
}
