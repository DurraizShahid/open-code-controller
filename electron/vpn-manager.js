/**
 * VpnManager — controls Proton VPN on Windows by restarting the
 * Proton VPN service to force a disconnect/reconnect cycle.
 *
 * On Windows, Proton VPN does not ship a CLI tool. The app uses a
 * Windows service ("ProtonVPN Service") and WireGuard internally.
 * This module restarts the service (and optionally clears the cached
 * WireGuard config) to force connection to a potentially different
 * server endpoint.
 *
 * Events emitted:
 *   'switching'    – VPN switch is in progress
 *   'connected'    – VPN is connected
 *   'disconnected' – VPN is disconnected
 *   'error'        – An error occurred
 *   'status'       – Periodic status update
 */

const { execFile } = require('child_process');
const path = require('path');
const { EventEmitter } = require('events');

const SERVICE_NAME = 'ProtonVPN Service';
const WG_SERVICE_NAME = 'ProtonVPN WireGuard';
const WG_CONFIG_PATH = 'C:\\Program Files\\Proton\\VPN\\v4.4.1\\ServiceData\\WireGuard\\ProtonVPN.conf';

class VpnManager extends EventEmitter {
  constructor() {
    super();
    this._connected = false;
    this._switching = false;
    this._lastError = null;
    this._monitorInterval = null;
    this._protonInstallPath = null;
    this._isAdmin = false;
    this._adminChecked = false;
  }

  // --- Initialization ---

  /**
   * Check if the current process has administrator privileges.
   * Service operations (Stop/Start-Service) require admin rights.
   */
  async _checkAdmin() {
    if (this._adminChecked) return this._isAdmin;
    try {
      const result = await this._runPowerShell(
        'whoami /groups | Select-String "S-1-16-12288" | Select-Object -First 1'
      );
      this._isAdmin = !!result;
    } catch {
      this._isAdmin = false;
    }
    this._adminChecked = true;
    return this._isAdmin;
  }

  /**
   * Check if Proton VPN is installed by looking for the service.
   * Also checks admin privileges for service control operations.
   */
  async detect() {
    try {
      const services = await this._runPowerShell(
        `Get-Service -Name "${SERVICE_NAME}" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name`
      );
      if (services && services.trim()) {
        this._protonInstallPath = 'C:\\Program Files\\Proton\\VPN\\v4.4.1';
        // Check admin rights (non-blocking — just informational)
        await this._checkAdmin();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Whether admin privileges were verified and granted.
   */
  get hasAdminRights() {
    return this._isAdmin;
  }

  get isInstalled() {
    return this._protonInstallPath !== null;
  }

  get isSwitching() {
    return this._switching;
  }

  get isConnected() {
    return this._connected;
  }

  get lastError() {
    return this._lastError;
  }

  /**
   * Enriched status including admin rights info.
   */
  getStatus() {
    return {
      installed: this.isInstalled,
      connected: this._connected,
      switching: this._switching,
      lastError: this._lastError,
      hasAdminRights: this._isAdmin,
      adminChecked: this._adminChecked,
    };
  }

  // --- Status ---

  /**
   * Check current VPN connectivity by looking at the ProtonVPN network interface.
   */
  async checkConnection() {
    try {
      const result = await this._runPowerShell(
        `Get-NetAdapter -Name "ProtonVPN" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Status`
      );
      const wasConnected = this._connected;
      this._connected = result?.trim() === 'Up';

      if (wasConnected !== this._connected) {
        if (this._connected) {
          this.emit('connected');
        } else {
          this.emit('disconnected');
        }
      }

      this.emit('status', this.getStatus());
      return this._connected;
    } catch {
      this._connected = false;
      this.emit('disconnected');
      this.emit('status', this.getStatus());
      return false;
    }
  }

  // --- Control ---

  /**
   * Switch the VPN to a different server by restarting the Proton VPN service.
   *
   * The process:
   *  1. Stop the WireGuard service (kills the tunnel)
   *  2. Optionally clear the WireGuard config cache so a new endpoint is fetched
   *  3. Start the WireGuard service (reconnects)
   *  4. Wait for the network interface to come up
   *
   * Returns `true` if the switch completed successfully.
   */
  async switchServer(options = {}) {
    if (this._switching) {
      throw new Error('VPN switch already in progress');
    }

    // Verify admin rights before attempting service operations
    const isAdmin = await this._checkAdmin();
    if (!isAdmin) {
      const errMsg = 'VPN operations require Administrator privileges. Please restart the app as Administrator.';
      this._lastError = errMsg;
      this.emit('error', { message: errMsg });
      return false;
    }

    const {
      forceNewConfig = true,   // Clear cached config to force a new server endpoint
      timeoutMs = 30000,       // Max wait for reconnection
      checkIntervalMs = 1000,  // Poll interval during wait
    } = options;

    this._switching = true;
    this._lastError = null;
    this.emit('switching', { phase: 'start' });

    try {
      // Phase 1: Stop the VPN
      this.emit('switching', { phase: 'stopping' });
      await this._runPowerShell(`Stop-Service "${WG_SERVICE_NAME}" -Force; Stop-Service "${SERVICE_NAME}" -Force`);
      await this._sleep(2000);

      // Verify disconnect
      await this.checkConnection();

      // Phase 2: Force new server by clearing cached WireGuard config
      if (forceNewConfig) {
        this.emit('switching', { phase: 'clearing_config' });
        await this._clearWireGuardConfig();
      }

      // Phase 3: Start the VPN services
      this.emit('switching', { phase: 'starting' });
      await this._runPowerShell(`Start-Service "${SERVICE_NAME}"; Start-Service "${WG_SERVICE_NAME}"`);

      // Phase 4: Wait for reconnection
      this.emit('switching', { phase: 'waiting' });
      const connected = await this._waitForConnection(timeoutMs, checkIntervalMs);

      if (!connected) {
        throw new Error('VPN reconnection timed out');
      }

      this._switching = false;
      this.emit('switching', { phase: 'done', connected: true });
      return true;

    } catch (error) {
      this._switching = false;
      this._lastError = error.message;
      this.emit('error', { message: error.message });
      return false;
    }
  }

  /**
   * Disconnect the VPN (stop the services).
   */
  async disconnect() {
    const isAdmin = await this._checkAdmin();
    if (!isAdmin) {
      const errMsg = 'VPN operations require Administrator privileges. Please restart the app as Administrator.';
      this._lastError = errMsg;
      this.emit('error', { message: errMsg });
      return false;
    }
    try {
      await this._runPowerShell(`Stop-Service "${WG_SERVICE_NAME}" -Force; Stop-Service "${SERVICE_NAME}" -Force`);
      await this._sleep(2000);
      await this.checkConnection();
      return true;
    } catch (error) {
      this._lastError = error.message;
      this.emit('error', { message: error.message });
      return false;
    }
  }

  /**
   * Reconnect the VPN (start the services).
   */
  async reconnect() {
    const isAdmin = await this._checkAdmin();
    if (!isAdmin) {
      const errMsg = 'VPN operations require Administrator privileges. Please restart the app as Administrator.';
      this._lastError = errMsg;
      this.emit('error', { message: errMsg });
      return false;
    }
    try {
      await this._runPowerShell(`Start-Service "${SERVICE_NAME}"; Start-Service "${WG_SERVICE_NAME}"`);
      const connected = await this._waitForConnection(30000, 1000);
      await this.checkConnection();
      return connected;
    } catch (error) {
      this._lastError = error.message;
      this.emit('error', { message: error.message });
      return false;
    }
  }

  // --- Monitoring ---

  /**
   * Start periodic connection monitoring.
   */
  startMonitoring(intervalMs = 5000) {
    if (this._monitorInterval) return;
    this._monitorInterval = setInterval(() => {
      this.checkConnection().catch(() => {});
    }, intervalMs);
  }

  /**
   * Stop periodic monitoring.
   */
  stopMonitoring() {
    if (this._monitorInterval) {
      clearInterval(this._monitorInterval);
      this._monitorInterval = null;
    }
  }

  // --- Internal ---

  async _clearWireGuardConfig() {
    try {
      // Rename the current config to force regeneration
      // Use full paths for both items in PowerShell since cwd is unspecified
      const dir = path.dirname(WG_CONFIG_PATH);
      const base = path.basename(WG_CONFIG_PATH);
      const backupBase = base + '.bak';
      const backupPath = path.join(dir, backupBase);
      await this._runPowerShell(`
        if (Test-Path '${WG_CONFIG_PATH}') {
          Remove-Item '${backupPath}' -ErrorAction SilentlyContinue
          Rename-Item -Path '${WG_CONFIG_PATH}' -NewName '${backupBase}'
        }
      `);
    } catch {
      // Non-critical: config might not exist or be in use
      console.warn('[VpnManager] Could not clear WireGuard config (may already be fresh)');
    }
  }

  async _waitForConnection(timeoutMs, intervalMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const connected = await this.checkConnection();
      if (connected) return true;
      await this._sleep(intervalMs);
    }
    return false;
  }

  _runPowerShell(command) {
    return new Promise((resolve, reject) => {
      const proc = execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', command],
        { timeout: 30000 },
        (error, stdout, stderr) => {
          const out = stdout ? stdout.toString().trim() : '';
          const errText = stderr ? stderr.toString().trim() : '';

          if (error) {
            // PowerShell commands can return non-zero even with valid output
            // (e.g., Get-Service with SilentlyContinue on missing service)
            if (out) {
              resolve(out);
            } else {
              // Map EACCES / access denied to a clear message
              if (error.code === 'EACCES' || /access denied|permission denied/i.test(errText)) {
                reject(new Error('Access denied. VPN operations require Administrator privileges.'));
              } else if (/Cannot open.*service/i.test(errText)) {
                reject(new Error('VPN service not found or inaccessible. It may not be installed.'));
              } else if (/stop failed|CouldNotStopService/i.test(errText)) {
                reject(new Error(`Failed to control VPN service. ${errText.split('\n').slice(0, 2).join('; ')}`));
              } else {
                reject(new Error(errText || error.message));
              }
            }
          } else {
            resolve(out);
          }
        }
      );
    });
  }

  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = { VpnManager };
