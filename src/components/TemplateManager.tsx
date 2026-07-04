'use client';

import { useState, useEffect } from 'react';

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
    <div className="bg-gray-700 rounded p-4">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-medium text-green-400">Templates</h3>
        <button
          onClick={() => setShowSaveForm(!showSaveForm)}
          className="text-sm px-3 py-1 bg-blue-600 hover:bg-blue-700 rounded"
        >
          {showSaveForm ? 'Cancel' : 'New Template'}
        </button>
      </div>

      {/* Save Form */}
      {showSaveForm && (
        <div className="bg-gray-600 rounded p-4 mb-4 space-y-3">
          <input
            type="text"
            placeholder="Template name"
            value={newTemplateName}
            onChange={(e) => setNewTemplateName(e.target.value)}
            className="w-full bg-gray-700 rounded px-3 py-2 text-sm"
          />
          <textarea
            placeholder="Template text with {{variable}} placeholders"
            value={newTemplateText}
            onChange={(e) => setNewTemplateText(e.target.value)}
            className="w-full h-24 bg-gray-700 rounded px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Description (optional)"
            value={newTemplateDesc}
            onChange={(e) => setNewTemplateDesc(e.target.value)}
            className="w-full bg-gray-700 rounded px-3 py-2 text-sm"
          />
          <button
            onClick={handleSaveTemplate}
            disabled={!newTemplateName || !newTemplateText}
            className="px-4 py-2 bg-green-600 hover:bg-green-700 rounded disabled:opacity-50"
          >
            Save Template
          </button>
        </div>
      )}

      {/* Template List */}
      {templates.length > 0 && (
        <div className="mb-4">
          <h4 className="text-sm text-gray-400 mb-2">Saved Templates</h4>
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {templates.map((t) => (
              <div
                key={t.name}
                className={`bg-gray-600 rounded p-3 cursor-pointer hover:bg-gray-500 ${
                  selectedTemplate?.name === t.name ? 'ring-2 ring-green-500' : ''
                }`}
                onClick={() => handleSelectTemplate(t)}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-medium">{t.name}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Variables: {t.variables.join(', ') || 'none'}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTemplate(t.name);
                    }}
                    className="text-red-400 hover:text-red-300 text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Variable Editor */}
      {selectedTemplate && (
        <div className="bg-gray-600 rounded p-4">
          <h4 className="text-sm text-gray-400 mb-2">
            Variables for "{selectedTemplate.name}"
          </h4>
          
          {selectedTemplate.variables.length === 0 ? (
            <p className="text-sm text-gray-500">No variables in this template</p>
          ) : (
            <div className="space-y-2">
              {selectedTemplate.variables.map((varName) => (
                <div key={varName} className="flex items-center space-x-2">
                  <label className="text-sm text-gray-300 w-32">{varName}:</label>
                  <input
                    type="text"
                    value={variables[varName] || ''}
                    onChange={(e) => handleUpdateVariable(varName, e.target.value)}
                    className="flex-1 bg-gray-700 rounded px-3 py-1 text-sm"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex space-x-2">
            <button
              onClick={handleSaveVariables}
              className="px-3 py-1 bg-gray-600 hover:bg-gray-500 rounded text-sm"
            >
              Save Variables
            </button>
            <button
              onClick={handleApplyTemplate}
              className="px-3 py-1 bg-green-600 hover:bg-green-700 rounded text-sm"
            >
              Apply Template
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
