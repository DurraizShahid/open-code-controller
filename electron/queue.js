const http = require('http');
const { SSEClient } = require('./sse-client');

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
      failedCount: this.results.filter(r => r.status === 'failed').length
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

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        // Create a new session for each prompt
        const session = await this.createSession();
        this.currentSessionId = session.id;

        // Send the prompt (async to allow SSE events)
        const response = await this.sendPromptAsync(session.id, prompt.text);
        
        result.status = 'completed';
        result.response = response;
        result.endTime = new Date().toISOString();
        result.sessionId = session.id;
        result.events = [...this.currentSessionEvents];
        result.retryCount = attempt;
        
        // Success - break retry loop
        break;
      } catch (error) {
        lastError = error;
        result.retryCount = attempt;
        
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

  async createSession() {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify({
        title: `Queue Item ${this.currentIndex + 1}`
      });

      const req = http.request({
        hostname: 'localhost',
        port: this.opencodeManager.port,
        path: '/session',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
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

  async sendPrompt(sessionId, text) {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify({
        parts: [{ type: 'text', text }]
      });

      const req = http.request({
        hostname: 'localhost',
        port: this.opencodeManager.port,
        path: `/session/${sessionId}/message`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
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

  async sendPromptAsync(sessionId, text) {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify({
        parts: [{ type: 'text', text }]
      });

      const req = http.request({
        hostname: 'localhost',
        port: this.opencodeManager.port,
        path: `/session/${sessionId}/prompt_async`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
          try {
            const response = JSON.parse(data);
            // For async, we need to poll for completion
            this.waitForSessionCompletion(sessionId)
              .then(resolve)
              .catch(reject);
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
