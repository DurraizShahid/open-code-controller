/**
 * ApiServer — Embedded REST API server for the Electron main process.
 *
 * Exposes all application state and operations (server, queue, templates,
 * variables, skills, tokens, VPN) via a consistent JSON REST API on a
 * dedicated port (default 4097).
 *
 * Usage:
 *   const { ApiServer } = require('./api-server');
 *   const api = new ApiServer({ opencodeManager, promptQueue, templateEngine, vpnManager, port });
 *   api.start();
 *   // ...
 *   api.stop();
 *
 * All endpoints use /api/ prefix and return JSON. Error responses follow
 * a consistent shape: { error: { code, message, details? } }.
 */

const http = require('http');
const { URL } = require('url');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Safely parse JSON body from an incoming request. */
function parseBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve(null);
      const raw = Buffer.concat(chunks).toString('utf-8');
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

/** Build a consistent success JSON response. */
function json(res, data, statusCode = 200) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(body);
}

/** Build a consistent error JSON response. */
function jsonError(res, code, message, statusCode = 400, details = null) {
  const body = { error: { code, message } };
  if (details !== null) body.error.details = details;
  json(res, body, statusCode);
}

/** Build a 404 error. */
function notFound(res, path) {
  jsonError(res, 'NOT_FOUND', `No endpoint matches ${path}`, 404);
}

/** Build a 405 error. */
function methodNotAllowed(res, method, path) {
  jsonError(res, 'METHOD_NOT_ALLOWED', `${method} ${path} is not supported`, 405);
}

/** Extract pathname and search params from a request URL. */
function parseUrl(req, base = 'http://localhost') {
  const parsed = new URL(req.url, base);
  return {
    pathname: parsed.pathname,
    searchParams: parsed.searchParams,
  };
}

// ---------------------------------------------------------------------------
// Route matching helpers
// ---------------------------------------------------------------------------

/**
 * Match a pathname against a pattern that may contain :param segments.
 * Returns null on mismatch, or an object of extracted params on match.
 *
 * Examples:
 *   matchPath('/api/templates/my-tmpl', '/api/templates/:name')
 *   → { name: 'my-tmpl' }
 *
 *   matchPath('/api/templates', '/api/templates/:name')
 *   → null
 */
function matchPath(pattern, pathname) {
  const patParts = pattern.split('/');
  const pathParts = pathname.split('/');
  if (patParts.length !== pathParts.length) return null;

  const params = {};
  for (let i = 0; i < patParts.length; i++) {
    if (patParts[i].startsWith(':')) {
      params[patParts[i].slice(1)] = pathParts[i];
    } else if (patParts[i] !== pathParts[i]) {
      return null;
    }
  }
  return params;
}

// ---------------------------------------------------------------------------
// SSE helper — lightweight event stream connection manager
// ---------------------------------------------------------------------------

class SSEConnection {
  constructor(res) {
    this.res = res;
    this.id = 0;
  }

  send(event, data) {
    this.id++;
    this.res.write(`id: ${this.id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  close() {
    this.res.end();
  }
}

// ---------------------------------------------------------------------------
// ApiServer
// ---------------------------------------------------------------------------

class ApiServer {
  /**
   * @param {object} deps
   * @param {import('./opencode-manager').OpenCodeManager}   deps.opencodeManager
   * @param {import('./queue').PromptQueue}                   deps.promptQueue
   * @param {import('./template-engine').TemplateEngine}       deps.templateEngine
   * @param {import('./vpn-manager').VpnManager|null}         deps.vpnManager
   * @param {number} [deps.port=4097]
   */
  constructor(deps = {}) {
    this.opencodeManager = deps.opencodeManager;
    this.promptQueue = deps.promptQueue;
    this.templateEngine = deps.templateEngine;
    this.vpnManager = deps.vpnManager || null;
    this.port = deps.port || 4097;

    this._server = null;
    this._sseClients = new Set();

    // Bind route handlers once.
    this._handleRequest = this._handleRequest.bind(this);

    // -----------------------------------------------------------------------
    // Route table: [pattern, method, handler]
    // Patterns may contain :param segments.  Longer patterns are matched first.
    // -----------------------------------------------------------------------
    this._routes = [
      // ---- System ----
      ['/api',                     'GET',  this._handleApiInfo],
      ['/api/health',              'GET',  this._handleHealth],
      ['/api/events',              'GET',  this._handleEvents],

      // ---- Server ----
      ['/api/server/status',       'GET',  this._handleServerStatus],
      ['/api/server/start',        'POST', this._handleServerStart],
      ['/api/server/stop',         'POST', this._handleServerStop],

      // ---- Queue ----
      ['/api/queue',               'GET',  this._handleQueueStatus],
      ['/api/queue/prompts',       'POST', this._handleQueueAddPrompts],
      ['/api/queue/prompts/:index','DELETE',this._handleQueueRemovePrompt],
      ['/api/queue/start',         'POST', this._handleQueueStart],
      ['/api/queue/pause',         'POST', this._handleQueuePause],
      ['/api/queue/stop',          'POST', this._handleQueueStop],
      ['/api/queue/clear',         'POST', this._handleQueueClear],
      ['/api/queue/events',        'GET',  this._handleQueueEvents],
      ['/api/queue/config',        'GET',  this._handleQueueGetConfig],
      ['/api/queue/config',        'PUT',  this._handleQueueSetConfig],

      // ---- Prompts (direct, bypass queue) ----
      ['/api/prompts',             'POST', this._handlePromptsSend],
      ['/api/prompts/batch',       'POST', this._handlePromptsBatch],
      ['/api/prompts/async',       'POST', this._handlePromptsAsync],
      ['/api/prompts/async/:index','GET',  this._handlePromptsAsyncResult],
      ['/api/prompts/:sessionId',  'GET',  this._handlePromptsResult],

      // ---- Templates ----
      ['/api/templates',           'GET',  this._handleTemplatesList],
      ['/api/templates',           'POST', this._handleTemplatesCreate],
      ['/api/templates/render',    'POST', this._handleTemplatesRender],
      ['/api/templates/extract-variables','POST', this._handleTemplatesExtract],
      ['/api/templates/:name',     'GET',  this._handleTemplatesGet],
      ['/api/templates/:name',     'PUT',  this._handleTemplatesUpdate],
      ['/api/templates/:name',     'DELETE',this._handleTemplatesDelete],

      // ---- Variables ----
      ['/api/variables',           'GET',  this._handleVariablesGet],
      ['/api/variables',           'POST', this._handleVariablesSet],
      ['/api/variables',           'DELETE',this._handleVariablesClear],

      // ---- Skills / Agents / Tools ----
      ['/api/skills',              'GET',  this._handleSkills],
      ['/api/agents',              'GET',  this._handleAgents],
      ['/api/tools',               'GET',  this._handleTools],

      // ---- Token / Quota ----
      ['/api/token/status',        'GET',  this._handleTokenStatus],
      ['/api/token/reset',         'POST', this._handleTokenReset],

      // ---- VPN ----
      ['/api/vpn/status',          'GET',  this._handleVpnStatus],
      ['/api/vpn/switch',          'POST', this._handleVpnSwitch],
      ['/api/vpn/disconnect',      'POST', this._handleVpnDisconnect],
      ['/api/vpn/reconnect',       'POST', this._handleVpnReconnect],
    ].sort((a, b) => b[0].split('/').length - a[0].split('/').length); // longer first
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  start() {
    return new Promise((resolve, reject) => {
      this._server = http.createServer(this._handleRequest);
      this._server.on('error', reject);
      this._server.listen(this.port, () => {
        console.log(`[ApiServer] REST API listening on http://localhost:${this.port}`);
        resolve();
      });
    });
  }

  stop() {
    // Close all SSE connections
    for (const client of this._sseClients) {
      client.close();
    }
    this._sseClients.clear();

    if (this._server) {
      this._server.close();
      this._server = null;
      console.log('[ApiServer] REST API stopped');
    }
  }

  isRunning() {
    return this._server !== null;
  }

  // -----------------------------------------------------------------------
  // Request router
  // -----------------------------------------------------------------------

  async _handleRequest(req, res) {
    // CORS preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400',
      });
      res.end();
      return;
    }

    const { pathname } = parseUrl(req);
    const method = req.method;

    // Try to match a route.
    for (const [pattern, routeMethod, handler] of this._routes) {
      if (method !== routeMethod) continue;
      const params = matchPath(pattern, pathname);
      if (params !== null) {
        // Attach parsed body for non-GET/HEAD
        const body = (method === 'GET' || method === 'HEAD') ? null : await parseBody(req);
        try {
          await handler.call(this, req, res, params, body);
        } catch (err) {
          console.error(`[ApiServer] Unhandled error on ${method} ${pathname}:`, err);
          jsonError(res, 'INTERNAL_ERROR', 'Internal server error', 500);
        }
        return;
      }
    }

    notFound(res, `${method} ${pathname}`);
  }

  // -----------------------------------------------------------------------
  // System endpoints
  // -----------------------------------------------------------------------

  _handleApiInfo(req, res) {
    json(res, {
      name: 'OpenCode Controller API',
      version: '1.0.0',
      port: this.port,
      opencodePort: this.opencodeManager?.port || 4096,
      endpoints: this._routes.map(r => ({
        path: r[0],
        method: r[1],
      })),
    });
  }

  _handleHealth(req, res) {
    const serverOk = this.opencodeManager?.isRunning || false;
    json(res, {
      status: serverOk ? 'healthy' : 'degraded',
      server: serverOk,
      api: true,
      uptime: process.uptime(),
    });
  }

  _handleEvents(req, res) {
    // SSE endpoint — keep connection open
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write('\n');

    const client = new SSEConnection(res);
    this._sseClients.add(client);

    // Remove on close
    req.on('close', () => {
      this._sseClients.delete(client);
    });

    // Heartbeat every 30s
    const heartbeat = setInterval(() => {
      try {
        client.send('heartbeat', { time: new Date().toISOString() });
      } catch {
        clearInterval(heartbeat);
      }
    }, 30000);

    req.on('close', () => clearInterval(heartbeat));

    // If queue has an on-update callback, pipe events to SSE
    if (this.promptQueue) {
      const originalNotify = this.promptQueue.notifyUpdate.bind(this.promptQueue);
      this.promptQueue.notifyUpdate = () => {
        try {
          const status = this.promptQueue.getStatus();
          client.send('queue.updated', status);
        } catch { /* ignore */ }
        originalNotify();
      };
    }
  }

  // -----------------------------------------------------------------------
  // Server endpoints
  // -----------------------------------------------------------------------

  _handleServerStatus(req, res) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    json(res, this.opencodeManager.getStatus());
  }

  async _handleServerStart(req, res, params, body) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    try {
      await this.opencodeManager.startServer(body || {});
      json(res, { success: true, status: this.opencodeManager.getStatus() });
    } catch (err) {
      jsonError(res, 'SERVER_START_FAILED', err.message, 500);
    }
  }

  async _handleServerStop(req, res) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    try {
      await this.opencodeManager.stopServer();
      json(res, { success: true });
    } catch (err) {
      jsonError(res, 'SERVER_STOP_FAILED', err.message, 500);
    }
  }

  // -----------------------------------------------------------------------
  // Queue endpoints
  // -----------------------------------------------------------------------

  _handleQueueStatus(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    json(res, this.promptQueue.getStatus());
  }

  async _handleQueueAddPrompts(req, res, params, body) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    if (!body || !body.prompts || !Array.isArray(body.prompts)) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a "prompts" array', 422);
    }
    // Validate each prompt
    for (let i = 0; i < body.prompts.length; i++) {
      const p = body.prompts[i];
      if (!p || typeof p.text !== 'string' || p.text.trim().length === 0) {
        return jsonError(res, 'VALIDATION_ERROR',
          `Prompt at index ${i} is invalid: must have a non-empty "text" field`, 422);
      }
    }
    this.promptQueue.addPrompts(body.prompts);
    json(res, {
      success: true,
      added: body.prompts.length,
      queueLength: this.promptQueue.getLength(),
    }, 201);
  }

  async _handleQueueRemovePrompt(req, res, params) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    const index = parseInt(params.index, 10);
    if (isNaN(index) || index < 0) {
      return jsonError(res, 'VALIDATION_ERROR', 'Index must be a non-negative integer', 422);
    }
    try {
      this.promptQueue.remove(index);
      json(res, { success: true });
    } catch (err) {
      jsonError(res, 'REMOVE_FAILED', err.message, 400);
    }
  }

  async _handleQueueStart(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    try {
      await this.promptQueue.start();
      json(res, { success: true, status: this.promptQueue.getStatus() });
    } catch (err) {
      jsonError(res, 'QUEUE_START_FAILED', err.message, 500);
    }
  }

  async _handleQueuePause(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    this.promptQueue.pause();
    json(res, { success: true, status: this.promptQueue.getStatus() });
  }

  async _handleQueueStop(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    this.promptQueue.stop();
    json(res, { success: true, status: this.promptQueue.getStatus() });
  }

  async _handleQueueClear(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    this.promptQueue.clear();
    json(res, { success: true });
  }

  _handleQueueEvents(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    json(res, { events: this.promptQueue.currentSessionEvents || [] });
  }

  _handleQueueGetConfig(req, res) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    json(res, this.promptQueue.getDefaultConfig());
  }

  async _handleQueueSetConfig(req, res, params, body) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    if (!body || typeof body !== 'object') {
      return jsonError(res, 'VALIDATION_ERROR', 'Request body is required', 422);
    }
    this.promptQueue.setDefaultConfig(body);
    json(res, { success: true, config: this.promptQueue.getDefaultConfig() });
  }

  // -----------------------------------------------------------------------
  // Prompts (direct, bypass queue)
  // -----------------------------------------------------------------------

  async _handlePromptsSend(req, res, params, body) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    if (!body || typeof body.text !== 'string' || body.text.trim().length === 0) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a non-empty "text" field', 422);
    }

    try {
      // Create a single-item queue entry and execute immediately
      const singlePrompt = {
        text: body.text,
        agent: body.agent || null,
        model: body.model || null,
        tools: body.tools || null,
        skillRefs: body.skillRefs || null,
        retries: body.retries ?? 2,
      };

      // Add to queue temporarily, execute, then remove
      this.promptQueue.addPrompts([singlePrompt]);
      const idx = this.promptQueue.getLength() - 1;

      // Temporarily set currentIndex to this prompt and execute
      const savedIndex = this.promptQueue.currentIndex;
      this.promptQueue.currentIndex = idx;

      // Run the single prompt
      const result = await this.promptQueue.executePrompt(singlePrompt);

      // Restore and clean up
      this.promptQueue.currentIndex = savedIndex;
      this.promptQueue.remove(idx);

      if (result.status === 'completed') {
        json(res, { success: true, result });
      } else {
        jsonError(res, 'PROMPT_FAILED', result.error || 'Prompt execution failed', 500, result);
      }
    } catch (err) {
      jsonError(res, 'PROMPT_EXECUTION_ERROR', err.message, 500);
    }
  }

  async _handlePromptsBatch(req, res, params, body) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    if (!body || !body.prompts || !Array.isArray(body.prompts)) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a "prompts" array', 422);
    }

    const results = [];
    const errors = [];

    for (let i = 0; i < body.prompts.length; i++) {
      const p = body.prompts[i];
      if (!p || typeof p.text !== 'string' || p.text.trim().length === 0) {
        errors.push({ index: i, error: 'Invalid prompt: text field required' });
        continue;
      }
      try {
        const singlePrompt = {
          text: p.text,
          agent: p.agent || body.agent || null,
          model: p.model || body.model || null,
          tools: p.tools || body.tools || null,
          skillRefs: p.skillRefs || body.skillRefs || null,
          retries: p.retries ?? 2,
        };
        this.promptQueue.addPrompts([singlePrompt]);
        const idx = this.promptQueue.getLength() - 1;
        const savedIndex = this.promptQueue.currentIndex;
        this.promptQueue.currentIndex = idx;
        const result = await this.promptQueue.executePrompt(singlePrompt);
        this.promptQueue.currentIndex = savedIndex;
        this.promptQueue.remove(idx);
        results.push({ index: i, ...result });
      } catch (err) {
        errors.push({ index: i, error: err.message });
      }
    }

    json(res, {
      success: errors.length === 0,
      total: body.prompts.length,
      completed: results.length,
      failed: errors.length,
      results,
      errors: errors.length > 0 ? errors : undefined,
    });
  }

  async _handlePromptsResult(req, res, params) {
    // Results are stored in the queue results array; we look up by sessionId
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    const sessionId = params.sessionId;
    const allResults = this.promptQueue.results || [];
    const found = allResults.find(r => r.sessionId === sessionId);
    if (!found) {
      return jsonError(res, 'NOT_FOUND', `No result found for session ${sessionId}`, 404);
    }
    json(res, found);
  }

  async _handlePromptsAsync(req, res, params, body) {
    // Enqueue a prompt and return immediately — the queue processes it asynchronously.
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    if (!body || typeof body.text !== 'string' || body.text.trim().length === 0) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a non-empty "text" field', 422);
    }

    const promptEntry = {
      text: body.text,
      agent: body.agent || null,
      model: body.model || null,
      tools: body.tools || null,
      skillRefs: body.skillRefs || null,
      retries: body.retries ?? 2,
      directory: body.directory || null,
    };

    this.promptQueue.addPrompts([promptEntry]);
    const queueIndex = this.promptQueue.getLength() - 1;

    // Auto-start the queue if it's not already running
    if (!this.promptQueue.isRunning && !this.promptQueue.isPaused) {
      // Fire and forget — start processing in background
      this.promptQueue.start().catch((err) => {
        console.error('[ApiServer] Queue auto-start failed:', err.message);
      });
    }

    // Return immediately with the queue position for tracking
    json(res, {
      success: true,
      queueIndex,
      queueLength: this.promptQueue.getLength(),
      isRunning: this.promptQueue.isRunning,
    }, 201);
  }

  async _handlePromptsAsyncResult(req, res, params) {
    if (!this.promptQueue) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Queue not available', 503);
    }
    const index = parseInt(params.index, 10);
    if (isNaN(index) || index < 0) {
      return jsonError(res, 'VALIDATION_ERROR', 'Index must be a non-negative integer', 422);
    }

    const results = this.promptQueue.results || [];

    // If the prompt hasn't been processed yet, return the queue status
    if (index >= results.length) {
      // Check if it's queued or currently being processed
      if (index < this.promptQueue.getLength()) {
        const isCurrent = index === this.promptQueue.currentIndex;
        json(res, {
          status: isCurrent ? 'processing' : 'queued',
          queueIndex: index,
          currentIndex: this.promptQueue.currentIndex,
          queueLength: this.promptQueue.getLength(),
          isRunning: this.promptQueue.isRunning,
        });
        return;
      }
      return jsonError(res, 'NOT_FOUND', `No prompt at index ${index}`, 404);
    }

    const result = results[index];
    json(res, {
      status: result.status,
      queueIndex: index,
      sessionId: result.sessionId,
      error: result.error || null,
      completedAt: result.endTime || null,
    });
  }

  // -----------------------------------------------------------------------
  // Template endpoints
  // -----------------------------------------------------------------------

  _handleTemplatesList(req, res) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    json(res, { templates: this.templateEngine.listTemplates() });
  }

  async _handleTemplatesCreate(req, res, params, body) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    if (!body || !body.name || !body.template) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain "name" and "template" fields', 422);
    }
    if (this.templateEngine.getTemplate(body.name)) {
      return jsonError(res, 'CONFLICT', `Template "${body.name}" already exists`, 409);
    }
    this.templateEngine.saveTemplate(body.name, body.template, body.description || '');
    json(res, {
      success: true,
      template: this.templateEngine.getTemplate(body.name),
    }, 201);
  }

  async _handleTemplatesRender(req, res, params, body) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    if (!body || !body.template) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a "template" field', 422);
    }
    const overrides = body.variables || {};
    const rendered = this.templateEngine.render(body.template, overrides);
    json(res, { rendered, variables: { ...this.templateEngine.getAllVariables(), ...overrides } });
  }

  async _handleTemplatesExtract(req, res, params, body) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    if (!body || !body.template) {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a "template" field', 422);
    }
    const variables = this.templateEngine.extractVariables(body.template);
    json(res, { variables });
  }

  _handleTemplatesGet(req, res, params) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    const tmpl = this.templateEngine.getTemplate(params.name);
    if (!tmpl) {
      return jsonError(res, 'NOT_FOUND', `Template "${params.name}" not found`, 404);
    }
    json(res, { name: params.name, ...tmpl });
  }

  async _handleTemplatesUpdate(req, res, params, body) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    if (!this.templateEngine.getTemplate(params.name)) {
      return jsonError(res, 'NOT_FOUND', `Template "${params.name}" not found`, 404);
    }
    // Delete old and re-save with same name (PUT replaces entirely)
    this.templateEngine.deleteTemplate(params.name);
    this.templateEngine.saveTemplate(
      params.name,
      body.template,
      body.description || ''
    );
    json(res, {
      success: true,
      template: this.templateEngine.getTemplate(params.name),
    });
  }

  async _handleTemplatesDelete(req, res, params) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    const existed = this.templateEngine.deleteTemplate(params.name);
    if (!existed) {
      return jsonError(res, 'NOT_FOUND', `Template "${params.name}" not found`, 404);
    }
    json(res, { success: true });
  }

  // -----------------------------------------------------------------------
  // Variable endpoints
  // -----------------------------------------------------------------------

  _handleVariablesGet(req, res) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    json(res, { variables: this.templateEngine.getAllVariables() });
  }

  async _handleVariablesSet(req, res, params, body) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    if (!body || !body.variables || typeof body.variables !== 'object') {
      return jsonError(res, 'VALIDATION_ERROR', 'Body must contain a "variables" object', 422);
    }
    this.templateEngine.setVariables(body.variables);
    json(res, { success: true, variables: this.templateEngine.getAllVariables() });
  }

  async _handleVariablesClear(req, res) {
    if (!this.templateEngine) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'Template engine not available', 503);
    }
    this.templateEngine.clearVariables();
    json(res, { success: true });
  }

  // -----------------------------------------------------------------------
  // Skills / Agents / Tools endpoints
  // -----------------------------------------------------------------------

  async _handleSkills(req, res) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    try {
      const skills = await this.opencodeManager.listSkills();
      json(res, { skills });
    } catch (err) {
      jsonError(res, 'FETCH_FAILED', err.message, 500);
    }
  }

  async _handleAgents(req, res) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    try {
      const agents = await this.opencodeManager.listAgents();
      json(res, { agents });
    } catch (err) {
      jsonError(res, 'FETCH_FAILED', err.message, 500);
    }
  }

  async _handleTools(req, res) {
    if (!this.opencodeManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'OpenCode manager not available', 503);
    }
    try {
      const tools = await this.opencodeManager.listToolIds();
      json(res, { tools });
    } catch (err) {
      jsonError(res, 'FETCH_FAILED', err.message, 500);
    }
  }

  // -----------------------------------------------------------------------
  // Token / Quota endpoints
  // -----------------------------------------------------------------------

  _handleTokenStatus(req, res) {
    const serverState = this.opencodeManager
      ? this.opencodeManager.getTokenState()
      : { state: 'unknown', isExhausted: false, isWarning: false };

    const queueState = this.promptQueue
      ? {
          tokenExhausted: this.promptQueue.tokenExhausted,
          tokenErrorDetail: this.promptQueue.tokenErrorDetail,
        }
      : { tokenExhausted: false, tokenErrorDetail: null };

    json(res, {
      server: serverState,
      queue: queueState,
      overall: queueState.tokenExhausted ? 'exhausted' : serverState.state,
    });
  }

  async _handleTokenReset(req, res) {
    if (this.opencodeManager) {
      this.opencodeManager.resetTokenState();
    }
    if (this.promptQueue) {
      this.promptQueue.resumeAfterTokenReset();
    }
    json(res, { success: true });
  }

  // -----------------------------------------------------------------------
  // VPN endpoints
  // -----------------------------------------------------------------------

  _handleVpnStatus(req, res) {
    if (!this.vpnManager) {
      return json(res, { installed: false, connected: false, switching: false });
    }
    json(res, this.vpnManager.getStatus());
  }

  async _handleVpnSwitch(req, res) {
    if (!this.vpnManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'VPN not available', 503);
    }
    try {
      const ok = await this.vpnManager.switchServer({ forceNewConfig: true, timeoutMs: 45000 });
      json(res, { success: ok, status: this.vpnManager.getStatus() });
    } catch (err) {
      jsonError(res, 'VPN_SWITCH_FAILED', err.message, 500);
    }
  }

  async _handleVpnDisconnect(req, res) {
    if (!this.vpnManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'VPN not available', 503);
    }
    try {
      const ok = await this.vpnManager.disconnect();
      json(res, { success: ok, status: this.vpnManager.getStatus() });
    } catch (err) {
      jsonError(res, 'VPN_DISCONNECT_FAILED', err.message, 500);
    }
  }

  async _handleVpnReconnect(req, res) {
    if (!this.vpnManager) {
      return jsonError(res, 'SERVICE_UNAVAILABLE', 'VPN not available', 503);
    }
    try {
      const ok = await this.vpnManager.reconnect();
      json(res, { success: ok, status: this.vpnManager.getStatus() });
    } catch (err) {
      jsonError(res, 'VPN_RECONNECT_FAILED', err.message, 500);
    }
  }
}

module.exports = { ApiServer, SSEConnection };
