import type { Stage } from './types';

export const stageDisplay: Record<string, { title: string; description: string }> = {
  discovery: {
    title: 'גילוי',
    description: 'תשובות המשתמש הופכות למסגרת בעיה משותפת.',
  },
  requirements: {
    title: 'דרישות',
    description: 'מסגרת הבעיה הופכת לצ׳רטר רכש מוכן למחקר.',
  },
  'research-planning': {
    title: 'תכנון מחקר',
    description: 'הצ׳רטר הופך לתוכנית איסוף מודיעין.',
  },
  'market-research': {
    title: 'מחקר שוק',
    description: 'תוכנית המחקר מניעה עבודת מיפוי שוק מבוססת.',
  },
  'solution-generation': {
    title: 'גיבוש פתרונות',
    description: 'ממצאי השוק הופכים למטריצת החלטה של כיווני פתרון.',
  },
  'vendor-research': {
    title: 'מחקר ספקים',
    description: 'מטריצת הפתרונות ממקדת את הערכת הספקים.',
  },
  'evidence-review': {
    title: 'סקירת ראיות',
    description: 'איכות הראיות נבדקת לפני ביקורת אדומה.',
  },
  'red-team-review': {
    title: 'ביקורת אדומה',
    description: 'הנחות, סיכונים וראיות חלשות מאותגרים.',
  },
  'quality-review': {
    title: 'בקרת איכות',
    description: 'הראיות נבדקות, ולאחר מכן הנחות וסיכונים מאותגרים.',
  },
  'leadership-package': {
    title: 'חבילת הנהלה',
    description: 'כל התוצרים נארזים להחלטת הנהלה ולמצגת.',
  },
};

export const artifactTypeDisplay: Record<string, string> = {
  'Human Source Input': 'קלט המשתמש',
  'Problem Definition Canvas': 'קנבס הגדרת בעיה',
  'Procurement Research Charter': 'צ׳רטר מחקר רכש',
  'Intelligence Collection Plan': 'תוכנית איסוף מודיעין',
  'Market Landscape Canvas': 'קנבס מפת שוק',
  'Solution Decision Matrix': 'מטריצת החלטת פתרונות',
  'Vendor Evaluation Scorecard': 'כרטיס ניקוד להערכת ספקים',
  'Evidence Review Notes': 'הערות סקירת ראיות',
  'Procurement Review Memo': 'מזכר סקירת רכש',
  'Executive Decision Brief': 'תקציר החלטה להנהלה',
  'Leadership Presentation Deck': 'מצגת הנהלה',
  Artifact: 'תוצר',
};

const artifactTypeByDisplay = Object.fromEntries(
  Object.entries(artifactTypeDisplay).map(([artifactType, label]) => [label, artifactType]),
) as Record<string, string>;

export const agentDisplay: Record<string, string> = {
  human_input: 'משתמש',
  discovery_agent: 'סוכן גילוי',
  brief_builder_agent: 'סוכן בניית בריף',
  research_planner_agent: 'סוכן תכנון מחקר',
  market_research_agent: 'סוכן מחקר שוק',
  solution_architect_agent: 'סוכן ארכיטקטורת פתרונות',
  vendor_intelligence_agent: 'סוכן מודיעין ספקים',
  evidence_agent: 'סוכן ראיות',
  red_team_agent: 'סוכן ביקורת',
  executive_packaging_agent: 'סוכן אריזת הנהלה',
  artifact_editor_agent: 'סוכן עריכת תוצרים',
};

export const statusDisplay: Record<string, string> = {
  locked: 'נעול',
  ready: 'מוכן',
  running: 'רץ',
  complete: 'הושלם',
  error: 'שגיאה',
  converting: 'ממיר',
  indexing: 'מאנדקס',
  indexed: 'באינדקס',
  failed: 'נכשל',
  pending: 'ממתין',
  applied: 'הוחל',
  rejected: 'נדחה',
  parsed: 'נותח',
  raw: 'גולמי',
  success: 'הצליח',
};

export const artifactMarkdownLabels = {
  risks: 'סיכונים',
  openQuestions: 'שאלות פתוחות',
  recommendedNextAction: 'פעולה מומלצת',
  noneCaptured: 'לא נרשם.',
  section: 'סעיף',
};

export function stageTitle(stage: Pick<Stage, 'id' | 'title'>) {
  return stageDisplay[stage.id]?.title ?? stage.title;
}

export function stageDescription(stage: Pick<Stage, 'id' | 'description'>) {
  return stageDisplay[stage.id]?.description ?? stage.description;
}

export function artifactTypeLabel(artifactType: string) {
  return artifactTypeDisplay[artifactType] ?? artifactType;
}

export function normalizeArtifactType(artifactType: string) {
  return artifactTypeDisplay[artifactType] ? artifactType : artifactTypeByDisplay[artifactType] ?? artifactType;
}

export function artifactTitleLabel(title: string) {
  return artifactTypeDisplay[title] ?? title;
}

export function agentLabel(agentApp: string) {
  return agentDisplay[agentApp] ?? agentApp.replace(/_/g, ' ');
}

export function statusLabel(status: string) {
  return statusDisplay[status] ?? status;
}
