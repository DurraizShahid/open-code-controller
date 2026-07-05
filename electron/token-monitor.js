/**
 * TokenMonitor — detects API token / quota exhaustion signals from
 * OpenCode HTTP responses, stderr output, and SSE events.
 *
 * Emits `tokens_exhausted` when a signal is confirmed, `tokens_restored`
 * when the error clears (e.g. after a new cycle), and `tokens_warning`
 * for near-limit indicators.
 *
 * Because the exact error shape depends on the OpenCode server version
 * and the upstream provider, this module casts a pragmatic net and
 * lets the caller tune patterns via options.
 */

const TOKEN_PATTERNS = [
  // HTTP status codes that strongly suggest quota/token exhaustion
  { type: 'status', code: 402, severity: 'exhausted', label: 'Payment Required' },
  { type: 'status', code: 429, severity: 'warning',   label: 'Too Many Requests' },

  // Message-body keywords (case-insensitive match)
  { type: 'body', pattern: /quota.exceeded|insufficient.quota/i,      severity: 'exhausted', label: 'Quota exceeded' },
  { type: 'body', pattern: /token.limit|token.exhaust|out.of.tokens/i, severity: 'exhausted', label: 'Token limit reached' },
  { type: 'body', pattern: /rate.limit.exceeded/i,                     severity: 'warning',   label: 'Rate limit exceeded' },
  { type: 'body', pattern: /free.tier.limit|free.tier.exhaust/i,       severity: 'exhausted', label: 'Free tier limit reached' },
  { type: 'body', pattern: /payment.required|please.upgrade/i,         severity: 'exhausted', label: 'Payment required' },
  { type: 'body', pattern: /plan.limit|usage.limit|api.limit/i,        severity: 'warning',   label: 'Usage limit hit' },
];

const DEFAULT_OPTIONS = {
  // Additional caller-supplied patterns merged with defaults
  extraPatterns: [],
  // If true, every 429 is treated as exhausted (default: warning only)
  strictRateLimit: false,
  // Cooldown in ms before re-emitting exhausted after a restore
  cooldownMs: 60_000,
};

class TokenMonitor {
  constructor(options = {}) {
    this.opts = { ...DEFAULT_OPTIONS, ...options };
    this._state = 'ok'; // 'ok' | 'warning' | 'exhausted'
    this._lastExhaustedAt = 0;
    this._listeners = new Map();

    // Merge default + extra patterns, adjusting 429 severity when strict
    this._patterns = [
      ...TOKEN_PATTERNS,
      ...(this.opts.extraPatterns || []),
    ];

    if (this.opts.strictRateLimit) {
      for (const p of this._patterns) {
        if (p.code === 429) p.severity = 'exhausted';
      }
    }
  }

  // --- Event emitter plumbing ---

  on(event, callback) {
    if (!this._listeners.has(event)) this._listeners.set(event, []);
    this._listeners.get(event).push(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    const cbs = this._listeners.get(event);
    if (cbs) {
      const idx = cbs.indexOf(callback);
      if (idx !== -1) cbs.splice(idx, 1);
    }
  }

  _emit(event, payload) {
    const cbs = this._listeners.get(event);
    if (cbs) {
      for (const cb of cbs) {
        try { cb(payload); } catch (e) { console.error('TokenMonitor callback error:', e); }
      }
    }
  }

  // --- Public API ---

  /** Reset state (e.g. after user dismisses or tokens are restored). */
  reset() {
    this._state = 'ok';
  }

  get state() {
    return this._state;
  }

  get isExhausted() {
    return this._state === 'exhausted';
  }

  get isWarning() {
    return this._state === 'warning';
  }

  /**
   * Inspect an HTTP IncomingMessage + body string for token signals.
   * Returns `true` if a new exhausted/warning state was entered.
   */
  inspectHttpResponse(res, body) {
    if (!res) return false;

    const statusCode = res.statusCode || 0;

    // Check status-code patterns first (fast path)
    for (const p of this._patterns) {
      if (p.type === 'status' && p.code === statusCode) {
        if (this._transition(p.severity, { source: 'http_status', statusCode, label: p.label, body })) {
          return true;
        }
      }
    }

    // If body is available, check message patterns
    if (body && typeof body === 'string' && body.length > 0) {
      for (const p of this._patterns) {
        if (p.type === 'body' && p.pattern.test(body)) {
          if (this._transition(p.severity, { source: 'http_body', statusCode, label: p.label, body })) {
            return true;
          }
        }
      }
    }

    // Generic 4xx/5xx with error-like body (broader net)
    if (statusCode >= 400 && body && typeof body === 'string') {
      const lower = body.toLowerCase();
      if (lower.includes('token') || lower.includes('quota') || lower.includes('limit') || lower.includes('exhaust') || lower.includes('insufficient')) {
        if (this._transition('exhausted', { source: 'http_generic', statusCode, label: 'Token/quota error', body })) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Inspect a text line (from stderr, log output, etc.) for token signals.
   */
  inspectText(text) {
    if (!text || typeof text !== 'string') return false;

    const lower = text.toLowerCase();
    for (const p of this._patterns) {
      if (p.type === 'body' && p.pattern.test(lower)) {
        if (this._transition(p.severity, { source: 'text', label: p.label, text })) {
          return true;
        }
      }
    }

    // Broad net for stderr
    if ((lower.includes('token') || lower.includes('quota')) &&
        (lower.includes('exhaust') || lower.includes('limit') || lower.includes('insufficient') || lower.includes('error') || lower.includes('fail'))) {
      if (this._transition('exhausted', { source: 'text', label: 'Token/quota error', text })) {
        return true;
      }
    }

    return false;
  }

  /**
   * Inspect a parsed SSE event payload for token signals.
   */
  inspectSseEvent(eventType, data) {
    if (!data) return false;

    // Try data as string or object
    const text = typeof data === 'string' ? data : JSON.stringify(data);

    // Session failure events often carry error info
    if (eventType === 'session.updated' || eventType === 'session.failed') {
      if (this.inspectText(text)) return true;
    }

    // Error events
    if (eventType === 'error' || eventType === 'server.error') {
      if (this.inspectText(text)) return true;
    }

    // Message update with error status
    if (eventType === 'message.updated') {
      const obj = typeof data === 'object' ? data : {};
      const status = obj.status || obj.state || '';
      if (['failed', 'error'].includes(status) && obj.error) {
        if (this.inspectText(typeof obj.error === 'string' ? obj.error : JSON.stringify(obj.error))) {
          return true;
        }
      }
    }

    return false;
  }

  // --- Internal ---

  _transition(severity, detail) {
    if (severity === 'exhausted') {
      // Cooldown check: don't re-emit exhausted within cooldown window
      if (this._state === 'exhausted') {
        const elapsed = Date.now() - this._lastExhaustedAt;
        if (elapsed < this.opts.cooldownMs) return false;
      }
      this._state = 'exhausted';
      this._lastExhaustedAt = Date.now();
      this._emit('tokens_exhausted', { ...detail, timestamp: new Date().toISOString() });
      return true;
    }

    if (severity === 'warning' && this._state === 'ok') {
      this._state = 'warning';
      this._emit('tokens_warning', { ...detail, timestamp: new Date().toISOString() });
      return true;
    }

    return false;
  }
}

/**
 * Convenience: extract body string from an HTTP response.
 * Returns a promise that resolves to `{ body, statusCode }`.
 */
function collectResponse(res) {
  return new Promise((resolve) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      resolve({ body, statusCode: res.statusCode });
    });
    res.on('error', () => resolve({ body: '', statusCode: res.statusCode }));
  });
}

module.exports = { TokenMonitor, collectResponse, TOKEN_PATTERNS };
