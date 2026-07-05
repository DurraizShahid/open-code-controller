const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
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

  // OpenCode Skills, Agents, Tools
  listSkills: () => ipcRenderer.invoke('opencode:list-skills'),
  listAgents: () => ipcRenderer.invoke('opencode:list-agents'),
  listToolIds: () => ipcRenderer.invoke('opencode:list-tool-ids'),

  // Queue Configuration (agent, model, tools, skills)
  setQueueConfig: (config) => ipcRenderer.invoke('queue:set-config', config),
  getQueueConfig: () => ipcRenderer.invoke('queue:get-config'),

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
