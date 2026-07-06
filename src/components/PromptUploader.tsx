'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { TemplateManager } from './TemplateManager';
import { SkillsPluginsPanel, type QueueConfig } from './SkillsPluginsPanel';
import { Plus, Upload, FileText, Layers, X, Sparkles, Puzzle } from 'lucide-react';

interface PromptItem {
  text: string;
  label?: string;
}

interface ExtendedPromptItem extends PromptItem {
  agent?: string;
  model?: string;
  tools?: Record<string, boolean>;
  skillRefs?: string[];
}

interface PromptUploaderProps {
  onAdd: (prompts: ExtendedPromptItem[]) => void;
}

export function PromptUploader({ onAdd }: PromptUploaderProps) {
  const [textInput, setTextInput] = useState('');
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSkillsPlugins, setShowSkillsPlugins] = useState(false);
  const [queueConfig, setQueueConfig] = useState<QueueConfig>({
    agent: null,
    model: null,
    tools: null,
    skillRefs: []
  });

  const handleAddText = () => {
    if (!textInput.trim()) return;
    
    // Split by double newlines or numbered lists
    const newPrompts = textInput
      .split(/\n\n|\d+\.\s+/)
      .map(p => p.trim())
      .filter(p => p.length > 0)
      .map(text => ({ text }));
    
    setPrompts([...prompts, ...newPrompts]);
    setTextInput('');
  };

  const handleFileUpload = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    const result = await api.openFileDialog();
    if (result.canceled) return;

    for (const filePath of result.filePaths) {
      try {
        const response = await fetch(`file://${filePath}`);
        const text = await response.text();
        
        // Parse based on file type
        if (filePath.endsWith('.json')) {
          const data = JSON.parse(text);
          if (Array.isArray(data)) {
            setPrompts([...prompts, ...data.map((item: any) => ({
              text: typeof item === 'string' ? item : item.text || JSON.stringify(item),
              label: item.label
            }))]);
          }
        } else if (filePath.endsWith('.csv')) {
          // CSV template - apply to each row
          const csvData = await api.parseCSVTemplate(text);
          const template = prompts[0]?.text || '';
          if (template) {
            const rendered = await api.generateFromCSV(template, csvData);
            setPrompts([...prompts, ...rendered]);
          }
        } else {
          // Text file - split by double newlines
          const newPrompts = text
            .split(/\n\n/)
            .map(p => p.trim())
            .filter(p => p.length > 0)
            .map(text => ({ text }));
          setPrompts([...prompts, ...newPrompts]);
        }
      } catch (err) {
        alert(`Failed to read file: ${err}`);
      }
    }
  };

  const handleRemovePrompt = (index: number) => {
    setPrompts(prompts.filter((_, i) => i !== index));
  };

  const handleSubmitAll = async () => {
    if (prompts.length === 0) return;

    // Apply the session config to each prompt
    const extendedPrompts: ExtendedPromptItem[] = prompts.map(p => ({
      ...p,
      agent: queueConfig.agent || undefined,
      model: queueConfig.model || undefined,
      tools: queueConfig.tools || undefined,
      skillRefs: queueConfig.skillRefs?.length ? queueConfig.skillRefs : undefined
    }));

    // Persist config to the queue backend
    const api = (window as any).electronAPI;
    if (api && queueConfig) {
      await api.setQueueConfig(queueConfig);
    }

    onAdd(extendedPrompts);
    setPrompts([]);
  };

  const handleApplyTemplate = async (template: string, variables: Record<string, string>) => {
    const api = (window as any).electronAPI;
    if (!api) return;
    const rendered = await api.renderTemplate(template, variables);
    setTextInput(prev => prev ? `${prev}\n\n${rendered}` : rendered);
  };

  const hasConfig = queueConfig.agent || queueConfig.model || (queueConfig.skillRefs?.length > 0);

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2.5">
          <div className="size-7 rounded-md bg-primary/15 flex items-center justify-center">
            <FileText className="size-3.5 text-primary" />
          </div>
          <h2 className="text-base font-semibold">Add Prompts</h2>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={() => setShowSkillsPlugins(!showSkillsPlugins)}
            variant={(showSkillsPlugins || hasConfig) ? 'default' : 'outline'}
            size="sm"
            className="gap-1.5"
          >
            <Puzzle className="size-3.5" />
            Skills
            {hasConfig && <Badge variant="secondary" className="ml-0.5 text-[10px] px-1 py-0 h-4">on</Badge>}
          </Button>
          <Button
            onClick={() => setShowTemplates(!showTemplates)}
            variant={showTemplates ? 'default' : 'outline'}
            size="sm"
            className="gap-1.5"
          >
            <Layers className="size-3.5" />
            {showTemplates ? 'Hide' : 'Templates'}
          </Button>
        </div>
      </div>
      
      <div className="space-y-4">
        {/* Skills & Plugins Configuration */}
        {showSkillsPlugins && (
          <div className="animate-fade-in-down">
            <SkillsPluginsPanel
              config={queueConfig}
              onChange={setQueueConfig}
            />
          </div>
        )}

        {/* Template Manager */}
        {showTemplates && (
          <div className="animate-fade-in-down">
            <TemplateManager onApplyTemplate={handleApplyTemplate} />
          </div>
        )}

        {/* Text Input */}
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-muted-foreground">
            Enter prompts <span className="font-normal">(separate with double newlines or numbered list)</span>
          </Label>
          <Textarea
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="1. Create a REST API for user authentication&#10;&#10;2. Add input validation and error handling&#10;&#10;3. Write unit tests for the API endpoints"
            className="min-h-36 resize-y text-sm placeholder:text-muted-foreground/50"
          />
        </div>

        {/* Action buttons */}
        <div className="flex gap-3">
          <Button onClick={handleAddText} className="gap-1.5">
            <Plus className="size-3.5" />
            Add to Queue
          </Button>
          <Button onClick={handleFileUpload} variant="secondary" className="gap-1.5">
            <Upload className="size-3.5" />
            Upload File
          </Button>
        </div>

        {/* Pending Prompts */}
        {prompts.length > 0 && (
          <div className="mt-6 pt-4 border-t border-border/50 animate-fade-in-up">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <h3 className="text-sm font-medium">Pending Prompts</h3>
                <Badge variant="outline" className="ml-1 text-xs">{prompts.length}</Badge>
              </div>
              <Button onClick={handleSubmitAll} size="sm" className="gap-1.5">
                <Plus className="size-3.5" />
                Add All to Queue
              </Button>
            </div>
            
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {prompts.map((prompt, index) => (
                <Card
                  key={index}
                  size="sm"
                  className="animate-fade-in-up group/card hover:bg-muted/50 transition-colors"
                  style={{ animationDelay: `${index * 40}ms` }}
                >
                  <CardContent className="flex items-start justify-between gap-3 py-3">
                    <p className="text-xs flex-1 leading-relaxed text-foreground/80">
                      {prompt.text.substring(0, 200)}
                      {prompt.text.length > 200 && (
                        <span className="text-muted-foreground">...</span>
                      )}
                    </p>
                    <Button
                      onClick={() => handleRemovePrompt(index)}
                      variant="ghost"
                      size="xs"
                      className="shrink-0 text-muted-foreground opacity-0 group-hover/card:opacity-100 transition-opacity hover:text-destructive"
                    >
                      <X className="size-3" />
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
