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
import { Puzzle, Bot, Cpu, Wrench, RefreshCw, Eye, EyeOff, Eraser } from 'lucide-react';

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
    <div className="rounded-lg bg-muted/70 p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Puzzle className="size-4 text-primary" />
          <h3 className="text-sm font-medium">Skills &amp; Plugins</h3>
          {hasConfig && (
            <Badge variant="default" className="text-[10px] px-1.5 py-0 h-4">configured</Badge>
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
            size="xs"
            className="gap-1 text-muted-foreground"
            title="Clear all skills/plugins config"
          >
            <Eraser className="size-3" />
            Clear
          </Button>
          <Button
            onClick={() => setExpanded(!expanded)}
            variant="default"
            size="sm"
            className="gap-1.5"
          >
            {expanded ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {expanded ? 'Collapse' : 'Configure'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4 animate-fade-in-down">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
              <RefreshCw className="size-3.5 animate-spin" />
              Loading available agents, skills, and tools...
            </div>
          ) : (
            <>
              {/* Agent Selection */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Bot className="size-3" />
                  Agent
                </Label>
                {agents.length > 0 ? (
                  <Select
                    value={config.agent || ''}
                    onValueChange={handleAgentChange}
                  >
                    <SelectTrigger className="w-full h-8 text-xs">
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
                    className="h-8 text-xs"
                  />
                )}
              </div>

              {/* Model Override */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Cpu className="size-3" />
                  Model <span className="font-normal text-muted-foreground/60">(override, optional)</span>
                </Label>
                <Input
                  type="text"
                  value={config.model || ''}
                  onChange={(e) => handleModelChange(e.target.value)}
                  placeholder="e.g., anthropic/claude-3-5-sonnet-20241022"
                  className="h-8 text-xs"
                />
              </div>

              {/* Skills Selection */}
              {skills.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Puzzle className="size-3" />
                    Skills <span className="font-normal text-muted-foreground/60">(reference in prompts)</span>
                  </Label>
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                    {skills.map((skill) => {
                      const enabled = config.skillRefs?.includes(skill) || false;
                      return (
                        <label key={skill} className="flex items-center gap-2.5 cursor-pointer rounded-md px-2 py-1.5 hover:bg-muted/80 transition-colors">
                          <Checkbox
                            checked={enabled}
                            onCheckedChange={(checked: boolean) => handleSkillToggle(skill, checked)}
                            className="size-3.5"
                          />
                          <span className="text-xs">{skill}</span>
                        </label>
                      );
                    })}
                  </div>
                  {config.skillRefs && config.skillRefs.length > 0 && (
                    <p className="text-[11px] text-muted-foreground/70">
                      Skill references will be injected as context before each prompt
                    </p>
                  )}
                </div>
              )}

              {/* Tools / Plugins Toggle */}
              {toolIds.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Wrench className="size-3" />
                    Tools &amp; Plugins
                  </Label>
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                    {toolIds.map((toolId) => {
                      const tools = config.tools || {};
                      // Show all tools; if not explicitly set, default to enabled
                      const enabled = toolId in tools ? tools[toolId] : true;
                      return (
                        <label key={toolId} className="flex items-center gap-2.5 cursor-pointer rounded-md px-2 py-1.5 hover:bg-muted/80 transition-colors">
                          <Checkbox
                            checked={enabled}
                            onCheckedChange={(checked: boolean) => handleToolToggle(toolId, checked)}
                            className="size-3.5"
                          />
                          <span className="text-xs">{toolId}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground/70">
                    Disable a tool to prevent the agent from using it
                  </p>
                </div>
              )}

              {/* Refresh button */}
              <Button
                onClick={fetchData}
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
              >
                <RefreshCw className="size-3.5" />
                Refresh from server
              </Button>
            </>
          )}
        </div>
      )}

      {/* Summary when collapsed */}
      {!expanded && hasConfig && (
        <div className="text-xs text-muted-foreground space-y-0.5 mt-1">
          {config.agent && (
            <span className="flex items-center gap-1">
              <Bot className="size-3 text-primary/60" />
              Agent: <span className="text-foreground">{config.agent}</span>
            </span>
          )}
          {config.model && (
            <span className="flex items-center gap-1">
              <Cpu className="size-3 text-primary/60" />
              Model: <span className="text-foreground">{config.model}</span>
            </span>
          )}
          {config.skillRefs && config.skillRefs.length > 0 && (
            <span className="flex items-center gap-1">
              <Puzzle className="size-3 text-primary/60" />
              Skills: <span className="text-foreground">{config.skillRefs.join(', ')}</span>
            </span>
          )}
          {config.tools && Object.keys(config.tools).length > 0 && (
            <span className="flex items-center gap-1">
              <Wrench className="size-3 text-primary/60" />
              Tools: <span className="text-foreground">{Object.keys(config.tools).length} configured</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
