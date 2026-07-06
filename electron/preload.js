const { contextBridge, ipcRenderer } = require('electron');

/**
 * Make a fetch request to the embedded REST API server.
 * Falls back gracefully if the server is unreachable.
 */
async function apiFetch(method, path, body = null) {
  const baseUrl = `http://localhost:4097`;
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body && method !== 'GET') {
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, opts);
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error?.message || `API ${method} ${path} failed`);
    err.status = res.status;
    err.code = data?.error?.code;
    err.data = data;
    throw err;
  }
  return data;
}

contextBridge.exposeInMainWorld('electronAPI', {
  // --- API Server info ---
  getApiBaseUrl: () => 'http://localhost:4097',
  apiFetch: (method, path, body) => apiFetch(method, path, body),
  // OpenCode Server
  startServer: (config) => ipcRenderer.invoke('opencode:start-server', config),
  stopServer: () => ipcRenderer.invoke('opencode:stop-server'),
  getServerStatus: () => ipcRenderer.invoke('opencode:status'),

  // Prompt Queue
  addPrompts: (prompts) => ipcRenderer.invoke('queue:add-prompts', prompts),
  startQueue: () => ipcRenderer.invoke('queue:start'),
  pauseQueue: () => ipcRenderer.invoke('queue:pause'),
  stopQueue: () => ipcRenderer.invoke('queue:stop'),
  getQueueStatus: () => ipcRenderer.invoke('queue:status'),
  clearQueue: () => ipcRenderer.invoke('queue:clear'),
  removePrompt: (index) => ipcRenderer.invoke('queue:remove', index),
  getQueueEvents: () => ipcRenderer.invoke('queue:get-events'),

  // Dialogs
  openFileDialog: () => ipcRenderer.invoke('dialog:open-file'),
  openDirectoryDialog: () => ipcRenderer.invoke('dialog:open-directory'),

  // OpenCode Skills, Agents, Tools
  listSkills: () => ipcRenderer.invoke('opencode:list-skills'),
  listAgents: () => ipcRenderer.invoke('opencode:list-agents'),
  listToolIds: () => ipcRenderer.invoke('opencode:list-tool-ids'),

  // Queue Configuration (agent, model, tools, skills)
  setQueueConfig: (config) => ipcRenderer.invoke('queue:set-config', config),
  getQueueConfig: () => ipcRenderer.invoke('queue:get-config'),

  // Token/Quota Monitoring
  getTokenStatus: () => ipcRenderer.invoke('token:get-status'),
  resetTokenStatus: () => ipcRenderer.invoke('token:reset'),

  // VPN Control
  getVpnStatus: () => ipcRenderer.invoke('vpn:status'),
  switchVpn: () => ipcRenderer.invoke('vpn:switch'),
  disconnectVpn: () => ipcRenderer.invoke('vpn:disconnect'),
  reconnectVpn: () => ipcRenderer.invoke('vpn:reconnect'),

  // Theme (light/dark)
  setThemeSource: (source) => ipcRenderer.invoke('theme:set-source', source),

  // Template Engine
  setTemplateVariables: (vars) => ipcRenderer.invoke('template:set-variables', vars),
  getTemplateVariables: () => ipcRenderer.invoke('template:get-variables'),
  clearTemplateVariables: () => ipcRenderer.invoke('template:clear-variables'),
  renderTemplate: (template, overrides) => ipcRenderer.invoke('template:render', template, overrides),
  extractTemplateVariables: (template) => ipcRenderer.invoke('template:extract-variables', template),
  saveTemplate: (name, template, description) => ipcRenderer.invoke('template:save', name, template, description),
  listTemplates: () => ipcRenderer.invoke('template:list'),
  getTemplate: (name) => ipcRenderer.invoke('template:get', name),
  deleteTemplate: (name) => ipcRenderer.invoke('template:delete', name),
  batchRenderTemplates: (prompts, overrides) => ipcRenderer.invoke('template:batch-render', prompts, overrides)
});
