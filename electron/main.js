const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { OpenCodeManager } = require('./opencode-manager');
const { PromptQueue } = require('./queue');
const { TemplateEngine } = require('./template-engine');

let mainWindow;
const opencodeManager = new OpenCodeManager();
const promptQueue = new PromptQueue(opencodeManager);
const templateEngine = new TemplateEngine();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // In dev, load from Next.js dev server
  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:3000');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../out/index.html'));
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  opencodeManager.stopServer();
  if (process.platform !== 'darwin') app.quit();
});

// IPC Handlers
ipcMain.handle('opencode:start-server', async (event, config) => {
  try {
    await opencodeManager.startServer(config);
    return { success: true };
  } catch (error) {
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
