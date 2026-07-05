'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { TemplateManager } from './TemplateManager';
import { SkillsPluginsPanel, type QueueConfig } from './SkillsPluginsPanel';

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

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-semibold text-green-400">Add Prompts</h2>
        <div className="flex gap-2">
          <Button
            onClick={() => setShowSkillsPlugins(!showSkillsPlugins)}
            variant={(showSkillsPlugins || queueConfig.agent || queueConfig.model || queueConfig.skillRefs?.length) ? 'default' : 'outline'}
            size="sm"
          >
            Skills & Plugins
          </Button>
          <Button
            onClick={() => setShowTemplates(!showTemplates)}
            variant="outline"
            size="sm"
          >
            {showTemplates ? 'Hide Templates' : 'Templates'}
          </Button>
        </div>
      </div>
      
      <div className="space-y-4">
        {/* Skills & Plugins Configuration */}
        {showSkillsPlugins && (
          <SkillsPluginsPanel
            config={queueConfig}
            onChange={setQueueConfig}
          />
        )}

        {/* Template Manager */}
        {showTemplates && (
          <TemplateManager onApplyTemplate={handleApplyTemplate} />
        )}

        <div className="space-y-2">
          <Label>
            Enter prompts (separate with double newlines or numbered list)
          </Label>
          <Textarea
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="1. Create a REST API for user authentication&#10;&#10;2. Add input validation and error handling&#10;&#10;3. Write unit tests for the API endpoints"
            className="min-h-40"
          />
        </div>

        <div className="flex gap-4">
          <Button onClick={handleAddText}>
            Add to Queue
          </Button>
          <Button onClick={handleFileUpload} variant="secondary">
            Upload File
          </Button>
        </div>

        {prompts.length > 0 && (
          <div className="mt-6">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-lg font-medium">Pending Prompts ({prompts.length})</h3>
              <Button onClick={handleSubmitAll}>
                Add All to Queue
              </Button>
            </div>
            
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {prompts.map((prompt, index) => (
                <Card key={index} size="sm">
                  <CardContent className="flex justify-between items-start gap-4">
                    <p className="text-sm flex-1 whitespace-pre-wrap">
                      {prompt.text.substring(0, 200)}
                      {prompt.text.length > 200 && '...'}
                    </p>
                    <Button
                      onClick={() => handleRemovePrompt(index)}
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive shrink-0"
                    >
                      Remove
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
