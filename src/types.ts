export type StageStatus = 'locked' | 'ready' | 'running' | 'complete' | 'error';

export type ArtifactSection = {
  heading: string;
  body: string | string[];
};

export type ParsedArtifact = {
  artifactTitle: string;
  artifactType: string;
  summary: string;
  sections: ArtifactSection[];
  risks: string[];
  openQuestions: string[];
  recommendedNextAction: string;
};

export type Artifact = ParsedArtifact & {
  id: string;
  stageId: string;
  agentApp: string;
  createdAt: string;
  content: string;
  rawText: string;
  parseStatus: 'parsed' | 'raw';
};

export type ArtifactChatMessage = {
  id: string;
  artifactId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

export type ProposedArtifact = ParsedArtifact & {
  content: string;
};

export type ArtifactEditProposal = {
  id: string;
  artifactId: string;
  status: 'pending' | 'applied' | 'rejected';
  changeSummary: string;
  revisedArtifact: ProposedArtifact;
  createdAt: string;
};

export type Project = {
  name: string;
  whyNow: string;
  workedSoFar: string;
  notWorkedSoFar: string;
  desiredOutcome: string;
  inScope: string;
  outOfScope: string;
  successMeasures: string;
  projectSimpleDescription?: string;
  whyNowReason?: string;
  workedSoFarDetails?: string;
  notWorkedSoFarDetails?: string;
  desiredOutcomeDetails?: string;
  inScopeDetails?: string;
  outOfScopeDetails?: string;
  successSignals?: string;
};

export type AgentRun = {
  id: string;
  stageId: string;
  agentApp: string;
  status: 'success' | 'error';
  createdAt: string;
  prompt: string;
  events: unknown[];
  error?: string;
};

export type AppState = {
  project: Project;
  artifacts: Artifact[];
  runs: AgentRun[];
  selectedSolutions: string[];
  agentPromptOverrides: Record<string, string>;
  activeStageId: string;
  selectedArtifactId?: string;
  errors: Record<string, string>;
  artifactChats: Record<string, ArtifactChatMessage[]>;
  artifactEditProposals: ArtifactEditProposal[];
};

export type Stage = {
  id: string;
  step: string;
  title: string;
  agentRef?: string;
  agentApps: string[];
  artifactTypes: string[];
  dependsOnArtifacts: string[];
  description: string;
  usesSearch?: boolean;
  usesDocumentSearch?: boolean;
  instructionOverride?: string;
};

export type WorkflowStage = Stage;

export type WorkflowTemplate = {
  id: string;
  name: string;
  description: string;
  stages: WorkflowStage[];
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
  isDefault: boolean;
};

export type ProjectRecord = {
  id: string;
  name: string;
  description: string;
  templateId: string;
  workflowSnapshot: WorkflowTemplate;
  workspace: AppState;
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type AgentConfig = {
  id: string;
  kind: 'builtin' | 'custom';
  name: string;
  description: string;
  instruction: string;
  usesSearch: boolean;
  usesDocumentSearch: boolean;
  artifactTypes: string[];
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
  isOverridden?: boolean;
  hiddenFromWorkflow?: boolean;
};

export type AppSettings = {
  defaultTemplateId: string;
  lastOpenedProjectId: string;
};

export type BootstrapData = {
  settings: AppSettings;
  projects: ProjectRecord[];
  workflowTemplates: WorkflowTemplate[];
  customAgents: AgentConfig[];
  builtinAgents: AgentConfig[];
};
