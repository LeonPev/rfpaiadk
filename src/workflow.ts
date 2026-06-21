import type { AppState, ParsedArtifact, Project, Stage } from './types';
import { normalizeArtifactType } from './i18n';

export const userId = 'ayit-local-user';

export const stages: Stage[] = [
  {
    id: 'discovery',
    step: '1',
    title: 'Discovery',
    agentRef: 'discovery_agent',
    agentApps: ['discovery_agent'],
    artifactTypes: ['Problem Definition Canvas'],
    dependsOnArtifacts: [],
    description: 'Human answers are converted into a shared problem frame.',
  },
  {
    id: 'requirements',
    step: '2',
    title: 'Requirements',
    agentRef: 'brief_builder_agent',
    agentApps: ['brief_builder_agent'],
    artifactTypes: ['Procurement Research Charter'],
    dependsOnArtifacts: ['Problem Definition Canvas'],
    description: 'The canvas becomes a research-ready procurement charter.',
  },
  {
    id: 'research-planning',
    step: '3',
    title: 'Research Planning',
    agentRef: 'research_planner_agent',
    agentApps: ['research_planner_agent'],
    artifactTypes: ['Intelligence Collection Plan'],
    dependsOnArtifacts: ['Procurement Research Charter'],
    description: 'The charter becomes an intelligence collection plan.',
  },
  {
    id: 'market-research',
    step: '4',
    title: 'Market Research',
    agentRef: 'market_research_agent',
    agentApps: ['market_research_agent'],
    artifactTypes: ['Market Landscape Canvas'],
    dependsOnArtifacts: ['Intelligence Collection Plan'],
    description: 'The research plan drives grounded market landscape work.',
    usesSearch: true,
  },
  {
    id: 'solution-generation',
    step: '5',
    title: 'Solution Generation',
    agentRef: 'solution_architect_agent',
    agentApps: ['solution_architect_agent'],
    artifactTypes: ['Solution Decision Matrix'],
    dependsOnArtifacts: ['Market Landscape Canvas'],
    description: 'Market findings become a decision matrix of solution paths.',
  },
  {
    id: 'vendor-research',
    step: '6',
    title: 'Vendor Research',
    agentRef: 'vendor_intelligence_agent',
    agentApps: ['vendor_intelligence_agent'],
    artifactTypes: ['Vendor Evaluation Scorecard'],
    dependsOnArtifacts: ['Solution Decision Matrix'],
    description: 'The solution decision matrix focuses vendor evaluation.',
    usesSearch: true,
  },
  {
    id: 'evidence-review',
    step: '7',
    title: 'Evidence Review',
    agentRef: 'evidence_agent',
    agentApps: ['evidence_agent'],
    artifactTypes: ['Evidence Review Notes'],
    dependsOnArtifacts: ['Vendor Evaluation Scorecard'],
    description: 'Evidence quality is checked before red-team review.',
    usesSearch: true,
  },
  {
    id: 'red-team-review',
    step: '8',
    title: 'Red Team Review',
    agentRef: 'red_team_agent',
    agentApps: ['red_team_agent'],
    artifactTypes: ['Procurement Review Memo'],
    dependsOnArtifacts: ['Evidence Review Notes'],
    description: 'Assumptions, risks, and weak evidence are challenged.',
    usesSearch: true,
  },
  {
    id: 'leadership-package',
    step: '9',
    title: 'Leadership Package',
    agentRef: 'executive_packaging_agent',
    agentApps: ['executive_packaging_agent'],
    artifactTypes: ['Executive Decision Brief', 'Leadership Presentation Deck'],
    dependsOnArtifacts: ['Procurement Review Memo'],
    description: 'All artifacts are packaged for leadership decision and presentation.',
  },
];

export const defaultProject: Project = {
  name: 'החלטת רכש AYIT',
  projectSimpleDescription: '',
  whyNow: '',
  whyNowReason: '',
  workedSoFar: '',
  workedSoFarDetails: '',
  notWorkedSoFar: '',
  notWorkedSoFarDetails: '',
  desiredOutcome: '',
  desiredOutcomeDetails: '',
  inScope: '',
  inScopeDetails: '',
  outOfScope: '',
  outOfScopeDetails: '',
  successMeasures: '',
  successSignals: '',
};

export const fallbackByArtifactType: Record<string, ParsedArtifact> = {
  'Problem Definition Canvas': {
    artifactTitle: 'קנבס הגדרת בעיה',
    artifactType: 'Problem Definition Canvas',
    summary: 'מסגור מובנה של בעיית הרכש, בעלי העניין, מדדי ההצלחה והאילוצים.',
    sections: [
      { heading: 'בעיה', body: 'נסחו את הבעיה התפעולית במשפט אחד.' },
      { heading: 'בעלי עניין', body: 'ציינו מקבלי החלטות, צוותים מושפעים ומומחי תוכן.' },
      { heading: 'מדדי הצלחה', body: ['ניתן להגן על ההחלטה', 'החלופות והפשרות ברורות', 'הראיות ניתנות למעקב'] },
    ],
    risks: ['מסגרת הבעיה הראשונית עלולה להיות רחבה מדי להשוואת ספקים.'],
    openQuestions: ['איזה אילוץ אינו ניתן לפשרה?'],
    recommendedNextAction: 'צרו את צ׳רטר מחקר הרכש.',
  },
  'Procurement Research Charter': {
    artifactTitle: 'צ׳רטר מחקר רכש',
    artifactType: 'Procurement Research Charter',
    summary: 'צ׳רטר מחקר שמגדיר היקף, שאלות הערכה, צורכי נתונים וקריטריוני החלטה.',
    sections: [
      { heading: 'שאלות מחקר', body: ['אילו קטגוריות פתרון רלוונטיות?', 'אילו ראיות נדרשות להנהלה?'] },
      { heading: 'קריטריוני הערכה', body: ['התאמה', 'סיכון', 'עלות', 'מאמץ הטמעה', 'בשלות ספק'] },
    ],
    risks: ['ייתכן שיהיה צורך לשקלל את הקריטריונים לפני ניקוד ספקים סופי.'],
    openQuestions: ['מי הבעלים של ההחלטה הסופית?'],
    recommendedNextAction: 'תכננו את עבודת איסוף המודיעין.',
  },
  'Intelligence Collection Plan': {
    artifactTitle: 'תוכנית איסוף מודיעין',
    artifactType: 'Intelligence Collection Plan',
    summary: 'תוכנית לאיסוף מודיעין שוק, ספקים, ראיות וסיכונים.',
    sections: [
      { heading: 'מקורות', body: ['תיעוד ספקים', 'דוחות אנליסטים', 'ראיות מלקוחות', 'דפי אבטחה ותאימות'] },
      { heading: 'משימות איסוף', body: ['מיפוי קטגוריות', 'זיהוי ספקים מועמדים', 'תיעוד איכות הראיות'] },
    ],
    risks: ['המחקר עלול להסתמך יותר מדי על טענות ספקים ללא אימות חיצוני.'],
    openQuestions: ['אילו מקורות מקובלים לשימוש?'],
    recommendedNextAction: 'המשיכו למחקר שוק.',
  },
};

export const initialState: AppState = {
  project: defaultProject,
  artifacts: [],
  runs: [],
  selectedSolutions: [],
  agentPromptOverrides: {},
  activeStageId: 'discovery',
  errors: {},
  artifactChats: {},
  artifactEditProposals: [],
};

export function stageHasArtifact(state: AppState, stage: Stage): boolean {
  return stage.artifactTypes.every((type) => {
    const normalizedType = normalizeArtifactType(type);
    return state.artifacts.some((artifact) => artifact.stageId === stage.id && normalizeArtifactType(artifact.artifactType) === normalizedType);
  });
}

export function hasArtifactType(state: AppState, artifactType: string): boolean {
  return state.artifacts.some((artifact) => normalizeArtifactType(artifact.artifactType) === artifactType);
}

function nearestUpstreamProducerIds(workflowStages: Stage[], stage: Stage, artifactType: string) {
  const stageIndex = workflowStages.findIndex((item) => item.id === stage.id);
  const normalizedArtifactType = normalizeArtifactType(artifactType);
  if (stageIndex < 0) return [];

  for (let index = stageIndex - 1; index >= 0; index -= 1) {
    const candidate = workflowStages[index];
    if (candidate.artifactTypes.some((type) => normalizeArtifactType(type) === normalizedArtifactType)) return [candidate.id];
  }

  return [];
}

function dependencyArtifacts(state: AppState, stage: Stage, workflowStages: Stage[], artifactType: string) {
  const producerIds = nearestUpstreamProducerIds(workflowStages, stage, artifactType);
  const normalizedArtifactType = normalizeArtifactType(artifactType);
  return state.artifacts.filter((artifact) => {
    if (normalizeArtifactType(artifact.artifactType) !== normalizedArtifactType) return false;
    return producerIds.length ? producerIds.includes(artifact.stageId) : true;
  });
}

function hasDependencyArtifact(state: AppState, stage: Stage, workflowStages: Stage[], artifactType: string) {
  return dependencyArtifacts(state, stage, workflowStages, artifactType).length > 0;
}

export function isProjectReady(project: Project): boolean {
  return Boolean(project.name?.trim());
}

export function isStageReady(state: AppState, stage: Stage, workflowStages: Stage[] = stages): boolean {
  if (stageHasArtifact(state, stage)) return true;
  if (!stage.dependsOnArtifacts.length) return isProjectReady(state.project);
  if (!stage.dependsOnArtifacts.every((artifactType) => hasDependencyArtifact(state, stage, workflowStages, artifactType))) return false;
  return true;
}

export function getStageStatus(state: AppState, stage: Stage, runningStageId?: string, workflowStages: Stage[] = stages) {
  if (runningStageId === stage.id) return 'running';
  if (stageHasArtifact(state, stage)) return 'complete';
  if (state.errors[stage.id]) return 'error';
  return isStageReady(state, stage, workflowStages) ? 'ready' : 'locked';
}

export function getContextArtifacts(state: AppState, stage: Stage, workflowStages: Stage[] = stages) {
  if (stage.id === 'leadership-package') return state.artifacts;
  const contextArtifacts = stage.dependsOnArtifacts.flatMap((artifactType) => dependencyArtifacts(state, stage, workflowStages, artifactType));
  return [...new Map(contextArtifacts.map((artifact) => [artifact.id, artifact])).values()];
}
