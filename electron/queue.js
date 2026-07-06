const http = require('http');
const { execSync } = require('child_process');
const path = require('path');
const { SSEClient } = require('./sse-client');
const { collectResponse } = require('./token-monitor');

class PromptQueue {
  constructor(opencodeManager) {
    this.opencodeManager = opencodeManager;
    this.prompts = [];
    this.currentIndex = 0;
    this.isRunning = false;
    this.isPaused = false;
    this.results = [];
    this.currentSessionId = null;
    this.onUpdate = null;
    this.sseClient = null;
    this.currentSessionEvents = [];
    this.tokenExhausted = false;
    this.tokenErrorDetail = null;
    // Default session config
    this.defaultConfig = {
      agent: null,
      model: null,
      tools: null,
      skillRefs: []
    };
  }

  /**
   * Set default configuration for sessions (agent, model, tools, skills)
   */
  setDefaultConfig(config) {
    if (config.agent !== undefined) this.defaultConfig.agent = config.agent;
    if (config.model !== undefined) this.defaultConfig.model = config.model;
    if (config.tools !== undefined) this.defaultConfig.tools = config.tools;
    if (config.skillRefs !== undefined) this.defaultConfig.skillRefs = config.skillRefs;
  }

  getDefaultConfig() {
    return { ...this.defaultConfig };
  }

  addPrompts(prompts) {
    this.prompts.push(...prompts);
  }

  remove(index) {
    this.prompts.splice(index, 1);
    if (this.currentIndex >= index && this.currentIndex > 0) {
      this.currentIndex--;
    }
  }

  clear() {
    this.prompts = [];
    this.currentIndex = 0;
    this.results = [];
    this.isRunning = false;
    this.isPaused = false;
  }

  getLength() {
    return this.prompts.length;
  }

  getStatus() {
    return {
      total: this.prompts.length,
      currentIndex: this.currentIndex,
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      currentPrompt: this.prompts[this.currentIndex] || null,
      results: this.results,
      sseConnected: this.sseClient?.isConnected() || false,
      currentSessionEvents: this.currentSessionEvents,
      startError: this.startError,
      completedCount: this.results.filter(r => r.status === 'completed').length,
      failedCount: this.results.filter(r => r.status === 'failed').length,
      config: this.getDefaultConfig(),
      tokenExhausted: this.tokenExhausted,
      tokenErrorDetail: this.tokenErrorDetail
    };
  }

  async start() {
    if (this.isRunning) return;
    if (!this.opencodeManager.isRunning) {
      throw new Error('OpenCode server not running');
    }

    // Connect to SSE for real-time updates
    await this.connectSSE();

    this.isRunning = true;
    this.isPaused = false;
    this.startError = null;

    try {
      while (this.currentIndex < this.prompts.length && this.isRunning) {
        if (this.isPaused) {
          await this.waitForResume();
          continue;
        }

        // Stop processing if token exhaustion detected
        if (this.tokenExhausted) {
          this.startError = 'Queue paused: API tokens exhausted. Please add more tokens and resume.';
          break;
        }

        const prompt = this.prompts[this.currentIndex];
        await this.executePrompt(prompt);
        this.currentIndex++;
      }
    } catch (error) {
      this.startError = error.message;
      console.error('Queue execution error:', error);
    } finally {
      this.isRunning = false;
      this.disconnectSSE();
    }
  }

  async connectSSE() {
    if (this.sseClient?.isConnected()) return;

    this.sseClient = new SSEClient(this.opencodeManager.port);

    // Listen for session events
    this.sseClient.on('session.updated', (event) => {
      this.handleSessionEvent(event);
    });

    this.sseClient.on('message.updated', (event) => {
      this.handleMessageEvent(event);
    });

    this.sseClient.on('disconnected', () => {
      console.log('SSE disconnected');
    });

    this.sseClient.on('error', (error) => {
      console.error('SSE error:', error);
    });

    try {
      await this.sseClient.connect();
      console.log('SSE connected');
    } catch (error) {
      console.warn('SSE connection failed, falling back to polling:', error.message);
    }
  }

  disconnectSSE() {
    if (this.sseClient) {
      this.sseClient.disconnect();
      this.sseClient = null;
    }
  }

  handleSessionEvent(event) {
    if (event.properties?.id === this.currentSessionId) {
      this.currentSessionEvents.push({
        type: 'session',
        timestamp: new Date().toISOString(),
        data: event
      });
      // Check SSE event for token exhaustion signals
      this.opencodeManager.tokenMonitor.inspectSseEvent('session.updated', event);
      if (this.opencodeManager.tokenMonitor.isExhausted) {
        this._handleTokenExhaustion('exhausted', { source: 'sse_session', event });
      }
      this.notifyUpdate();
    }
  }

  handleMessageEvent(event) {
    if (event.properties?.sessionID === this.currentSessionId) {
      this.currentSessionEvents.push({
        type: 'message',
        timestamp: new Date().toISOString(),
        data: event
      });
      // Check SSE event for token exhaustion signals
      this.opencodeManager.tokenMonitor.inspectSseEvent('message.updated', event);
      if (this.opencodeManager.tokenMonitor.isExhausted) {
        this._handleTokenExhaustion('exhausted', { source: 'sse_message', event });
      }
      this.notifyUpdate();
    }
  }

  notifyUpdate() {
    if (this.onUpdate) {
      this.onUpdate(this.getStatus());
    }
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
  }

  /**
   * Resume after token exhaustion has been acknowledged/reset.
   * Also resets the token monitor state so processing can continue.
   */
  resumeAfterTokenReset() {
    this.tokenExhausted = false;
    this.tokenErrorDetail = null;
    this.isPaused = false;
    this.opencodeManager.resetTokenState();
  }

  stop() {
    this.isRunning = false;
    this.isPaused = false;
    this.disconnectSSE();
  }

  waitForResume() {
    return new Promise((resolve) => {
      const check = setInterval(() => {
        if (!this.isPaused || !this.isRunning) {
          clearInterval(check);
          resolve();
        }
      }, 100);
    });
  }

  /**
   * Called when a token exhaustion signal is detected.
   * Pauses the queue and records the detail for UI display.
   */
  _handleTokenExhaustion(severity, detail) {
    this.tokenExhausted = true;
    this.tokenErrorDetail = {
      severity,
      ...detail,
      timestamp: new Date().toISOString()
    };
    this.isPaused = true;
    this.notifyUpdate();
    console.warn('[TokenMonitor] Token exhaustion detected, queue paused:', detail);
  }

  async executePrompt(prompt) {
    const result = {
      prompt,
      status: 'running',
      startTime: new Date().toISOString(),
      endTime: null,
      response: null,
      error: null,
      events: [],
      retryCount: 0
    };

    // Clear session events for this prompt
    this.currentSessionEvents = [];

    const maxRetries = prompt.retries || 2;
    let lastError = null;

    // Merge prompt-level config with queue defaults
    const sessionConfig = {
      agent: prompt.agent || this.defaultConfig.agent,
      model: prompt.model || this.defaultConfig.model,
      tools: prompt.tools || this.defaultConfig.tools,
      // Allow skill references to be injected as context
      skillRefs: prompt.skillRefs || this.defaultConfig.skillRefs
    };

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        // Use provided session ID if available, otherwise create a new session
        let sessionId;
        if (prompt.sessionId) {
          // Pre-created session (e.g., from PM pipeline)
          sessionId = prompt.sessionId;
          this.currentSessionId = sessionId;
          console.log(`[Queue] Using pre-created session ${sessionId} for prompt at index ${this.currentIndex}`);
        } else {
          const session = await this.createSession(sessionConfig);
          sessionId = session.id;
          this.currentSessionId = sessionId;
        }

        // Send the prompt via CLI (opencode run --attach)
        const response = await this.sendPromptAsync(sessionId, prompt.text, sessionConfig);
        
        result.status = 'completed';
        result.response = response;
        result.endTime = new Date().toISOString();
        result.sessionId = sessionId;
        result.events = [...this.currentSessionEvents];
        result.retryCount = attempt;
        
        // Success - break retry loop
        break;
      } catch (error) {
        lastError = error;
        result.retryCount = attempt;

        // If token exhaustion detected, stop retrying immediately
        if (this.tokenExhausted) {
          break;
        }

        // Log the error but continue if we have retries left
        if (attempt < maxRetries) {
          console.warn(`Prompt attempt ${attempt + 1} failed, retrying: ${error.message}`);
          // Wait before retry
          await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
        }
      }
    }

    // If all retries failed
    if (result.status !== 'completed') {
      result.status = 'failed';
      result.error = lastError?.message || 'Unknown error';
      result.endTime = new Date().toISOString();
      result.events = [...this.currentSessionEvents];
    }

    this.results.push(result);
    return result;
  }

  _getAuthHeaders() {
    const pw = process.env.OPENCODE_SERVER_PASSWORD;
    const user = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
    if (!pw) return {};
    const encoded = Buffer.from(`${user}:${pw}`).toString('base64');
    return { 'Authorization': `Basic ${encoded}` };
  }

  async createSession(config = {}) {
    return new Promise((resolve, reject) => {
      // NOTE: POST /session does NOT accept a title field (returns 400).
      const body = {};

      // Pass agent if configured
      if (config.agent) {
        body.agent = config.agent;
      }

      // Pass model if configured
      if (config.model) {
        body.model = config.model;
      }

      const postData = JSON.stringify(body);

      const req = http.request({
        hostname: 'localhost',
        port: this.opencodeManager.port,
        path: '/session',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          ...this._getAuthHeaders(),
        }
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
          // Check for token exhaustion before resolving
          const tokenMonitor = this.opencodeManager.tokenMonitor;
          const hit = tokenMonitor.inspectHttpResponse(res, data);
          if (hit) {
            this._handleTokenExhaustion(tokenMonitor.state, { statusCode: res.statusCode, body: data });
          }

          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error('Invalid response from OpenCode'));
          }
        });
      });

      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }

  /**
   * Send a prompt to an OpenCode session using the CLI (opencode run --attach).
   *
   * We use the CLI instead of POST /session/{id}/message or prompt_async because
   * OpenCode v1.17.13 has a known bug in the HTTP message endpoints (NOT NULL
   * constraint on session_message.seq causing a JSON parse error). The CLI's
   * session management code path works correctly.
   *
   * @param {string} sessionId
   * @param {string} text
   * @param {object} [config={}]
   * @returns {{ status: string, response?: any, events?: any[], error?: string }}
   */
  _sendViaCLI(sessionId, text, config = {}) {
    const serverPassword = process.env.OPENCODE_SERVER_PASSWORD || '';
    const serverUsername = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
    const opencodeExe = process.env.OPENCODE_CLI_PATH || 'opencode';

    // Determine working directory — default to cwd, or config-specified dir
    const dir = (config && config.directory) || process.cwd();

    // Build the prompt text: prepend skill references if provided
    let fullText = text;
    if (config.skillRefs && config.skillRefs.length > 0) {
      const skillContext = config.skillRefs
        .map(s => `[Using skill: ${s}]`)
        .join('\n');
      fullText = `${skillContext}\n\n${text}`;
    }

    const escapedPrompt = fullText.replace(/"/g, '\\"');

    const apiBase = `http://localhost:${this.opencodeManager.port}`;

    const runArgs = [
      'run',
      '--attach', apiBase,
      '--password', serverPassword,
      '--username', serverUsername,
      '--format', 'json',
      '--auto',
      '--dir', `"${dir}"`,
      '--session', sessionId,
      `"${escapedPrompt}"`,
    ];

    const runCmd = `${opencodeExe} ${runArgs.join(' ')}`;
    const RUN_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

    try {
      const stdout = execSync(runCmd, {
        encoding: 'utf-8',
        timeout: RUN_TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024, // 10 MB
        windowsHide: true,
      });

      // Parse JSON events from stdout (one JSON object per line)
      const events = stdout.trim().split('\n').filter(Boolean).map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      }).filter(Boolean);

      // Check for errors in events
      const hasError = events.some((e) => e.type === 'step_fail' || e.type === 'error');
      if (hasError) {
        throw new Error('opencode run reported an error during processing');
      }

      // Collect text content from events for the response summary
      const textParts = events
        .filter((e) => e.type === 'text' && typeof e.text === 'string')
        .map((e) => e.text);

      return {
        status: 'completed',
        response: textParts.join('\n') || events,
        events,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isTimeout = message.includes('timed out');
      if (isTimeout) {
        // CLI timed out — the session may still be processing. Return running
        // status so the caller can fall back to polling.
        return { status: 'running', error: `CLI timed out after ${RUN_TIMEOUT_MS}ms`, events: [] };
      }
      throw err; // real error — let caller handle/retry
    }
  }

  async sendPrompt(sessionId, text) {
    const result = this._sendViaCLI(sessionId, text);
    if (result.status === 'completed') {
      return { id: sessionId, status: 'completed', response: result.response };
    }
    // On timeout, fall back to polling for completion
    if (result.status === 'running') {
      return this.waitForSessionCompletion(sessionId);
    }
    throw new Error(result.error || 'sendPrompt failed');
  }

  async sendPromptAsync(sessionId, text, config = {}) {
    const result = this._sendViaCLI(sessionId, text, config);
    if (result.status === 'completed') {
      return { id: sessionId, status: 'completed', response: result.response };
    }
    // On timeout, fall back to polling for completion
    if (result.status === 'running') {
      return this.waitForSessionCompletion(sessionId);
    }
    throw new Error(result.error || 'sendPromptAsync failed');
  }

  async waitForSessionCompletion(sessionId, maxWaitMs = 300000) {
    const startTime = Date.now();
    const pollInterval = 1000;

    return new Promise((resolve, reject) => {
      const poll = () => {
        if (Date.now() - startTime > maxWaitMs) {
          reject(new Error('Session completion timeout'));
          return;
        }

        const req = http.get(`http://localhost:${this.opencodeManager.port}/session/${sessionId}`, (res) => {
          let data = '';
          res.on('data', (chunk) => data += chunk);
          res.on('end', () => {
            try {
              const session = JSON.parse(data);
              // When a session fails, check if it's token-related
              if (session.status === 'failed') {
                const errorText = typeof session.error === 'string' ? session.error
                  : session.error?.message || session.error?.toString?.() || '';
                if (errorText) {
                  this.opencodeManager.tokenMonitor.inspectText(errorText);
                  if (this.opencodeManager.tokenMonitor.isExhausted) {
                    this._handleTokenExhaustion('exhausted', { source: 'session_poll', sessionId, error: errorText });
                  }
                }
              }
              if (session.status === 'completed' || session.status === 'failed') {
                resolve(session);
              } else {
                setTimeout(poll, pollInterval);
              }
            } catch (e) {
              setTimeout(poll, pollInterval);
            }
          });
        });

        req.on('error', () => setTimeout(poll, pollInterval));
        req.setTimeout(5000, () => {
          req.destroy();
          setTimeout(poll, pollInterval);
        });
      };

      poll();
    });
  }
}

module.exports = { PromptQueue };
