import type { AgentConfig, AppSettings, BootstrapData, ProjectRecord, WorkflowTemplate } from './types';

async function expectOk(response: Response, message: string) {
  if (response.ok) return;
  const text = await response.text();
  throw new Error(`${message}: ${response.status} ${text}`);
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function jsonRequest(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export async function fetchBootstrap(): Promise<BootstrapData> {
  const response = await fetch('/api/bootstrap');
  await expectOk(response, 'לא ניתן לטעון את נתוני סביבת העבודה');
  return readJson<BootstrapData>(response);
}

export async function fetchProjects(): Promise<{ projects: ProjectRecord[]; settings: AppSettings }> {
  const response = await fetch('/api/projects');
  await expectOk(response, 'לא ניתן לטעון פרויקטים');
  return readJson(response);
}

export async function createProject(name: string, templateId: string): Promise<ProjectRecord> {
  const response = await fetch('/api/projects', jsonRequest('POST', { name, templateId }));
  await expectOk(response, 'לא ניתן ליצור פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function importLegacyProject(legacyState: unknown): Promise<ProjectRecord> {
  const response = await fetch('/api/projects/import', jsonRequest('POST', { legacyState }));
  await expectOk(response, 'לא ניתן לייבא סביבת עבודה קיימת');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function importProject(payload: unknown): Promise<ProjectRecord> {
  const response = await fetch('/api/projects/import', jsonRequest('POST', payload));
  await expectOk(response, 'לא ניתן לייבא פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function loadProject(projectId: string): Promise<ProjectRecord> {
  const response = await fetch(`/api/projects/${projectId}`);
  await expectOk(response, 'לא ניתן לטעון פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function saveProject(project: ProjectRecord): Promise<ProjectRecord> {
  const response = await fetch(`/api/projects/${project.id}`, jsonRequest('PUT', project));
  await expectOk(response, 'לא ניתן לשמור פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function duplicateProject(projectId: string, name: string): Promise<ProjectRecord> {
  const response = await fetch(`/api/projects/${projectId}/duplicate`, jsonRequest('POST', { name }));
  await expectOk(response, 'לא ניתן לשכפל פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function archiveProject(projectId: string, archived: boolean): Promise<ProjectRecord> {
  const response = await fetch(`/api/projects/${projectId}/archive`, jsonRequest('POST', { archived }));
  await expectOk(response, 'לא ניתן לעדכן ארכיון פרויקט');
  const data = await readJson<{ project: ProjectRecord }>(response);
  return data.project;
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
  await expectOk(response, 'לא ניתן למחוק פרויקט');
}

export async function exportProject(projectId: string): Promise<unknown> {
  const response = await fetch(`/api/projects/${projectId}/export`);
  await expectOk(response, 'לא ניתן לייצא פרויקט');
  return response.json();
}

export async function saveWorkflowTemplate(template: WorkflowTemplate): Promise<WorkflowTemplate> {
  const response = await fetch(`/api/workflow-templates/${template.id}`, jsonRequest('PUT', template));
  await expectOk(response, 'לא ניתן לשמור תבנית תהליך');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function createWorkflowTemplate(template: Partial<WorkflowTemplate>): Promise<WorkflowTemplate> {
  const response = await fetch('/api/workflow-templates', jsonRequest('POST', template));
  await expectOk(response, 'לא ניתן ליצור תבנית תהליך');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function duplicateWorkflowTemplate(templateId: string, name: string): Promise<WorkflowTemplate> {
  const response = await fetch(`/api/workflow-templates/${templateId}/duplicate`, jsonRequest('POST', { name }));
  await expectOk(response, 'לא ניתן לשכפל תבנית תהליך');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function archiveWorkflowTemplate(templateId: string, archived: boolean): Promise<WorkflowTemplate> {
  const response = await fetch(`/api/workflow-templates/${templateId}/archive`, jsonRequest('POST', { archived }));
  await expectOk(response, 'לא ניתן לעדכן ארכיון תבנית');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function setDefaultWorkflowTemplate(templateId: string): Promise<WorkflowTemplate> {
  const response = await fetch(`/api/workflow-templates/${templateId}/default`, { method: 'POST' });
  await expectOk(response, 'לא ניתן להגדיר תבנית ברירת מחדל');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function deleteWorkflowTemplate(templateId: string): Promise<void> {
  const response = await fetch(`/api/workflow-templates/${templateId}`, { method: 'DELETE' });
  await expectOk(response, 'לא ניתן למחוק תבנית תהליך');
}

export async function importWorkflowTemplate(payload: unknown): Promise<WorkflowTemplate> {
  const response = await fetch('/api/workflow-templates/import', jsonRequest('POST', payload));
  await expectOk(response, 'לא ניתן לייבא תבנית תהליך');
  const data = await readJson<{ workflowTemplate: WorkflowTemplate }>(response);
  return data.workflowTemplate;
}

export async function saveCustomAgent(agent: AgentConfig): Promise<AgentConfig> {
  const response = await fetch(`/api/custom-agents/${agent.id}`, jsonRequest('PUT', agent));
  await expectOk(response, 'לא ניתן לשמור סוכן מותאם');
  const data = await readJson<{ customAgent: AgentConfig }>(response);
  return data.customAgent;
}

export async function saveBuiltinAgentOverride(agent: AgentConfig): Promise<AgentConfig> {
  const response = await fetch(`/api/builtin-agents/${agent.id}/override`, jsonRequest('POST', agent));
  await expectOk(response, 'לא ניתן לשמור סוכן');
  const data = await readJson<{ builtinAgent: AgentConfig }>(response);
  return data.builtinAgent;
}

export async function resetBuiltinAgentOverride(agentId: string): Promise<AgentConfig> {
  const response = await fetch(`/api/builtin-agents/${agentId}/reset`, { method: 'POST' });
  await expectOk(response, 'לא ניתן לאפס סוכן');
  const data = await readJson<{ builtinAgent: AgentConfig }>(response);
  return data.builtinAgent;
}

export async function createCustomAgent(agent: Partial<AgentConfig>): Promise<AgentConfig> {
  const response = await fetch('/api/custom-agents', jsonRequest('POST', agent));
  await expectOk(response, 'לא ניתן ליצור סוכן מותאם');
  const data = await readJson<{ customAgent: AgentConfig }>(response);
  return data.customAgent;
}

export async function archiveCustomAgent(agentId: string, archived: boolean): Promise<AgentConfig> {
  const response = await fetch(`/api/custom-agents/${agentId}/archive`, jsonRequest('POST', { archived }));
  await expectOk(response, 'לא ניתן לעדכן ארכיון סוכן');
  const data = await readJson<{ customAgent: AgentConfig }>(response);
  return data.customAgent;
}

export async function deleteCustomAgent(agentId: string): Promise<void> {
  const response = await fetch(`/api/custom-agents/${agentId}`, { method: 'DELETE' });
  await expectOk(response, 'לא ניתן למחוק סוכן מותאם');
}

export async function importCustomAgent(payload: unknown): Promise<AgentConfig> {
  const response = await fetch('/api/custom-agents/import', jsonRequest('POST', payload));
  await expectOk(response, 'לא ניתן לייבא סוכן מותאם');
  const data = await readJson<{ customAgent: AgentConfig }>(response);
  return data.customAgent;
}
