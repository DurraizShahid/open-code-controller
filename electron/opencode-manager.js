const { spawn } = require('child_process');
const http = require('http');

class OpenCodeManager {
  constructor() {
    this.serverProcess = null;
    this.port = 4096;
    this.isRunning = false;
    this.projectPath = null;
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
        console.error('OpenCode error:', data.toString());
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
      pid: this.serverProcess?.pid
    };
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
}

module.exports = { OpenCodeManager };
