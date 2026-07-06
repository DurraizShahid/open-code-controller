const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { TokenMonitor } = require('./token-monitor');

class OpenCodeManager {
  constructor() {
    this.serverProcess = null;
    this.port = 4096;
    this.isRunning = false;
    this.projectPath = null;
    this.tokenMonitor = new TokenMonitor();
    this.binaryPath = process.env.OPENCODE_CLI_PATH || 'opencode'; // Env override or default PATH lookup
  }

  /**
   * Verify that the opencode binary is available on the system PATH
   * (or at the configured binaryPath). Throws with a clear message if not found.
   *
   * On Windows, npm global installs create a .cmd wrapper that spawn()
   * cannot execute directly (ENOENT). This method resolves the real .exe
   * path and stores it in this.binaryPath so the subsequent spawn works.
   */
  async detectBinary() {
    // If the user explicitly set OPENCODE_CLI_PATH, use it directly without PATH lookup
    if (process.env.OPENCODE_CLI_PATH) {
      const explicitPath = process.env.OPENCODE_CLI_PATH;
      if (fs.existsSync(explicitPath)) {
        this.binaryPath = explicitPath;
        console.log(`[OpenCodeManager] Using explicit OPENCODE_CLI_PATH: ${explicitPath}`);
        return explicitPath;
      }
      console.warn(`[OpenCodeManager] OPENCODE_CLI_PATH set but not found: ${explicitPath}. Falling back to PATH lookup.`);
    }

    const { execFile } = require('child_process');
    return new Promise((resolve) => {
      // Use where.exe on Windows, `which` on Linux/macOS.
      // Use the full .exe name to avoid PowerShell alias collision with Where-Object.
      const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
      execFile(cmd, [this.binaryPath], { timeout: 5000 }, (error, stdout) => {
        if (!error && stdout) {
          const lines = stdout.toString().trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          if (lines.length > 0) {
            let resolvedPath = lines[0];
            if (process.platform === 'win32') {
              // On Windows npm creates .cmd shims. spawn() cannot execute
              // .cmd / .bat files directly without shell:true. Find the real .exe.
              const exeEntry = lines.find(l => /\.exe$/i.test(l));
              if (exeEntry) {
                resolvedPath = exeEntry;
              } else {
                // No .exe in `where` output — resolve from .cmd wrapper path.
                const cmdEntry = lines.find(l => /\.cmd$/i.test(l));
                if (cmdEntry) {
                  const dir = path.dirname(cmdEntry);
                  const candidate = path.join(dir, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
                  if (fs.existsSync(candidate)) {
                    resolvedPath = candidate;
                  }
                }
              }
            }
            if (fs.existsSync(resolvedPath)) {
              this.binaryPath = resolvedPath;
              console.log(`[OpenCodeManager] Found opencode at: ${resolvedPath}`);
              return resolve(resolvedPath);
            }
          }
        }

        // Fallback: check common install locations on Windows
        if (process.platform === 'win32') {
          const candidates = [
            path.join(process.env.LOCALAPPDATA || '', 'scoop', 'apps', 'opencode', 'current', 'opencode.exe'),
            path.join(process.env.USERPROFILE || '', 'scoop', 'apps', 'opencode', 'current', 'opencode.exe'),
            path.join(process.env.ProgramFiles || '', 'OpenCode', 'opencode.exe'),
            path.join(process.env['ProgramFiles(x86)'] || '', 'OpenCode', 'opencode.exe'),
            path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe'),
          ].filter(Boolean);
          for (const candidate of candidates) {
            if (fs.existsSync(candidate)) {
              this.binaryPath = candidate;
              console.log(`[OpenCodeManager] Found opencode at fallback path: ${candidate}`);
              return resolve(candidate);
            }
          }
        }

        // Binary not found — surface actionable message
        const installGuide =
          process.platform === 'win32'
            ? 'Install it via "scoop install opencode", "choco install opencode", or "npm install -g opencode-ai". '
            + 'Then restart the app.'
            : 'Install it via "npm install -g opencode-ai", "brew install anomalyco/tap/opencode", '
            + 'or the install script at https://opencode.ai/install.';
        console.warn(`[OpenCodeManager] opencode binary not found on PATH. ${installGuide}`);
        reject(new Error(
          `OpenCode CLI binary "${this.binaryPath}" not found. ${installGuide}`
        ));
      });
    });
  }

  async startServer(config = {}) {
    if (this.isRunning) {
      throw new Error('Server already running');
    }

    this.port = config.port || 4096;
    this.projectPath = config.projectPath;

    // Allow overriding binary path via config
    if (config.binaryPath) {
      this.binaryPath = config.binaryPath;
    }

    // Check that the binary exists before trying to spawn
    await this.detectBinary();

    return new Promise((resolve, reject) => {
      let settled = false;

      const args = ['serve', '--port', this.port.toString()];
      
      if (config.hostname) {
        args.push('--hostname', config.hostname);
      }

      const options = {};
      if (this.projectPath) {
        options.cwd = this.projectPath;
      }

      this.serverProcess = spawn(this.binaryPath, args, options);

      this.serverProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('OpenCode:', output);
        
        // Check if server is ready
        if (output.includes('listening') || output.includes('started')) {
          this.isRunning = true;
          settled = true;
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
        settled = true;
        reject(error);
      });

      this.serverProcess.on('close', (code) => {
        this.isRunning = false;
        this.serverProcess = null;
        if (!settled) {
          settled = true;
          if (code !== null && code !== 0) {
            reject(new Error(`OpenCode process exited with code ${code}`));
          } else if (code === 0) {
            reject(new Error('OpenCode process exited unexpectedly without starting'));
          }
        }
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (!settled && !this.isRunning) {
          this.stopServer();
          settled = true;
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
