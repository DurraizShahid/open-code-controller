'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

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

  const handleAgentChange = (agent: string | null) => {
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
    <div className="rounded-lg bg-muted p-4">
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-md font-medium text-green-400">Skills & Plugins</h3>
          {hasConfig && (
            <Badge variant="default" className="text-xs">configured</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => onChange({
              agent: null,
              model: null,
              tools: null,
              skillRefs: []
            })}
            variant="outline"
            size="sm"
            title="Clear all skills/plugins config"
          >
            Clear
          </Button>
          <Button
            onClick={() => setExpanded(!expanded)}
            variant="default"
            size="sm"
          >
            {expanded ? 'Collapse' : 'Configure'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4">
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading available agents, skills, and tools...</div>
          ) : (
            <>
              {/* Agent Selection */}
              <div className="space-y-2">
                <Label>Agent</Label>
                {agents.length > 0 ? (
                  <Select
                    value={config.agent || ''}
                    onValueChange={handleAgentChange}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Default agent" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Default agent</SelectItem>
                      {agents.map((agent) => (
                        <SelectItem key={agent} value={agent}>{agent}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    type="text"
                    value={config.agent || ''}
                    onChange={(e) => handleAgentChange(e.target.value)}
                    placeholder="Agent name (e.g., build, plan)"
                  />
                )}
              </div>

              {/* Model Override */}
              <div className="space-y-2">
                <Label>
                  Model <span className="text-muted-foreground font-normal">(override, optional)</span>
                </Label>
                <Input
                  type="text"
                  value={config.model || ''}
                  onChange={(e) => handleModelChange(e.target.value)}
                  placeholder="e.g., anthropic/claude-3-5-sonnet-20241022"
                />
              </div>

              {/* Skills Selection */}
              {skills.length > 0 && (
                <div className="space-y-2">
                  <Label>
                    Skills <span className="text-muted-foreground font-normal">(reference in prompts)</span>
                  </Label>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {skills.map((skill) => {
                      const enabled = config.skillRefs?.includes(skill) || false;
                      return (
                        <label key={skill} className="flex items-center gap-2 cursor-pointer">
                          <Checkbox
                            checked={enabled}
                            onCheckedChange={(checked: boolean) => handleSkillToggle(skill, checked)}
                          />
                          <span className="text-sm">{skill}</span>
                        </label>
                      );
                    })}
                  </div>
                  {config.skillRefs && config.skillRefs.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Skill references will be injected as context before each prompt
                    </p>
                  )}
                </div>
              )}

              {/* Tools / Plugins Toggle */}
              {toolIds.length > 0 && (
                <div className="space-y-2">
                  <Label>
                    Tools & Plugins <span className="text-muted-foreground font-normal">(enable/disable)</span>
                  </Label>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {toolIds.map((toolId) => {
                      const tools = config.tools || {};
                      // Show all tools; if not explicitly set, default to enabled
                      const enabled = toolId in tools ? tools[toolId] : true;
                      return (
                        <label key={toolId} className="flex items-center gap-2 cursor-pointer">
                          <Checkbox
                            checked={enabled}
                            onCheckedChange={(checked: boolean) => handleToolToggle(toolId, checked)}
                          />
                          <span className="text-sm">{toolId}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Disable a tool to prevent the agent from using it
                  </p>
                </div>
              )}

              {/* Refresh button */}
              <Button
                onClick={fetchData}
                variant="outline"
                size="sm"
              >
                Refresh from server
              </Button>
            </>
          )}
        </div>
      )}

      {/* Summary when collapsed */}
      {!expanded && hasConfig && (
        <div className="text-xs text-muted-foreground space-y-1">
          {config.agent && <p>Agent: <span className="text-foreground">{config.agent}</span></p>}
          {config.model && <p>Model: <span className="text-foreground">{config.model}</span></p>}
          {config.skillRefs && config.skillRefs.length > 0 && (
            <p>Skills: <span className="text-foreground">{config.skillRefs.join(', ')}</span></p>
          )}
          {config.tools && Object.keys(config.tools).length > 0 && (
            <p>Tools configured: <span className="text-foreground">{Object.keys(config.tools).length}</span></p>
          )}
        </div>
      )}
    </div>
  );
}
