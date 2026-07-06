const { app, BrowserWindow, Menu, ipcMain, dialog, nativeTheme } = require('electron');
const path = require('path');
const { OpenCodeManager } = require('./opencode-manager');
const { PromptQueue } = require('./queue');
const { TemplateEngine } = require('./template-engine');
const { VpnManager } = require('./vpn-manager');
const { ApiServer } = require('./api-server');
const { StaticServer } = require('./static-server');

let mainWindow;
let vpnManager = null;
let apiServer = null;
let staticServer = null;
let currentBaseUrl = null;
const API_PORT = 4097;

const opencodeManager = new OpenCodeManager();
const promptQueue = new PromptQueue(opencodeManager);
const templateEngine = new TemplateEngine();

// --- Token Exhaustion → VPN Auto-Switch Wiring ---

async function initVpnManager() {
  vpnManager = new VpnManager();
  const detected = await vpnManager.detect();
  // Sync VPN manager reference to API server (may have been started before detection)
  if (apiServer) {
    apiServer.vpnManager = vpnManager;
  }
  if (detected) {
    vpnManager.startMonitoring(10000);
    // When token exhaustion is detected, automatically switch VPN
    opencodeManager.tokenMonitor.on('tokens_exhausted', async (detail) => {
      console.log('[main] Token exhaustion detected, triggering VPN switch...');
      // Wait a moment for the queue to fully pause
      await new Promise(r => setTimeout(r, 2000));
      try {
        const ok = await vpnManager.switchServer({ forceNewConfig: true, timeoutMs: 45000 });
        if (ok) {
          console.log('[main] VPN switch complete, resuming queue...');
          // Let the new connection stabilize
          await new Promise(r => setTimeout(r, 5000));
          // Reset token state and unpause the queue — the running start() loop
          // will automatically continue from the current index.
          promptQueue.resumeAfterTokenReset();
          console.log('[main] Queue resumed from where it left off');
        } else {
          console.warn('[main] VPN switch failed, queue remains paused');
        }
      } catch (err) {
        console.error('[main] VPN switch failed:', err.message);
      }
    });
    console.log('[main] Proton VPN detected, auto-switch on token exhaustion enabled');
  } else {
    console.log('[main] Proton VPN not installed, VPN auto-switch disabled');
  }
}

/**
 * Start the embedded REST API server.
 */
async function startApiServer() {
  apiServer = new ApiServer({
    opencodeManager,
    promptQueue,
    templateEngine,
    vpnManager,
    port: API_PORT,
  });
  try {
    await apiServer.start();
    console.log(`[main] REST API server started on http://localhost:${API_PORT}`);
  } catch (err) {
    console.warn('[main] Failed to start REST API server:', err.message);
  }
}

/**
 * Stop the embedded REST API server.
 */
function stopApiServer() {
  if (apiServer) {
    apiServer.stop();
    apiServer = null;
  }
}

// Initialize after app is ready
app.whenReady().then(() => {
  createWindow();
  startApiServer();
  initVpnManager().catch(err => console.warn('[main] VPN init error:', err.message));
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: path.join(__dirname, '../public/logo.svg'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // In dev, load from Next.js dev server
  if (process.env.NODE_ENV === 'development') {
    currentBaseUrl = 'http://localhost:3000';
    mainWindow.loadURL(currentBaseUrl);
  } else {
    // Production: use a local HTTP server to serve the static export.
    // Next.js generates absolute paths (/_next/static/...) which break
    // when loaded via file:// protocol. An HTTP server resolves them correctly.
    loadProductionApp();
  }

  createAppMenu();
}

/**
 * Create the native application menu with navigation and view controls.
 */
function createAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { role: 'quit' }
      ],
    },
    {
      label: 'Navigate',
      submenu: [
        {
          label: 'Dashboard',
          accelerator: 'CmdOrCtrl+1',
          click: () => {
            if (mainWindow && currentBaseUrl) {
              mainWindow.loadURL(currentBaseUrl);
            }
          },
        },
        {
          label: 'Sales Handoff',
          accelerator: 'CmdOrCtrl+2',
          click: () => {
            if (mainWindow && currentBaseUrl) {
              mainWindow.loadURL(`${currentBaseUrl}/sales-handoff-specialist`);
            }
          },
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

/**
 * Start a static file server for the Next.js export output and load it
 * in the Electron browser window.
 */
async function loadProductionApp() {
  const outDir = path.join(__dirname, '..', 'out');
  // Use port 0 to find a random available port (avoids conflicts)
  staticServer = new StaticServer(outDir, 0);
  try {
    const port = await staticServer.start();
    currentBaseUrl = `http://localhost:${port}`;
    console.log(`[main] Static server started on ${currentBaseUrl}`);
    mainWindow.loadURL(currentBaseUrl);
  } catch (err) {
    console.error('[main] Failed to start static server:', err.message);
    // Fallback: try loading via file:// (CSS/JS will likely fail)
    mainWindow.loadFile(path.join(__dirname, '../out/index.html'));
  }
}

app.on('before-quit', () => {
  stopStaticServer();
});

app.on('window-all-closed', () => {
  opencodeManager.stopServer();
  stopApiServer();
  stopStaticServer();
  if (process.platform !== 'darwin') app.quit();
});

function stopStaticServer() {
  if (staticServer) {
    staticServer.stop();
    staticServer = null;
  }
}

// IPC Handlers
ipcMain.handle('opencode:start-server', async (event, config) => {
  try {
    await opencodeManager.startServer(config);
    return { success: true };
  } catch (error) {
    console.error('[main] Failed to start OpenCode server:', error.message);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('opencode:stop-server', async () => {
  await opencodeManager.stopServer();
  return { success: true };
});

ipcMain.handle('opencode:status', async () => {
  return opencodeManager.getStatus();
});

ipcMain.handle('queue:add-prompts', async (event, prompts) => {
  promptQueue.addPrompts(prompts);
  return { success: true, queueLength: promptQueue.getLength() };
});

ipcMain.handle('queue:start', async () => {
  await promptQueue.start();
  return { success: true };
});

ipcMain.handle('queue:pause', async () => {
  promptQueue.pause();
  return { success: true };
});

ipcMain.handle('queue:stop', async () => {
  promptQueue.stop();
  return { success: true };
});

ipcMain.handle('queue:status', async () => {
  return promptQueue.getStatus();
});

ipcMain.handle('queue:clear', async () => {
  promptQueue.clear();
  return { success: true };
});

ipcMain.handle('queue:remove', async (event, index) => {
  promptQueue.remove(index);
  return { success: true };
});

ipcMain.handle('queue:get-events', async () => {
  return promptQueue.currentSessionEvents;
});

ipcMain.handle('dialog:open-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Text Files', extensions: ['txt', 'md'] },
      { name: 'JSON Files', extensions: ['json'] },
      { name: 'CSV Files', extensions: ['csv'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  return result;
});

ipcMain.handle('dialog:open-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  return result;
});

// Skills, Agents, Tools IPC Handlers
ipcMain.handle('opencode:list-skills', async () => {
  try {
    return await opencodeManager.listSkills();
  } catch (error) {
    return { error: error.message };
  }
});

ipcMain.handle('opencode:list-agents', async () => {
  try {
    return await opencodeManager.listAgents();
  } catch (error) {
    return { error: error.message };
  }
});

ipcMain.handle('opencode:list-tool-ids', async () => {
  try {
    return await opencodeManager.listToolIds();
  } catch (error) {
    return { error: error.message };
  }
});

// Queue configuration for skills/plugins
ipcMain.handle('queue:set-config', async (event, config) => {
  promptQueue.setDefaultConfig(config);
  return { success: true };
});

ipcMain.handle('queue:get-config', async () => {
  return promptQueue.getDefaultConfig();
});

// Token exhaustion monitoring
ipcMain.handle('token:get-status', async () => {
  return {
    server: opencodeManager.getTokenState(),
    queue: {
      tokenExhausted: promptQueue.tokenExhausted,
      tokenErrorDetail: promptQueue.tokenErrorDetail
    }
  };
});

ipcMain.handle('token:reset', async () => {
  opencodeManager.resetTokenState();
  promptQueue.resumeAfterTokenReset();
  return { success: true };
});

// VPN Control
ipcMain.handle('vpn:status', async () => {
  if (!vpnManager) return { installed: false, connected: false, switching: false };
  return vpnManager.getStatus();
});

ipcMain.handle('vpn:switch', async () => {
  if (!vpnManager) return { success: false, error: 'VPN not available' };
  try {
    const ok = await vpnManager.switchServer({ forceNewConfig: true, timeoutMs: 45000 });
    return { success: ok };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('vpn:disconnect', async () => {
  if (!vpnManager) return { success: false, error: 'VPN not available' };
  const ok = await vpnManager.disconnect();
  return { success: ok };
});

ipcMain.handle('vpn:reconnect', async () => {
  if (!vpnManager) return { success: false, error: 'VPN not available' };
  const ok = await vpnManager.reconnect();
  return { success: ok };
});

// Theme (light/dark) — sync renderer preference to native window chrome
ipcMain.handle('theme:set-source', async (event, source) => {
  nativeTheme.themeSource = source;
  return { success: true };
});

// Template Engine IPC Handlers
ipcMain.handle('template:set-variables', async (event, vars) => {
  templateEngine.setVariables(vars);
  return { success: true };
});

ipcMain.handle('template:get-variables', async () => {
  return templateEngine.getAllVariables();
});

ipcMain.handle('template:clear-variables', async () => {
  templateEngine.clearVariables();
  return { success: true };
});

ipcMain.handle('template:render', async (event, template, overrides) => {
  return templateEngine.render(template, overrides);
});

ipcMain.handle('template:extract-variables', async (event, template) => {
  return templateEngine.extractVariables(template);
});

ipcMain.handle('template:save', async (event, name, template, description) => {
  templateEngine.saveTemplate(name, template, description);
  return { success: true };
});

ipcMain.handle('template:list', async () => {
  return templateEngine.listTemplates();
});

ipcMain.handle('template:get', async (event, name) => {
  return templateEngine.getTemplate(name);
});

ipcMain.handle('template:delete', async (event, name) => {
  templateEngine.deleteTemplate(name);
  return { success: true };
});

ipcMain.handle('template:batch-render', async (event, prompts, overrides) => {
  return templateEngine.batchRender(prompts, overrides);
});
