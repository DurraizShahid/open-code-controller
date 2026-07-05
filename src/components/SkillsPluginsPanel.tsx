'use client';

import { useState, useEffect, useCallback } from 'react';

export interface QueueConfig {
  agent: string | null;
  model: string | null;
  tools: Record<string, boolean> | null;
  skillRefs: string[];
}

interface SkillsPluginsPanelProps {
  config: QueueConfig;
  onChange: (config: QueueConfig) => void;
}

export function SkillsPluginsPanel({ config, onChange }: SkillsPluginsPanelProps) {
  const [agents, setAgents] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [toolIds, setToolIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const fetchData = useCallback(async () => {
    const api = (window as any).electronAPI;
    if (!api) return;

    setLoading(true);
    try {
      const [agentsData, skillsData, toolsData] = await Promise.all([
        api.listAgents().catch(() => []),
        api.listSkills().catch(() => []),
        api.listToolIds().catch(() => []),
      ]);

      // Agents can come as array of strings or objects with name property
      const agentList = Array.isArray(agentsData)
        ? agentsData.map((a: any) => (typeof a === 'string' ? a : a.name || a.id))
        : [];
      // Skills can come as array of objects with name property or strings
      const skillList = Array.isArray(skillsData)
        ? skillsData.map((s: any) => (typeof s === 'string' ? s : s.name || s.id))
        : [];
      // Tool IDs come as array of strings
      const toolList = Array.isArray(toolsData)
        ? toolsData.map((t: any) => (typeof t === 'string' ? t : t.id || t.name))
        : [];

      setAgents(agentList.filter(Boolean));
      setSkills(skillList.filter(Boolean));
      setToolIds(toolList.filter(Boolean));
    } catch (err) {
      console.error('Failed to fetch skills/plugins data:', err);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (expanded) {
      fetchData();
    }
  }, [expanded, fetchData]);

  const handleAgentChange = (agent: string) => {
    onChange({ ...config, agent: agent || null });
  };

  const handleModelChange = (model: string) => {
    onChange({ ...config, model: model || null });
  };

  const handleToolToggle = (toolId: string, enabled: boolean) => {
    const tools = { ...(config.tools || {}), [toolId]: enabled };
    onChange({ ...config, tools });
  };

  const handleSkillToggle = (skillName: string, enabled: boolean) => {
    const skillRefs = enabled
      ? [...(config.skillRefs || []), skillName]
      : (config.skillRefs || []).filter(s => s !== skillName);
    onChange({ ...config, skillRefs });
  };

  const hasConfig = config.agent || config.model || (config.tools && Object.keys(config.tools).length > 0) || (config.skillRefs && config.skillRefs.length > 0);

  return (
    <div className="bg-gray-700 rounded p-4">
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center space-x-2">
          <h3 className="text-md font-medium text-green-400">Skills & Plugins</h3>
          {hasConfig && (
            <span className="text-xs bg-green-600 px-2 py-0.5 rounded-full">configured</span>
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => onChange({
              agent: null,
              model: null,
              tools: null,
              skillRefs: []
            })}
            className="text-xs px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded"
            title="Clear all skills/plugins config"
          >
            Clear
          </button>
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-sm px-3 py-1 bg-blue-600 hover:bg-blue-700 rounded"
          >
            {expanded ? 'Collapse' : 'Configure'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4">
          {loading ? (
            <div className="text-sm text-gray-400">Loading available agents, skills, and tools...</div>
          ) : (
            <>
              {/* Agent Selection */}
              <div>
                <label className="block text-sm text-gray-400 mb-1">Agent</label>
                {agents.length > 0 ? (
                  <select
                    value={config.agent || ''}
                    onChange={(e) => handleAgentChange(e.target.value)}
                    className="w-full bg-gray-600 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    <option value="">Default agent</option>
                    {agents.map((agent) => (
                      <option key={agent} value={agent}>{agent}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={config.agent || ''}
                    onChange={(e) => handleAgentChange(e.target.value)}
                    placeholder="Agent name (e.g., build, plan)"
                    className="w-full bg-gray-600 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                )}
              </div>

              {/* Model Override */}
              <div>
                <label className="block text-sm text-gray-400 mb-1">
                  Model <span className="text-gray-500">(override, optional)</span>
                </label>
                <input
                  type="text"
                  value={config.model || ''}
                  onChange={(e) => handleModelChange(e.target.value)}
                  placeholder="e.g., anthropic/claude-3-5-sonnet-20241022"
                  className="w-full bg-gray-600 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>

              {/* Skills Selection */}
              {skills.length > 0 && (
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Skills <span className="text-gray-500">(reference in prompts)</span>
                  </label>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {skills.map((skill) => {
                      const enabled = config.skillRefs?.includes(skill) || false;
                      return (
                        <label key={skill} className="flex items-center space-x-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => handleSkillToggle(skill, e.target.checked)}
                            className="rounded bg-gray-600 border-gray-500"
                          />
                          <span className="text-sm">{skill}</span>
                        </label>
                      );
                    })}
                  </div>
                  {config.skillRefs && config.skillRefs.length > 0 && (
                    <p className="text-xs text-gray-500 mt-1">
                      Skill references will be injected as context before each prompt
                    </p>
                  )}
                </div>
              )}

              {/* Tools / Plugins Toggle */}
              {toolIds.length > 0 && (
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Tools & Plugins <span className="text-gray-500">(enable/disable)</span>
                  </label>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {toolIds.map((toolId) => {
                      const tools = config.tools || {};
                      // Show all tools; if not explicitly set, default to enabled
                      const enabled = toolId in tools ? tools[toolId] : true;
                      return (
                        <label key={toolId} className="flex items-center space-x-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => handleToolToggle(toolId, e.target.checked)}
                            className="rounded bg-gray-600 border-gray-500"
                          />
                          <span className="text-sm">{toolId}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Disable a tool to prevent the agent from using it
                  </p>
                </div>
              )}

              {/* Refresh button */}
              <button
                onClick={fetchData}
                className="text-xs px-3 py-1 bg-gray-600 hover:bg-gray-500 rounded"
              >
                Refresh from server
              </button>
            </>
          )}
        </div>
      )}

      {/* Summary when collapsed */}
      {!expanded && hasConfig && (
        <div className="text-xs text-gray-400 space-y-1">
          {config.agent && <p>Agent: <span className="text-gray-300">{config.agent}</span></p>}
          {config.model && <p>Model: <span className="text-gray-300">{config.model}</span></p>}
          {config.skillRefs && config.skillRefs.length > 0 && (
            <p>Skills: <span className="text-gray-300">{config.skillRefs.join(', ')}</span></p>
          )}
          {config.tools && Object.keys(config.tools).length > 0 && (
            <p>Tools configured: <span className="text-gray-300">{Object.keys(config.tools).length}</span></p>
          )}
        </div>
      )}
    </div>
  );
}
