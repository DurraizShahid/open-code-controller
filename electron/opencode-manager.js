const { spawn } = require('child_process');
const http = require('http');
const { TokenMonitor } = require('./token-monitor');

class OpenCodeManager {
  constructor() {
    this.serverProcess = null;
    this.port = 4096;
    this.isRunning = false;
    this.projectPath = null;
    this.tokenMonitor = new TokenMonitor();
  }

  async startServer(config = {}) {
    if (this.isRunning) {
      throw new Error('Server already running');
    }

    this.port = config.port || 4096;
    this.projectPath = config.projectPath;

    return new Promise((resolve, reject) => {
      const args = ['serve', '--port', this.port.toString()];
      
      if (config.hostname) {
        args.push('--hostname', config.hostname);
      }

      const options = {};
      if (this.projectPath) {
        options.cwd = this.projectPath;
      }

      this.serverProcess = spawn('opencode', args, options);

      this.serverProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('OpenCode:', output);
        
        // Check if server is ready
        if (output.includes('listening') || output.includes('started')) {
          this.isRunning = true;
          resolve();
        }
      });

      this.serverProcess.stderr.on('data', (data) => {
        const text = data.toString();
        console.error('OpenCode error:', text);
        // Feed to token monitor for quota/token exhaustion detection
        this.tokenMonitor.inspectText(text);
      });

      this.serverProcess.on('error', (error) => {
        this.isRunning = false;
        reject(error);
      });

      this.serverProcess.on('close', (code) => {
        this.isRunning = false;
        this.serverProcess = null;
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (!this.isRunning) {
          this.stopServer();
          reject(new Error('Server startup timeout'));
        }
      }, 10000);
    });
  }

  async stopServer() {
    if (this.serverProcess) {
      this.serverProcess.kill();
      this.serverProcess = null;
      this.isRunning = false;
    }
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      port: this.port,
      projectPath: this.projectPath,
      pid: this.serverProcess?.pid,
      tokenState: this.tokenMonitor.state
    };
  }

  getTokenState() {
    return {
      state: this.tokenMonitor.state,
      isExhausted: this.tokenMonitor.isExhausted,
      isWarning: this.tokenMonitor.isWarning,
    };
  }

  resetTokenState() {
    this.tokenMonitor.reset();
  }

  async healthCheck() {
    return new Promise((resolve) => {
      const req = http.get(`http://localhost:${this.port}/global/health`, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => resolve({ healthy: res.statusCode === 200, data }));
      });

      req.on('error', () => resolve({ healthy: false }));
      req.setTimeout(2000, () => {
        req.destroy();
        resolve({ healthy: false });
      });
    });
  }

  // --- Skills, Agents, Tools API ---

  /**
   * Call any OpenCode REST API endpoint with GET
   */
  apiGet(path) {
    return new Promise((resolve, reject) => {
      const req = http.get(`http://localhost:${this.port}${path}`, (res) => {
        let data = '';
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            resolve(data);
          }
        });
      });
      req.on('error', reject);
      req.setTimeout(5000, () => {
        req.destroy();
        reject(new Error(`API GET ${path} timeout`));
      });
    });
  }

  /**
   * Call any OpenCode REST API endpoint with POST
   */
  apiPost(path, body) {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify(body || {});
      const req = http.request({
        hostname: 'localhost',
        port: this.port,
        path,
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
            resolve(data);
          }
        });
      });
      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }

  /**
   * List available skills from the OpenCode server
   */
  async listSkills() {
    try {
      return await this.apiGet('/app/skills');
    } catch (e) {
      console.warn('Failed to list skills:', e.message);
      return [];
    }
  }

  /**
   * List available agents from the OpenCode server
   */
  async listAgents() {
    try {
      return await this.apiGet('/app/agents');
    } catch (e) {
      console.warn('Failed to list agents:', e.message);
      return [];
    }
  }

  /**
   * List available tool IDs from the OpenCode server
   */
  async listToolIds() {
    try {
      return await this.apiGet('/tool/ids');
    } catch (e) {
      console.warn('Failed to list tool IDs:', e.message);
      return [];
    }
  }
}

module.exports = { OpenCodeManager };
