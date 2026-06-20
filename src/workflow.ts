import type { AppState, ParsedArtifact, Project, Stage } from './types';
import { normalizeArtifactType } from './i18n';

export const userId = 'ayit-local-user';

export const stages: Stage[] = [
  {
    id: 'discovery',
    step: '1',
    title: 'Discovery',
    agentApps: ['discovery_agent'],
    artifactTypes: ['Problem Definition Canvas'],
    dependsOnArtifacts: [],
    description: 'Human answers are converted into a shared problem frame.',
  },
  {
    id: 'requirements',
    step: '2',
    title: 'Requirements',
    agentApps: ['brief_builder_agent'],
    artifactTypes: ['Procurement Research Charter'],
    dependsOnArtifacts: ['Problem Definition Canvas'],
    description: 'The canvas becomes a research-ready procurement charter.',
  },
  {
    id: 'research-planning',
    step: '2.5',
    title: 'Research Planning',
    agentApps: ['research_planner_agent'],
    artifactTypes: ['Intelligence Collection Plan'],
    dependsOnArtifacts: ['Procurement Research Charter'],
    description: 'The charter becomes an intelligence collection plan.',
  },
  {
    id: 'market-research',
    step: '3',
    title: 'Market Research',
    agentApps: ['market_research_agent'],
    artifactTypes: ['Market Landscape Canvas'],
    dependsOnArtifacts: ['Intelligence Collection Plan'],
    description: 'The research plan drives grounded market landscape work.',
    usesSearch: true,
  },
  {
    id: 'solution-generation',
    step: '4',
    title: 'Solution Generation',
    agentApps: ['solution_architect_agent'],
    artifactTypes: ['Solution Decision Matrix'],
    dependsOnArtifacts: ['Market Landscape Canvas'],
    description: 'Market findings become a decision matrix of solution paths.',
  },
  {
    id: 'vendor-research',
    step: '5',
    title: 'Vendor Research',
    agentApps: ['vendor_intelligence_agent'],
    artifactTypes: ['Vendor Evaluation Scorecard'],
    dependsOnArtifacts: ['Solution Decision Matrix'],
    description: 'The solution decision matrix focuses vendor evaluation.',
    usesSearch: true,
  },
  {
    id: 'quality-review',
    step: '5.5',
    title: 'Quality Review',
    agentApps: ['evidence_agent', 'red_team_agent'],
    artifactTypes: ['Evidence Review Notes', 'Procurement Review Memo'],
    dependsOnArtifacts: ['Vendor Evaluation Scorecard'],
    description: 'Evidence is checked, then assumptions and risks are red-teamed.',
    usesSearch: true,
  },
  {
    id: 'leadership-package',
    step: '6',
    title: 'Leadership Package',
    agentApps: ['executive_packaging_agent'],
    artifactTypes: ['Executive Decision Brief', 'Leadership Presentation Deck'],
    dependsOnArtifacts: ['Procurement Review Memo'],
    description: 'All artifacts are packaged for leadership decision and presentation.',
  },
];

export const defaultProject: Project = {
  name: 'החלטת רכש AYIT',
  sponsor: '',
  decisionDeadline: '',
  problemStatement: '',
  stakeholders: '',
  constraints: '',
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
  return stage.artifactTypes.every((type) => state.artifacts.some((artifact) => normalizeArtifactType(artifact.artifactType) === type));
}

export function hasArtifactType(state: AppState, artifactType: string): boolean {
  return state.artifacts.some((artifact) => normalizeArtifactType(artifact.artifactType) === artifactType);
}

export function isProjectReady(project: Project): boolean {
  return Boolean(project.name.trim() && project.problemStatement.trim());
}

export function isStageReady(state: AppState, stage: Stage): boolean {
  if (stageHasArtifact(state, stage)) return true;
  if (stage.id === 'discovery') return isProjectReady(state.project);
  if (!stage.dependsOnArtifacts.every((artifactType) => hasArtifactType(state, artifactType))) return false;
  return true;
}

export function getStageStatus(state: AppState, stage: Stage, runningStageId?: string) {
  if (runningStageId === stage.id) return 'running';
  if (stageHasArtifact(state, stage)) return 'complete';
  if (state.errors[stage.id]) return 'error';
  return isStageReady(state, stage) ? 'ready' : 'locked';
}

export function getContextArtifacts(state: AppState, stage: Stage) {
  if (stage.id === 'quality-review') return state.artifacts.filter((artifact) => normalizeArtifactType(artifact.artifactType) !== 'Procurement Review Memo');
  if (stage.id === 'leadership-package') return state.artifacts;
  return state.artifacts.filter((artifact) => stage.dependsOnArtifacts.includes(normalizeArtifactType(artifact.artifactType)));
}
