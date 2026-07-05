'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';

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
    <div className="rounded-lg bg-muted p-4">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-medium text-green-400">Templates</h3>
        <Button
          onClick={() => setShowSaveForm(!showSaveForm)}
          variant={showSaveForm ? 'outline' : 'default'}
          size="sm"
        >
          {showSaveForm ? 'Cancel' : 'New Template'}
        </Button>
      </div>

      {/* Save Form */}
      {showSaveForm && (
        <Card size="sm" className="mb-4">
          <CardContent className="space-y-3">
            <Input
              type="text"
              placeholder="Template name"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
            />
            <Textarea
              placeholder="Template text with {{variable}} placeholders"
              value={newTemplateText}
              onChange={(e) => setNewTemplateText(e.target.value)}
              className="min-h-24"
            />
            <Input
              type="text"
              placeholder="Description (optional)"
              value={newTemplateDesc}
              onChange={(e) => setNewTemplateDesc(e.target.value)}
            />
            <Button
              onClick={handleSaveTemplate}
              disabled={!newTemplateName || !newTemplateText}
            >
              Save Template
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Template List */}
      {templates.length > 0 && (
        <div className="mb-4">
          <Label className="mb-2 block text-muted-foreground">Saved Templates</Label>
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {templates.map((t) => (
              <Card
                key={t.name}
                size="sm"
                className={`cursor-pointer hover:bg-accent ${
                  selectedTemplate?.name === t.name ? 'ring-2 ring-primary' : ''
                }`}
                onClick={() => handleSelectTemplate(t)}
              >
                <CardContent>
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm truncate">{t.name}</p>
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        Variables: {t.variables.join(', ') || 'none'}
                      </p>
                    </div>
                    <Button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteTemplate(t.name);
                      }}
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive shrink-0"
                    >
                      Delete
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
        <Card size="sm">
          <CardContent className="space-y-3">
            <Label className="text-muted-foreground">
              Variables for "{selectedTemplate.name}"
            </Label>
            
            {selectedTemplate.variables.length === 0 ? (
              <p className="text-sm text-muted-foreground">No variables in this template</p>
            ) : (
              <div className="space-y-2">
                {selectedTemplate.variables.map((varName) => (
                  <div key={varName} className="flex items-center gap-2">
                    <Label className="w-32 shrink-0 text-sm">{varName}:</Label>
                    <Input
                      type="text"
                      value={variables[varName] || ''}
                      onChange={(e) => handleUpdateVariable(varName, e.target.value)}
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
              >
                Save Variables
              </Button>
              <Button
                onClick={handleApplyTemplate}
                size="sm"
              >
                Apply Template
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
