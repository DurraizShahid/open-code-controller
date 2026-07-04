class TemplateEngine {
  constructor() {
    this.variables = {};
    this.templates = new Map();
  }

  setVariable(name, value) {
    this.variables[name] = value;
  }

  setVariables(vars) {
    Object.assign(this.variables, vars);
  }

  getVariable(name) {
    return this.variables[name];
  }

  getAllVariables() {
    return { ...this.variables };
  }

  clearVariables() {
    this.variables = {};
  }

  // Parse template and replace {{variable}} placeholders
  render(template, overrides = {}) {
    const vars = { ...this.variables, ...overrides };
    
    return template.replace(/\{\{(\w+)\}\}/g, (match, name) => {
      if (name in vars) {
        return vars[name];
      }
      // Return original placeholder if variable not found
      return match;
    });
  }

  // Extract variables from template
  extractVariables(template) {
    const matches = template.match(/\{\{(\w+)\}\}/g) || [];
    return [...new Set(matches.map(m => m.slice(2, -2)))];
  }

  // Validate template has all required variables
  validate(template, requiredVars = []) {
    const templateVars = this.extractVariables(template);
    const missing = requiredVars.filter(v => !templateVars.includes(v));
    
    return {
      valid: missing.length === 0,
      templateVars,
      missing
    };
  }

  // Save a named template
  saveTemplate(name, template, description = '') {
    this.templates.set(name, {
      template,
      description,
      variables: this.extractVariables(template),
      createdAt: new Date().toISOString()
    });
  }

  // Get a named template
  getTemplate(name) {
    return this.templates.get(name);
  }

  // List all saved templates
  listTemplates() {
    const list = [];
    for (const [name, data] of this.templates) {
      list.push({ name, ...data });
    }
    return list;
  }

  // Delete a saved template
  deleteTemplate(name) {
    return this.templates.delete(name);
  }

  // Batch render multiple prompts with variables
  batchRender(prompts, overrides = {}) {
    return prompts.map(prompt => ({
      ...prompt,
      text: this.render(prompt.text, overrides)
    }));
  }

  // Parse a CSV-like template file
  parseCSVTemplate(content) {
    const lines = content.split('\n').filter(l => l.trim());
    if (lines.length === 0) return [];

    // First line is headers
    const headers = lines[0].split(',').map(h => h.trim());
    
    return lines.slice(1).map(line => {
      const values = line.split(',').map(v => v.trim());
      const row = {};
      headers.forEach((header, i) => {
        row[header] = values[i] || '';
      });
      return row;
    });
  }

  // Generate prompts from CSV template
  generateFromCSV(template, csvData) {
    return csvData.map(row => ({
      text: this.render(template, row),
      variables: row
    }));
  }
}

module.exports = { TemplateEngine };
