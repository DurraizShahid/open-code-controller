'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Layers, Save, Trash2, FileText, Variable, Play } from 'lucide-react';

interface Template {
  name: string;
  template: string;
  description: string;
  variables: string[];
  createdAt: string;
}

interface TemplateManagerProps {
  onApplyTemplate: (template: string, variables: Record<string, string>) => void;
}

export function TemplateManager({ onApplyTemplate }: TemplateManagerProps) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateText, setNewTemplateText] = useState('');
  const [newTemplateDesc, setNewTemplateDesc] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [showSaveForm, setShowSaveForm] = useState(false);

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api) return;
    loadTemplates();
    loadVariables();
  }, []);

  const loadTemplates = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    const list = await api.listTemplates();
    setTemplates(list);
  };

  const loadVariables = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    const vars = await api.getTemplateVariables();
    setVariables(vars);
  };

  const handleSaveTemplate = async () => {
    if (!newTemplateName || !newTemplateText) return;
    const api = (window as any).electronAPI;
    if (!api) return;
    
    await api.saveTemplate(
      newTemplateName,
      newTemplateText,
      newTemplateDesc
    );
    
    setNewTemplateName('');
    setNewTemplateText('');
    setNewTemplateDesc('');
    setShowSaveForm(false);
    loadTemplates();
  };

  const handleDeleteTemplate = async (name: string) => {
    if (confirm(`Delete template "${name}"?`)) {
      const api = (window as any).electronAPI;
      if (!api) return;
      await api.deleteTemplate(name);
      if (selectedTemplate?.name === name) {
        setSelectedTemplate(null);
      }
      loadTemplates();
    }
  };

  const handleSelectTemplate = (template: Template) => {
    setSelectedTemplate(template);
  };

  const handleUpdateVariable = (name: string, value: string) => {
    setVariables(prev => ({ ...prev, [name]: value }));
  };

  const handleApplyTemplate = () => {
    if (selectedTemplate) {
      onApplyTemplate(selectedTemplate.template, variables);
    }
  };

  const handleSaveVariables = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.setTemplateVariables(variables);
  };

  return (
    <div className="rounded-lg bg-muted/70 p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-primary" />
          <h3 className="text-sm font-medium">Templates</h3>
        </div>
        <Button
          onClick={() => setShowSaveForm(!showSaveForm)}
          variant={showSaveForm ? 'outline' : 'default'}
          size="sm"
          className="gap-1.5"
        >
          <Save className="size-3.5" />
          {showSaveForm ? 'Cancel' : 'New Template'}
        </Button>
      </div>

      {/* Save Form */}
      {showSaveForm && (
        <Card size="sm" className="mb-4 ring-primary/10 animate-fade-in-down">
          <CardContent className="space-y-3 pt-3">
            <Input
              type="text"
              placeholder="Template name"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              className="h-8 text-xs"
            />
            <Textarea
              placeholder="Template text with {{variable}} placeholders"
              value={newTemplateText}
              onChange={(e) => setNewTemplateText(e.target.value)}
              className="min-h-24 text-xs"
            />
            <Input
              type="text"
              placeholder="Description (optional)"
              value={newTemplateDesc}
              onChange={(e) => setNewTemplateDesc(e.target.value)}
              className="h-8 text-xs"
            />
            <Button
              onClick={handleSaveTemplate}
              disabled={!newTemplateName || !newTemplateText}
              size="sm"
              className="gap-1.5"
            >
              <Save className="size-3.5" />
              Save Template
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Template List */}
      {templates.length > 0 && (
        <div className="mb-4">
          <Label className="mb-2 block text-xs text-muted-foreground font-medium">
            Saved Templates
          </Label>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {templates.map((t) => (
              <Card
                key={t.name}
                size="sm"
                className={`cursor-pointer transition-all hover:bg-muted/80 ${
                  selectedTemplate?.name === t.name
                    ? 'ring-2 ring-primary/40 bg-primary/5'
                    : 'ring-1 ring-foreground/5'
                }`}
                onClick={() => handleSelectTemplate(t)}
              >
                <CardContent className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <FileText className="size-3 text-primary/60" />
                        <p className="text-xs font-medium truncate">{t.name}</p>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 truncate flex items-center gap-1">
                        <Variable className="size-2.5" />
                        {t.variables.join(', ') || 'no variables'}
                      </p>
                    </div>
                    <Button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteTemplate(t.name);
                      }}
                      variant="ghost"
                      size="xs"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Variable Editor */}
      {selectedTemplate && (
        <Card size="sm" className="ring-primary/10 animate-fade-in-up">
          <CardContent className="space-y-3 pt-3">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Variable className="size-3" />
              <span className="font-medium">Variables for</span>
              <span className="text-foreground">"{selectedTemplate.name}"</span>
            </div>
            
            {selectedTemplate.variables.length === 0 ? (
              <p className="text-xs text-muted-foreground/70">No variables in this template</p>
            ) : (
              <div className="space-y-2">
                {selectedTemplate.variables.map((varName) => (
                  <div key={varName} className="flex items-center gap-2">
                    <Label className="w-28 shrink-0 text-xs text-muted-foreground">{varName}:</Label>
                    <Input
                      type="text"
                      value={variables[varName] || ''}
                      onChange={(e) => handleUpdateVariable(varName, e.target.value)}
                      className="h-7 text-xs"
                      placeholder={`Enter ${varName}`}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <Button
                onClick={handleSaveVariables}
                variant="outline"
                size="sm"
                className="gap-1.5"
              >
                <Save className="size-3.5" />
                Save Variables
              </Button>
              <Button
                onClick={handleApplyTemplate}
                size="sm"
                className="gap-1.5"
              >
                <Play className="size-3.5" />
                Apply Template
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
