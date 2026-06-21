import {
  AlertCircle,
  AlignLeft,
  AlignRight,
  Archive,
  ArchiveRestore,
  Check,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileDown,
  FileJson,
  FileText,
  FolderOpen,
  GripVertical,
  Library,
  MonitorPlay,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchAgentInstructions, runArtifactEdit, runStage } from './adkClient';
import {
  deleteDocument,
  activateDocumentSearchProject,
  fetchDocumentMarkdown,
  fetchDocuments,
  retryDocument,
  uploadDocument,
  type UploadedDocument,
} from './documentClient';
import { artifactFileName, artifactToMarkdown, download, downloadZip } from './format';
import { agentLabel, artifactTitleLabel, artifactTypeDisplay, artifactTypeLabel, stageDescription, stageTitle, statusLabel } from './i18n';
import {
  archiveCustomAgent,
  archiveProject,
  archiveWorkflowTemplate,
  createCustomAgent,
  createProject,
  deleteCustomAgent,
  deleteProject,
  deleteWorkflowTemplate,
  duplicateProject,
  duplicateWorkflowTemplate,
  exportProject,
  fetchBootstrap,
  importCustomAgent,
  importLegacyProject,
  importProject,
  importWorkflowTemplate,
  loadProject,
  resetBuiltinAgentOverride,
  saveBuiltinAgentOverride,
  saveCustomAgent,
  saveProject,
  saveWorkflowTemplate,
  setDefaultWorkflowTemplate,
} from './projectClient';
import { buildPresentationHtml, isFinalPresentationArtifact, presentationFileName } from './reportBuilder';
import { clearState, loadLegacyStateRaw } from './storage';
import type { AgentConfig, AppState, Artifact, ArtifactChatMessage, ArtifactEditProposal, Project, ProjectRecord, Stage, WorkflowTemplate } from './types';
import {
  getContextArtifacts,
  getStageStatus,
  initialState,
  isProjectReady,
  isStageReady,
  stageHasArtifact,
  stages,
} from './workflow';

const isLocalDev = import.meta.env.DEV;
const hasGeminiKey = isLocalDev ? __AYIT_HAS_GEMINI_KEY__ : true;

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function updateProject(project: Project, key: keyof Project, value: string): Project {
  return { ...project, [key]: value };
}

const projectInputFields: Array<{ key: keyof Project; label: string; placeholder: string }> = [
  {
    key: 'name',
    label: 'מה הפרויקט',
    placeholder: '',
  },
  {
    key: 'projectSimpleDescription',
    label: 'תיאור פשוט של הפרויקט במשפט אחד.',
    placeholder: '',
  },
  {
    key: 'whyNow',
    label: 'למה עכשיו',
    placeholder: '',
  },
  {
    key: 'whyNowReason',
    label: 'מה הסיבה לצאת לפרויקט עכשיו: צורך, שינוי, הזדמנות או דחיפות.',
    placeholder: '',
  },
  {
    key: 'workedSoFar',
    label: 'מה עבד טוב עד היום',
    placeholder: '',
  },
  {
    key: 'workedSoFarDetails',
    label: 'מה בתהליך הקודם / במצב הקיים כן עבד ושווה לשמר.',
    placeholder: '',
  },
  {
    key: 'notWorkedSoFar',
    label: 'מה לא עבד טוב עד היום',
    placeholder: '',
  },
  {
    key: 'notWorkedSoFarDetails',
    label: 'מה בתהליך הקודם / במצב הקיים יצר קושי, חיכוך, בזבוז או בלבול.',
    placeholder: '',
  },
  {
    key: 'desiredOutcome',
    label: 'לאן רוצים להגיע',
    placeholder: '',
  },
  {
    key: 'desiredOutcomeDetails',
    label: 'מה התוצאה הרצויה או השינוי המרכזי שנרצה לראות.',
    placeholder: '',
  },
  {
    key: 'inScope',
    label: 'מה בפנים',
    placeholder: '',
  },
  {
    key: 'inScopeDetails',
    label: 'הדברים המרכזיים שהפרויקט כן יעסוק בהם.',
    placeholder: '',
  },
  {
    key: 'outOfScope',
    label: 'מה בחוץ',
    placeholder: '',
  },
  {
    key: 'outOfScopeDetails',
    label: 'דברים חשובים שלא חלק מהפרויקט כרגע.',
    placeholder: '',
  },
  {
    key: 'successMeasures',
    label: 'איך מודדים הצלחה',
    placeholder: '',
  },
  {
    key: 'successSignals',
    label: 'סימנים ברורים לכך שהפרויקט השיג את מטרתו.',
    placeholder: '',
  },
];

function promptOverrideKey(stageId: string, agentApp: string) {
  return `${stageId}::${agentApp}`;
}

function collectDownstreamStageIds(workflowStages: Stage[], stageId: string) {
  const startIndex = workflowStages.findIndex((stage) => stage.id === stageId);
  if (startIndex < 0) return new Set<string>();
  return new Set(workflowStages.slice(startIndex).map((stage) => stage.id));
}

function resetStageTree(state: AppState, workflowStages: Stage[], stageId: string): AppState {
  const affectedStageIds = collectDownstreamStageIds(workflowStages, stageId);
  if (!affectedStageIds.size) return state;

  const keptArtifacts = state.artifacts.filter((artifact) => !affectedStageIds.has(artifact.stageId));
  const keptArtifactIds = new Set(keptArtifacts.map((artifact) => artifact.id));

  return {
    ...state,
    artifacts: keptArtifacts,
    runs: state.runs.filter((run) => !affectedStageIds.has(run.stageId)),
    errors: Object.fromEntries(Object.entries(state.errors).filter(([key]) => !affectedStageIds.has(key))),
    selectedArtifactId: state.selectedArtifactId && keptArtifactIds.has(state.selectedArtifactId) ? state.selectedArtifactId : keptArtifacts.at(-1)?.id,
    artifactChats: Object.fromEntries(Object.entries(state.artifactChats).filter(([artifactId]) => keptArtifactIds.has(artifactId))),
    artifactEditProposals: state.artifactEditProposals.filter((proposal) => keptArtifactIds.has(proposal.artifactId)),
  };
}

function stageAgent(stage: Stage) {
  return stage.agentRef || stage.agentApps[0] || '';
}

function updateProjectRecordWorkspace(project: ProjectRecord, workspace: AppState): ProjectRecord {
  return {
    ...project,
    name: workspace.project.name,
    workspace,
    updatedAt: new Date().toISOString(),
  };
}

function jsonFileName(name: string, fallback: string) {
  const slug = (name || fallback).trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-|-$/g, '').toLowerCase();
  return `${slug || fallback}.json`;
}

function downloadJson(name: string, data: unknown) {
  download(jsonFileName(name, 'export'), JSON.stringify(data, null, 2), 'application/json');
}

function zipFileName(name: string) {
  return jsonFileName(name, 'ayit-artifacts').replace(/\.json$/, '-artifacts.zip');
}

function indexedArtifactFileName(artifact: Artifact, index: number) {
  return `${String(index + 1).padStart(2, '0')}-${artifactFileName(artifact, 'md')}`;
}

function readJsonFile(file: File, onRead: (value: unknown) => void, onError: (message: string) => void) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      onRead(JSON.parse(String(reader.result ?? '{}')));
    } catch (error) {
      onError(error instanceof Error ? error.message : 'קובץ JSON לא תקין');
    }
  };
  reader.onerror = () => onError('לא ניתן לקרוא את הקובץ');
  reader.readAsText(file);
}

function makeEmptyStage(index: number, agentRef = 'discovery_agent'): Stage {
  return {
    id: newId('stage'),
    step: String(index + 1),
    title: `Stage ${index + 1}`,
    description: '',
    agentRef,
    agentApps: [agentRef],
    artifactTypes: ['Artifact'],
    dependsOnArtifacts: index === 0 ? [] : ['Artifact'],
    usesSearch: false,
    usesDocumentSearch: true,
    instructionOverride: '',
  };
}

function normalizeWorkflowStages(workflowStages: Stage[]): Stage[] {
  let previousArtifacts: string[] = [];
  return workflowStages.map((stage, index) => {
    const agentRef = stageAgent(stage);
    const artifactTypes = stage.artifactTypes.length ? stage.artifactTypes : ['Artifact'];
    const nextStage = {
      ...stage,
      step: String(index + 1),
      agentRef,
      agentApps: agentRef ? [agentRef] : [],
      artifactTypes,
      dependsOnArtifacts: previousArtifacts,
    };
    previousArtifacts = artifactTypes;
    return nextStage;
  });
}

function workflowDraft(template: WorkflowTemplate): WorkflowTemplate {
  return {
    ...template,
    stages: normalizeWorkflowStages(template.stages),
  };
}

function changedRows(artifact: Artifact, proposal: ArtifactEditProposal) {
  const proposed = proposal.revisedArtifact;
  const rows = [
    { label: 'כותרת', current: artifact.artifactTitle, proposed: proposed.artifactTitle },
    { label: 'סוג תוצר', current: artifactTypeLabel(artifact.artifactType), proposed: artifactTypeLabel(proposed.artifactType) },
    { label: 'תקציר', current: artifact.summary, proposed: proposed.summary },
    { label: 'Markdown של התוצר', current: artifact.content, proposed: proposed.content },
  ];
  return rows.filter((row) => row.current.trim() !== row.proposed.trim());
}

function viewArtifactPresentation(project: Project, artifact: Artifact, artifacts: Artifact[]) {
  const html = buildPresentationHtml(project, artifact, artifacts);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');

  if (!opened) {
    URL.revokeObjectURL(url);
    return;
  }

  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function downloadArtifactPresentation(project: Project, artifact: Artifact, artifacts: Artifact[]) {
  download(presentationFileName(project, artifact), buildPresentationHtml(project, artifact, artifacts), 'text/html');
}

function displayValue(value: string) {
  return value.trim() || 'ריק';
}

function StatusPill({ status }: { status: string }) {
  return <span className={`status status-${status}`}>{statusLabel(status)}</span>;
}

function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button className="icon-button" type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

function DocumentUploadPanel({
  documents,
  uploading,
  error,
  onUpload,
  onPreview,
  onDownload,
  onRetry,
  onDelete,
}: {
  documents: UploadedDocument[];
  uploading: boolean;
  error: string;
  onUpload: (files: FileList | null) => void;
  onPreview: (document: UploadedDocument) => void;
  onDownload: (document: UploadedDocument) => void;
  onRetry: (document: UploadedDocument) => void;
  onDelete: (document: UploadedDocument) => void;
}) {
  const indexedCount = documents.filter((document) => document.status === 'indexed').length;

  return (
    <section className="document-upload">
      <div className="document-upload-header">
        <div>
          <p className="eyebrow">מסמכים מקומיים</p>
          <h2>{indexedCount} מקורות באינדקס</h2>
        </div>
        <label className="upload-button">
          <Upload size={17} />
          העלאה
          <input
            type="file"
            accept=".pdf,.docx,.doc"
            multiple
            disabled={uploading}
            onChange={(event) => {
              onUpload(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
        </label>
      </div>
      {uploading ? (
        <p className="document-note">
          <RefreshCw size={15} />
          ממיר ומאנדקס...
        </p>
      ) : null}
      {error ? (
        <p className="stage-error document-error">
          <AlertCircle size={15} />
          {error}
        </p>
      ) : null}
      <div className="document-list">
        {documents.length ? (
          documents.map((document) => (
            <article className="document-item" key={document.id}>
              <FileText size={17} />
              <span>
                <strong>{document.filename}</strong>
                <small>
                  <span dir="ltr">{document.fileType.toUpperCase()}</span> · {document.chunkCount} מקטעים
                </small>
                {document.error ? <small className="document-error-text">{document.error}</small> : null}
              </span>
              <StatusPill status={document.status} />
              <div className="document-actions">
                <IconButton label={`תצוגה מקדימה של ${document.filename}`} onClick={() => onPreview(document)} disabled={document.status !== 'indexed'}>
                  <Eye size={17} />
                </IconButton>
                <IconButton label={`הורדת Markdown עבור ${document.filename}`} onClick={() => onDownload(document)} disabled={document.status !== 'indexed'}>
                  <Download size={17} />
                </IconButton>
                <IconButton label={`ניסיון אינדוקס נוסף עבור ${document.filename}`} onClick={() => onRetry(document)} disabled={document.status !== 'failed' || uploading}>
                  <RefreshCw size={17} />
                </IconButton>
                <IconButton label={`הסרת ${document.filename}`} onClick={() => onDelete(document)}>
                  <Trash2 size={17} />
                </IconButton>
              </div>
            </article>
          ))
        ) : (
          <p className="empty-copy">העלו קובצי PDF, DOCX או DOC כדי שהסוכנים יוכלו לחפש בהם מקומית.</p>
        )}
      </div>
    </section>
  );
}

function ProjectPanel({
  project,
  documents,
  documentsLoading,
  documentError,
  onChange,
  onReset,
  onUploadDocuments,
  onPreviewDocument,
  onDownloadDocument,
  onRetryDocument,
  onDeleteDocument,
}: {
  project: Project;
  documents: UploadedDocument[];
  documentsLoading: boolean;
  documentError: string;
  onChange: (project: Project) => void;
  onReset: () => void;
  onUploadDocuments: (files: FileList | null) => void;
  onPreviewDocument: (document: UploadedDocument) => void;
  onDownloadDocument: (document: UploadedDocument) => void;
  onRetryDocument: (document: UploadedDocument) => void;
  onDeleteDocument: (document: UploadedDocument) => void;
}) {
  return (
    <section className="project-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">משתמש אנושי</p>
          <h1>תהליך AYIT</h1>
        </div>
        <IconButton label="איפוס סביבת העבודה" onClick={onReset}>
          <RotateCcw size={18} />
        </IconButton>
      </div>
      <div className="project-field-grid">
        {projectInputFields.map((field) => (
          <label key={field.key}>
            {field.label}
            <textarea
              rows={2}
              value={project[field.key] ?? ''}
              placeholder={field.placeholder}
              onChange={(event) => onChange(updateProject(project, field.key, event.target.value))}
            />
          </label>
        ))}
      </div>
      <DocumentUploadPanel
        documents={documents}
        uploading={documentsLoading}
        error={documentError}
        onUpload={onUploadDocuments}
        onPreview={onPreviewDocument}
        onDownload={onDownloadDocument}
        onRetry={onRetryDocument}
        onDelete={onDeleteDocument}
      />
    </section>
  );
}

function StageCard({
  stage,
  status,
  active,
  hasKey,
  error,
  agentName,
  onOpen,
  onRun,
  onEditPrompt,
  onRerun,
  onRetry,
}: {
  stage: Stage;
  status: string;
  active: boolean;
  hasKey: boolean;
  error?: string;
  agentName: (agentId: string) => string;
  onOpen: () => void;
  onRun: () => void;
  onEditPrompt: () => void;
  onRerun: () => void;
  onRetry: () => void;
}) {
  const canRun = status === 'ready' && hasKey;
  const canRerun = hasKey && status !== 'locked' && status !== 'running';
  return (
    <article className={`stage-card ${active ? 'active' : ''}`}>
      <button className="stage-main" type="button" onClick={onOpen}>
        <span className="step">{stage.step}</span>
        <span>
          <strong>{stageTitle(stage)}</strong>
          <small>{stageDescription(stage)}</small>
        </span>
        <ChevronRight size={18} />
      </button>
      <div className="stage-meta">
        <StatusPill status={status} />
        {stage.usesSearch ? (
          <span className="search-tag">
            <Search size={14} />
            חיפוש
          </span>
        ) : null}
        <span className="rag-tag">
          <Library size={14} />
          מסמכים
        </span>
      </div>
      <div className="agent-list">
        {stage.agentApps.map((agent) => (
          <span key={agent}>{agentName(agent)}</span>
        ))}
      </div>
      {error ? (
        <p className="stage-error">
          <AlertCircle size={15} />
          {error}
        </p>
      ) : null}
      <div className="stage-actions">
        <button className="secondary" type="button" onClick={onEditPrompt}>
          <FileText size={16} />
          הנחיות
        </button>
        <button className="secondary" type="button" onClick={onRerun} disabled={!canRerun}>
          <RotateCcw size={16} />
          הרצה מחדש
        </button>
        <button className="run-button" type="button" onClick={status === 'error' ? onRetry : onRun} disabled={!canRun && status !== 'error'}>
          {status === 'error' ? <RefreshCw size={17} /> : <Play size={17} />}
          {status === 'error' ? 'ניסיון נוסף' : 'הרצה'}
        </button>
      </div>
    </article>
  );
}

function GatePanel({
  state,
  setState,
}: {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
}) {
  const matrix = state.artifacts.find((artifact) => artifact.artifactType === 'Solution Decision Matrix');
  const [solution, setSolution] = useState('');

  return (
    <section className="gate-panel">
      <div className="gate-row solution-gate">
        <div>
          <p className="eyebrow">מיקוד אופציונלי</p>
          <h2>פתרונות מועדפים</h2>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = solution.trim();
            if (!trimmed) return;
            setState((current) => ({ ...current, selectedSolutions: [...current.selectedSolutions, trimmed] }));
            setSolution('');
          }}
        >
          <input disabled={!matrix} value={solution} onChange={(event) => setSolution(event.target.value)} placeholder="אפשרות או כיוון פתרון" />
          <button type="submit" disabled={!matrix || !solution.trim()}>
            <Save size={17} />
            הוספה
          </button>
        </form>
      </div>
      <div className="chips">
        {state.selectedSolutions.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() =>
              setState((current) => ({
                ...current,
                selectedSolutions: current.selectedSolutions.filter((selected) => selected !== item),
              }))
            }
          >
            {item}
          </button>
        ))}
      </div>
    </section>
  );
}

function ArtifactList({
  artifacts,
  selectedId,
  onSelect,
  onExportAll,
  embedded = false,
}: {
  artifacts: Artifact[];
  selectedId?: string;
  onSelect: (artifactId: string) => void;
  onExportAll?: () => void;
  embedded?: boolean;
}) {
  return (
    <section className={embedded ? 'artifact-list embedded' : 'artifact-list'}>
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">תוצרים</p>
          <h2>{artifacts.length}</h2>
        </div>
        {onExportAll ? (
          <IconButton label="ייצוא כל התוצרים כ-ZIP" onClick={onExportAll} disabled={!artifacts.length}>
            <Archive size={17} />
          </IconButton>
        ) : null}
      </div>
      {artifacts.map((artifact) => (
        <button key={artifact.id} className={selectedId === artifact.id ? 'artifact-item selected' : 'artifact-item'} type="button" onClick={() => onSelect(artifact.id)}>
          <FileText size={17} />
          <span>
            <strong>{artifactTypeLabel(artifact.artifactType)}</strong>
            <small>{agentLabel(artifact.agentApp)}</small>
          </span>
        </button>
      ))}
    </section>
  );
}

function ArtifactPanel({
  project,
  artifacts,
  artifact,
  onUpdate,
  messages,
  pendingProposal,
  editError,
  isEditing,
  isRegeneratingPresentation,
  onSendEdit,
  onApplyProposal,
  onRejectProposal,
  onRegeneratePresentation,
}: {
  project: Project;
  artifacts: Artifact[];
  artifact?: Artifact;
  onUpdate: (artifact: Artifact) => void;
  messages: ArtifactChatMessage[];
  pendingProposal?: ArtifactEditProposal;
  editError?: string;
  isEditing: boolean;
  isRegeneratingPresentation: boolean;
  onSendEdit: (artifact: Artifact, message: string) => void;
  onApplyProposal: (artifact: Artifact, proposal: ArtifactEditProposal) => void;
  onRejectProposal: (proposal: ArtifactEditProposal) => void;
  onRegeneratePresentation: () => void;
}) {
  const [isMarkdownEditing, setIsMarkdownEditing] = useState(false);
  const [markdownDirection, setMarkdownDirection] = useState<'ltr' | 'rtl'>('rtl');
  const isMarkdownRtl = markdownDirection === 'rtl';

  useEffect(() => {
    setIsMarkdownEditing(false);
  }, [artifact?.id]);

  if (!artifact) {
    return (
      <section className="artifact-panel empty">
        <FileText size={34} />
        <h2>לא נבחר תוצר</h2>
      </section>
    );
  }

  const canViewPresentation = isFinalPresentationArtifact(artifact);

  return (
    <section className="artifact-panel">
      <div className="artifact-toolbar">
        <div>
          <p className="eyebrow">{statusLabel(artifact.parseStatus)}</p>
          <h2>{artifactTitleLabel(artifact.artifactTitle)}</h2>
        </div>
        <div className="toolbar-actions">
          <IconButton label="הורדת Markdown" onClick={() => download(artifactFileName(artifact, 'md'), artifact.content, 'text/markdown')}>
            <Download size={18} />
          </IconButton>
          <IconButton label="הורדת JSON" onClick={() => download(artifactFileName(artifact, 'json'), JSON.stringify(artifact, null, 2), 'application/json')}>
            <FileJson size={18} />
          </IconButton>
          {canViewPresentation ? (
            <IconButton label="צפייה במצגת" onClick={() => viewArtifactPresentation(project, artifact, artifacts)}>
              <MonitorPlay size={18} />
            </IconButton>
          ) : null}
          {canViewPresentation ? (
            <IconButton label="הורדת מצגת" onClick={() => downloadArtifactPresentation(project, artifact, artifacts)}>
              <FileDown size={18} />
            </IconButton>
          ) : null}
          {canViewPresentation ? (
            <IconButton label="יצירת מצגת מחדש" onClick={onRegeneratePresentation} disabled={isRegeneratingPresentation}>
              <RefreshCw size={18} />
            </IconButton>
          ) : null}
          <IconButton label="הדפסה" onClick={() => window.print()}>
            <Printer size={18} />
          </IconButton>
        </div>
      </div>
      <label>
        תקציר
        <textarea
          rows={3}
          value={artifact.summary}
          onChange={(event) => onUpdate({ ...artifact, summary: event.target.value })}
        />
      </label>
      <div className="editor">
        <div className="editor-heading">
          <span>Markdown של התוצר</span>
          <div className="editor-actions">
            <IconButton
              label={isMarkdownRtl ? 'הצגת Markdown משמאל לימין' : 'הצגת Markdown מימין לשמאל'}
              onClick={() => setMarkdownDirection((current) => (current === 'rtl' ? 'ltr' : 'rtl'))}
            >
              {isMarkdownRtl ? <AlignLeft size={18} /> : <AlignRight size={18} />}
            </IconButton>
            <IconButton label={isMarkdownEditing ? 'תצוגה מקדימה של Markdown' : 'עריכת Markdown'} onClick={() => setIsMarkdownEditing((current) => !current)}>
              {isMarkdownEditing ? <Eye size={18} /> : <Pencil size={18} />}
            </IconButton>
          </div>
        </div>
        {isMarkdownEditing ? (
          <textarea
            aria-label="Markdown של התוצר"
            dir={markdownDirection}
            rows={18}
            value={artifact.content}
            onChange={(event) => onUpdate({ ...artifact, content: event.target.value })}
          />
        ) : (
          <div className="artifact-markdown" dir={markdownDirection}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.content}</ReactMarkdown>
          </div>
        )}
      </div>
      <ArtifactEditChat
        artifact={artifact}
        messages={messages}
        pendingProposal={pendingProposal}
        error={editError}
        isRunning={isEditing}
        onSend={onSendEdit}
        onApply={onApplyProposal}
        onReject={onRejectProposal}
      />
    </section>
  );
}

function ProposalDiff({ artifact, proposal }: { artifact: Artifact; proposal: ArtifactEditProposal }) {
  const rows = changedRows(artifact, proposal);
  if (!rows.length) {
    return <p className="empty-copy">ההצעה לא משנה את הטקסט הנוכחי של התוצר.</p>;
  }

  return (
    <div className="proposal-diff">
      {rows.map((row) => (
        <div className="diff-row" key={row.label}>
          <h3>{row.label}</h3>
          <div className="diff-columns">
            <div>
              <span>נוכחי</span>
              <pre>{displayValue(row.current)}</pre>
            </div>
            <div>
              <span>מוצע</span>
              <pre>{displayValue(row.proposed)}</pre>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ArtifactEditChat({
  artifact,
  messages,
  pendingProposal,
  error,
  isRunning,
  onSend,
  onApply,
  onReject,
}: {
  artifact: Artifact;
  messages: ArtifactChatMessage[];
  pendingProposal?: ArtifactEditProposal;
  error?: string;
  isRunning: boolean;
  onSend: (artifact: Artifact, message: string) => void;
  onApply: (artifact: Artifact, proposal: ArtifactEditProposal) => void;
  onReject: (proposal: ArtifactEditProposal) => void;
}) {
  const [draft, setDraft] = useState('');
  const canSend = Boolean(draft.trim()) && !isRunning;

  return (
    <section className="artifact-chat">
      <div className="chat-heading">
        <div>
          <p className="eyebrow">שיחת עריכת תוצר</p>
          <h2>בדיקה לפני החלה</h2>
        </div>
        <MessageSquare size={20} />
      </div>

      <div className="chat-log" aria-live="polite">
        {messages.length ? (
          messages.map((message) => (
            <div key={message.id} className={`chat-message ${message.role}`}>
              <span>{message.role === 'user' ? 'את/ה' : 'עורך'}</span>
              <p>{message.content}</p>
            </div>
          ))
        ) : (
          <p className="empty-copy">בקשו עריכה ממוקדת, ואז בדקו את השינויים המוצעים לפני שהם נוגעים בתוצר.</p>
        )}
        {isRunning ? (
          <div className="chat-message assistant">
            <span>עורך</span>
            <p>בודק את התוצר...</p>
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="stage-error artifact-edit-error">
          <AlertCircle size={15} />
          {error}
        </p>
      ) : null}

      {pendingProposal ? (
        <section className="proposal-review">
          <div className="proposal-heading">
            <div>
              <p className="eyebrow">ממתין לבדיקה</p>
              <h2>{pendingProposal.changeSummary}</h2>
            </div>
            <div className="proposal-actions">
              <button className="secondary" type="button" onClick={() => onReject(pendingProposal)}>
                <X size={17} />
                דחייה
              </button>
              <button className="run-button" type="button" onClick={() => onApply(artifact, pendingProposal)}>
                <Check size={17} />
                החלה
              </button>
            </div>
          </div>
          <ProposalDiff artifact={artifact} proposal={pendingProposal} />
        </section>
      ) : null}

      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSend) return;
          onSend(artifact, draft);
          setDraft('');
        }}
      >
        <textarea
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="תארו את עריכת התוצר שתרצו להציע"
          disabled={isRunning}
        />
        <button className="run-button" type="submit" disabled={!canSend}>
          <Send size={17} />
          שליחה
        </button>
      </form>
    </section>
  );
}

function PromptEditorModal({
  stage,
  open,
  drafts,
  agentName,
  onChange,
  onClose,
  onSave,
  instructionsError,
}: {
  stage?: Stage;
  open: boolean;
  drafts: Record<string, string>;
  agentName: (agentId: string) => string;
  onChange: (stageId: string, agentApp: string, value: string) => void;
  onClose: () => void;
  onSave: () => void;
  instructionsError?: string;
}) {
  if (!open || !stage) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="prompt-modal" role="dialog" aria-modal="true" aria-label={`עריכת הנחיות עבור ${stageTitle(stage)}`} onClick={(event) => event.stopPropagation()}>
        <div className="prompt-modal-header">
          <div>
            <p className="eyebrow">הנחיות מערכת</p>
            <h2>{stageTitle(stage)}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="סגירת עורך ההנחיות" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="prompt-help">ערכו את הנחיות הסוכן לפני הרצת השלב. תוכן ההנחיות נשמר בפרויקט הפעיל.</p>
        {instructionsError ? (
          <p className="stage-error">
            <AlertCircle size={15} />
            {instructionsError}
          </p>
        ) : null}
        <div className="prompt-modal-body">
          {stage.agentApps.map((agentApp) => {
            const key = promptOverrideKey(stage.id, agentApp);
            return (
              <label key={key}>
                {agentName(agentApp)}
                <textarea dir="ltr" lang="en" rows={8} value={drafts[key] ?? ''} onChange={(event) => onChange(stage.id, agentApp, event.target.value)} />
              </label>
            );
          })}
        </div>
        <div className="prompt-modal-actions">
          <button className="secondary" type="button" onClick={onClose}>
            ביטול
          </button>
          <button className="run-button" type="button" onClick={onSave}>
            <Save size={17} />
            שמירת הנחיות
          </button>
        </div>
      </section>
    </div>
  );
}

function DocumentPreviewModal({
  document,
  markdown,
  loading,
  error,
  onClose,
  onDownload,
}: {
  document?: UploadedDocument;
  markdown: string;
  loading: boolean;
  error: string;
  onClose: () => void;
  onDownload: () => void;
}) {
  if (!document) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="prompt-modal document-preview-modal" role="dialog" aria-modal="true" aria-label={`תצוגה מקדימה של ${document.filename}`} onClick={(event) => event.stopPropagation()}>
        <div className="prompt-modal-header">
          <div>
            <p className="eyebrow">Markdown מומר</p>
            <h2>{document.filename}</h2>
          </div>
          <div className="toolbar-actions">
            <IconButton label="הורדת Markdown" onClick={onDownload} disabled={!markdown.trim()}>
              <Download size={18} />
            </IconButton>
            <IconButton label="סגירת תצוגת המסמך" onClick={onClose}>
              <X size={18} />
            </IconButton>
          </div>
        </div>
        {loading ? (
          <p className="document-note">
            <RefreshCw size={15} />
            טוען Markdown...
          </p>
        ) : null}
        {error ? (
          <p className="stage-error document-error">
            <AlertCircle size={15} />
            {error}
          </p>
        ) : null}
        <pre className="document-preview" dir="auto">{markdown || 'אין Markdown זמין.'}</pre>
      </section>
    </div>
  );
}

const artifactSuggestions = Object.keys(artifactTypeDisplay);

function listToText(values: string[]) {
  return values.join(', ');
}

function textToList(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function TopToolbar({
  projects,
  activeProject,
  onSwitchProject,
  onOpenProjects,
  onOpenWorkflows,
  onOpenAgents,
}: {
  projects: ProjectRecord[];
  activeProject?: ProjectRecord;
  onSwitchProject: (projectId: string) => void;
  onOpenProjects: () => void;
  onOpenWorkflows: () => void;
  onOpenAgents: () => void;
}) {
  return (
    <section className="top-toolbar">
      <div className="project-switcher">
        <FolderOpen size={18} />
        <select value={activeProject?.id ?? ''} onChange={(event) => onSwitchProject(event.target.value)} disabled={!projects.length}>
          {projects
            .filter((project) => !project.archivedAt)
            .map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
        </select>
      </div>
      <div className="toolbar-actions">
        <button className="secondary" type="button" onClick={onOpenProjects}>
          <FolderOpen size={16} />
          פרויקטים
        </button>
        <button className="secondary" type="button" onClick={onOpenWorkflows}>
          <Workflow size={16} />
          תהליכים
        </button>
        <button className="secondary" type="button" onClick={onOpenAgents}>
          <Settings size={16} />
          סוכנים
        </button>
      </div>
    </section>
  );
}

function ProjectManagerModal({
  open,
  projects,
  templates,
  activeProjectId,
  error,
  onClose,
  onCreate,
  onLoad,
  onDuplicate,
  onArchive,
  onDelete,
  onExport,
  onImport,
}: {
  open: boolean;
  projects: ProjectRecord[];
  templates: WorkflowTemplate[];
  activeProjectId?: string;
  error: string;
  onClose: () => void;
  onCreate: (name: string, templateId: string) => void;
  onLoad: (projectId: string) => void;
  onDuplicate: (projectId: string, name: string) => void;
  onArchive: (projectId: string, archived: boolean) => void;
  onDelete: (projectId: string) => void;
  onExport: (project: ProjectRecord) => void;
  onImport: (file: File) => void;
}) {
  const defaultTemplate = templates.find((template) => template.isDefault && !template.archivedAt) ?? templates.find((template) => !template.archivedAt);
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(defaultTemplate?.id ?? '');

  useEffect(() => {
    if (!templateId && defaultTemplate?.id) setTemplateId(defaultTemplate.id);
  }, [defaultTemplate?.id, templateId]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="prompt-modal management-modal" role="dialog" aria-modal="true" aria-label="ניהול פרויקטים" onClick={(event) => event.stopPropagation()}>
        <div className="prompt-modal-header">
          <div>
            <p className="eyebrow">ניהול</p>
            <h2>פרויקטים</h2>
          </div>
          <IconButton label="סגירה" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        {error ? <p className="stage-error"><AlertCircle size={15} />{error}</p> : null}
        <div className="manager-create-row">
          <label>
            שם פרויקט
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            תבנית
            <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              {templates
                .filter((template) => !template.archivedAt)
                .map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="run-button"
            type="button"
            onClick={() => {
              onCreate(name.trim() || 'פרויקט חדש', templateId);
              setName('');
            }}
          >
            <Plus size={17} />
            יצירה
          </button>
          <label className="upload-button">
            <Upload size={16} />
            ייבוא
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) onImport(file);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        <div className="manager-list">
          {projects.map((project) => (
            <article className={project.id === activeProjectId ? 'manager-item active' : 'manager-item'} key={project.id}>
              <div>
                <strong>{project.name}</strong>
                <small>{project.archivedAt ? 'בארכיון' : project.workflowSnapshot?.name}</small>
              </div>
              <div className="manager-actions">
                <IconButton label="טעינה" onClick={() => onLoad(project.id)}>
                  <FolderOpen size={17} />
                </IconButton>
                <IconButton label="שכפול" onClick={() => onDuplicate(project.id, `${project.name} Copy`)}>
                  <Copy size={17} />
                </IconButton>
                <IconButton label={project.archivedAt ? 'שחזור מארכיון' : 'ארכוב'} onClick={() => onArchive(project.id, !project.archivedAt)}>
                  {project.archivedAt ? <ArchiveRestore size={17} /> : <Archive size={17} />}
                </IconButton>
                <IconButton label="ייצוא" onClick={() => onExport(project)}>
                  <Download size={17} />
                </IconButton>
                <IconButton label="מחיקה" onClick={() => onDelete(project.id)} disabled={projects.filter((item) => !item.archivedAt).length <= 1}>
                  <Trash2 size={17} />
                </IconButton>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function WorkflowTemplateManagerModal({
  open,
  templates,
  agentOptions,
  error,
  onClose,
  onDuplicate,
  onSave,
  onArchive,
  onDelete,
  onDefault,
  onApplyToProject,
  onImport,
}: {
  open: boolean;
  templates: WorkflowTemplate[];
  agentOptions: AgentConfig[];
  error: string;
  onClose: () => void;
  onDuplicate: (templateId: string, name: string) => void;
  onSave: (template: WorkflowTemplate) => void;
  onArchive: (templateId: string, archived: boolean) => void;
  onDelete: (templateId: string) => void;
  onDefault: (templateId: string) => void;
  onApplyToProject: (template: WorkflowTemplate) => void;
  onImport: (file: File) => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const selected = templates.find((template) => template.id === selectedId) ?? templates[0];
  const [draft, setDraft] = useState<WorkflowTemplate | undefined>(selected ? workflowDraft(selected) : undefined);
  const [draggedStageIndex, setDraggedStageIndex] = useState<number>();

  useEffect(() => {
    const next = templates.find((template) => template.id === selectedId) ?? templates[0];
    setDraft(next ? workflowDraft(next) : undefined);
    if (next && next.id !== selectedId) setSelectedId(next.id);
  }, [templates, selectedId]);

  if (!open || !draft) return null;

  function updateStage(index: number, patch: Partial<Stage>) {
    setDraft((current) => {
      if (!current) return current;
      const nextStages = current.stages.map((stage, stageIndex) => {
        if (stageIndex !== index) return stage;
        const nextAgent = patch.agentRef ?? patch.agentApps?.[0] ?? stageAgent(stage);
        return { ...stage, ...patch, agentRef: nextAgent, agentApps: [nextAgent] };
      });
      return { ...current, stages: normalizeWorkflowStages(nextStages) };
    });
  }

  function reorderStage(fromIndex: number, toIndex: number) {
    setDraft((current) => {
      if (!current) return current;
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= current.stages.length || toIndex >= current.stages.length) return current;
      const stagesDraft = [...current.stages];
      const [item] = stagesDraft.splice(fromIndex, 1);
      stagesDraft.splice(toIndex, 0, item);
      return { ...current, stages: normalizeWorkflowStages(stagesDraft) };
    });
  }

  function moveStage(index: number, offset: number) {
    reorderStage(index, index + offset);
  }

  function addStage() {
    setDraft((current) => {
      if (!current) return current;
      const agentId = agentOptions.find((agent) => !agent.archivedAt && !agent.hiddenFromWorkflow)?.id ?? 'discovery_agent';
      return { ...current, stages: normalizeWorkflowStages([...current.stages, makeEmptyStage(current.stages.length, agentId)]) };
    });
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="prompt-modal management-modal wide" role="dialog" aria-modal="true" aria-label="ניהול תהליכים" onClick={(event) => event.stopPropagation()}>
        <div className="prompt-modal-header">
          <div>
            <p className="eyebrow">תבניות</p>
            <h2>תהליכי עבודה</h2>
          </div>
          <IconButton label="סגירה" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        {error ? <p className="stage-error"><AlertCircle size={15} />{error}</p> : null}
        <div className="manager-create-row">
          <label>
            תבנית
            <select value={draft.id} onChange={(event) => setSelectedId(event.target.value)}>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}{template.isDefault ? ' · ברירת מחדל' : ''}{template.archivedAt ? ' · ארכיון' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary"
            type="button"
            onClick={addStage}
          >
            <Plus size={16} />
            שלב חדש
          </button>
          <button className="secondary" type="button" onClick={() => onDuplicate(draft.id, `${draft.name} Copy`)}>
            <Copy size={16} />
            שכפול
          </button>
          <button className="secondary" type="button" onClick={() => onDefault(draft.id)} disabled={draft.isDefault || Boolean(draft.archivedAt)}>
            <Check size={16} />
            ברירת מחדל
          </button>
          <label className="upload-button">
            <Upload size={16} />
            ייבוא
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) onImport(file);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        <div className="manager-editor-grid">
          <label>
            שם
            <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label>
            תיאור
            <input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
        </div>
        <div className="workflow-stage-editor">
          {draft.stages.map((stage, index) => (
            <article
              className={draggedStageIndex === index ? 'stage-editor-row dragging' : 'stage-editor-row'}
              key={stage.id}
              onDragOver={(event) => {
                if (draggedStageIndex === undefined || draggedStageIndex === index) return;
                event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (draggedStageIndex !== undefined) reorderStage(draggedStageIndex, index);
                setDraggedStageIndex(undefined);
              }}
            >
              <div className="stage-editor-topline">
                <button
                  className="icon-button drag-handle"
                  type="button"
                  aria-label="גרירת שלב"
                  title="גרירת שלב"
                  draggable
                  onDragStart={(event) => {
                    setDraggedStageIndex(index);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', stage.id);
                  }}
                  onDragEnd={() => setDraggedStageIndex(undefined)}
                >
                  <GripVertical size={17} />
                </button>
                <span className="step">{index + 1}</span>
                <input value={stage.title} onChange={(event) => updateStage(index, { title: event.target.value })} />
                <div className="document-actions">
                  <IconButton label="העלאה בסדר" onClick={() => moveStage(index, -1)} disabled={index === 0}>
                    <ChevronRight size={17} />
                  </IconButton>
                  <IconButton label="הורדה בסדר" onClick={() => moveStage(index, 1)} disabled={index === draft.stages.length - 1}>
                    <ChevronRight className="rotate-down" size={17} />
                  </IconButton>
                  <IconButton
                    label="מחיקת שלב"
                    onClick={() => setDraft({ ...draft, stages: normalizeWorkflowStages(draft.stages.filter((_, stageIndex) => stageIndex !== index)) })}
                    disabled={draft.stages.length <= 1}
                  >
                    <Trash2 size={17} />
                  </IconButton>
                </div>
              </div>
              <div className="manager-editor-grid three">
                <label>
                  סוכן
                  <select value={stageAgent(stage)} onChange={(event) => updateStage(index, { agentRef: event.target.value })}>
                    {agentOptions
                      .filter((agent) => !agent.archivedAt && !agent.hiddenFromWorkflow)
                      .map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  תוצרים
                  <input list="artifact-type-suggestions" value={listToText(stage.artifactTypes)} onChange={(event) => updateStage(index, { artifactTypes: textToList(event.target.value) })} />
                </label>
                <label>
                  תיאור
                  <input value={stage.description} onChange={(event) => updateStage(index, { description: event.target.value })} />
                </label>
              </div>
              <div className="manager-flags">
                <label>
                  <input type="checkbox" checked={Boolean(stage.usesSearch)} onChange={(event) => updateStage(index, { usesSearch: event.target.checked })} />
                  חיפוש
                </label>
                <label>
                  <input type="checkbox" checked={stage.usesDocumentSearch !== false} onChange={(event) => updateStage(index, { usesDocumentSearch: event.target.checked })} />
                  מסמכים
                </label>
              </div>
              <label>
                הנחיות שלב
                <textarea dir="ltr" lang="en" rows={3} value={stage.instructionOverride ?? ''} onChange={(event) => updateStage(index, { instructionOverride: event.target.value })} />
              </label>
            </article>
          ))}
        </div>
        <datalist id="artifact-type-suggestions">
          {artifactSuggestions.map((artifact) => (
            <option key={artifact} value={artifact} />
          ))}
        </datalist>
        <div className="prompt-modal-actions">
          <div className="toolbar-actions">
            <button className="secondary" type="button" onClick={addStage}>
              <Plus size={16} />
              שלב
            </button>
            <button className="secondary" type="button" onClick={() => downloadJson(draft.name, draft)}>
              <Download size={16} />
              ייצוא
            </button>
            <button className="secondary" type="button" onClick={() => onApplyToProject(draft)}>
              <Workflow size={16} />
              החלה בפרויקט
            </button>
            <button className="secondary" type="button" onClick={() => onArchive(draft.id, !draft.archivedAt)} disabled={draft.isDefault}>
              {draft.archivedAt ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              {draft.archivedAt ? 'שחזור' : 'ארכוב'}
            </button>
            <button className="secondary" type="button" onClick={() => onDelete(draft.id)} disabled={draft.isDefault}>
              <Trash2 size={16} />
              מחיקה
            </button>
          </div>
          <button className="run-button" type="button" onClick={() => onSave(draft)}>
            <Save size={17} />
            שמירה
          </button>
        </div>
      </section>
    </div>
  );
}

function AgentManagerModal({
  open,
  agents,
  error,
  onClose,
  onCreate,
  onSave,
  onArchive,
  onDelete,
  onResetBuiltin,
  onImport,
}: {
  open: boolean;
  agents: AgentConfig[];
  error: string;
  onClose: () => void;
  onCreate: () => Promise<AgentConfig | undefined>;
  onSave: (agent: AgentConfig) => void;
  onArchive: (agentId: string, archived: boolean) => void;
  onDelete: (agentId: string) => void;
  onResetBuiltin: (agentId: string) => void;
  onImport: (file: File) => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const visibleAgents = agents.filter((agent) => !agent.hiddenFromWorkflow);
  const selected = visibleAgents.find((agent) => agent.id === selectedId) ?? visibleAgents[0];
  const [draft, setDraft] = useState<AgentConfig | undefined>(selected);

  useEffect(() => {
    const next = visibleAgents.find((agent) => agent.id === selectedId) ?? visibleAgents[0];
    setDraft(next);
    if (next && next.id !== selectedId) setSelectedId(next.id);
  }, [visibleAgents, selectedId]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="prompt-modal management-modal" role="dialog" aria-modal="true" aria-label="ניהול סוכנים" onClick={(event) => event.stopPropagation()}>
        <div className="prompt-modal-header">
          <div>
            <p className="eyebrow">סוכנים</p>
            <h2>ניהול סוכנים</h2>
          </div>
          <IconButton label="סגירה" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        {error ? <p className="stage-error"><AlertCircle size={15} />{error}</p> : null}
        <div className="manager-create-row">
          <label>
            סוכן
            <select value={draft?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)} disabled={!visibleAgents.length}>
              {visibleAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}{agent.isOverridden ? ' · נערך' : ''}{agent.archivedAt ? ' · ארכיון' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary"
            type="button"
            onClick={async () => {
              const agent = await onCreate();
              if (!agent) return;
              setSelectedId(agent.id);
              setDraft(agent);
            }}
          >
            <Plus size={16} />
            סוכן חדש
          </button>
          <label className="upload-button">
            <Upload size={16} />
            ייבוא
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) onImport(file);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        {draft ? (
          <>
            <div className="manager-editor-grid">
              <label>
                שם
                <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </label>
              <label>
                תיאור
                <input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
              </label>
            </div>
            <label>
              תוצרים
              <input list="artifact-type-suggestions" value={listToText(draft.artifactTypes)} onChange={(event) => setDraft({ ...draft, artifactTypes: textToList(event.target.value) })} />
            </label>
            <div className="manager-flags">
              <label>
                <input type="checkbox" checked={draft.usesSearch} onChange={(event) => setDraft({ ...draft, usesSearch: event.target.checked })} />
                חיפוש
              </label>
              <label>
                <input type="checkbox" checked={draft.usesDocumentSearch} onChange={(event) => setDraft({ ...draft, usesDocumentSearch: event.target.checked })} />
                מסמכים
              </label>
            </div>
            <label>
              הנחיה
              <textarea dir="ltr" lang="en" rows={9} value={draft.instruction} onChange={(event) => setDraft({ ...draft, instruction: event.target.value })} />
            </label>
            <div className="prompt-modal-actions">
              <div className="toolbar-actions">
                <button className="secondary" type="button" onClick={() => downloadJson(draft.name, draft)}>
                  <Download size={16} />
                  ייצוא
                </button>
                {draft.kind === 'builtin' ? (
                  <button className="secondary" type="button" onClick={() => onResetBuiltin(draft.id)} disabled={!draft.isOverridden}>
                    <RotateCcw size={16} />
                    איפוס
                  </button>
                ) : (
                  <>
                    <button className="secondary" type="button" onClick={() => onArchive(draft.id, !draft.archivedAt)}>
                      {draft.archivedAt ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                      {draft.archivedAt ? 'שחזור' : 'ארכוב'}
                    </button>
                    <button className="secondary" type="button" onClick={() => onDelete(draft.id)}>
                      <Trash2 size={16} />
                      מחיקה
                    </button>
                  </>
                )}
              </div>
              <button className="run-button" type="button" onClick={() => onSave(draft)}>
                <Save size={17} />
                שמירה
              </button>
            </div>
          </>
        ) : (
          <p className="empty-copy">אין סוכנים.</p>
        )}
      </section>
    </div>
  );
}

function ApiNotice({ hasKey }: { hasKey: boolean }) {
  if (!isLocalDev) {
    return (
      <aside className="api-notice ready">
        <Check size={18} />
        המערכת רצה במצב פרוס. פרטי הגישה לסוכנים נקראים מסביבת השרת.
      </aside>
    );
  }

  if (hasKey) {
    return (
      <aside className="api-notice ready">
        <Check size={18} />
        מפתח Gemini זוהה בסביבה המקומית. להפעלת ADK הריצו: <code dir="ltr">npm run adk</code>
      </aside>
    );
  }
  return (
    <aside className="api-notice warning">
      <AlertCircle size={18} />
      הוסיפו <code dir="ltr">GOOGLE_API_KEY</code> או <code dir="ltr">GEMINI_API_KEY</code> לקובץ <code dir="ltr">.env</code>, ואז הפעילו מחדש את Vite.
    </aside>
  );
}

export function App() {
  const [state, setState] = useState<AppState>(initialState);
  const [activeProject, setActiveProject] = useState<ProjectRecord>();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [workflowTemplates, setWorkflowTemplates] = useState<WorkflowTemplate[]>([]);
  const [builtinAgents, setBuiltinAgents] = useState<AgentConfig[]>([]);
  const [customAgents, setCustomAgents] = useState<AgentConfig[]>([]);
  const [appError, setAppError] = useState('');
  const [projectManagerError, setProjectManagerError] = useState('');
  const [workflowManagerError, setWorkflowManagerError] = useState('');
  const [agentManagerError, setAgentManagerError] = useState('');
  const [openManager, setOpenManager] = useState<'projects' | 'workflows' | 'agents'>();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [runningStageId, setRunningStageId] = useState<string>();
  const [runningArtifactEditId, setRunningArtifactEditId] = useState<string>();
  const [artifactEditErrors, setArtifactEditErrors] = useState<Record<string, string>>({});
  const [agentInstructions, setAgentInstructions] = useState<Record<string, string>>({});
  const [agentInstructionError, setAgentInstructionError] = useState<string>('');
  const [promptDrafts, setPromptDrafts] = useState<Record<string, string>>({});
  const [editingPromptStageId, setEditingPromptStageId] = useState<string>();
  const [isWorkflowBoardCollapsed, setIsWorkflowBoardCollapsed] = useState(false);
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentError, setDocumentError] = useState('');
  const [previewDocument, setPreviewDocument] = useState<UploadedDocument>();
  const [documentPreviewMarkdown, setDocumentPreviewMarkdown] = useState('');
  const [documentPreviewLoading, setDocumentPreviewLoading] = useState(false);
  const [documentPreviewError, setDocumentPreviewError] = useState('');
  const [isContinuingWorkflow, setIsContinuingWorkflow] = useState(false);
  const stateRef = useRef(state);

  const activeStages = activeProject?.workflowSnapshot.stages?.length ? activeProject.workflowSnapshot.stages : stages;
  const agentOptions = useMemo(() => [...builtinAgents, ...customAgents], [builtinAgents, customAgents]);
  const runnableAgentOptions = useMemo(() => agentOptions.filter((agent) => !agent.archivedAt), [agentOptions]);
  const agentName = useMemo(
    () => (agentId: string) => agentOptions.find((agent) => agent.id === agentId)?.name ?? agentLabel(agentId),
    [agentOptions],
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  function commitWorkspace(nextState: AppState) {
    stateRef.current = nextState;
    setState(nextState);
  }

  function replaceProject(project: ProjectRecord) {
    setProjects((current) => {
      const exists = current.some((item) => item.id === project.id);
      const next = exists ? current.map((item) => (item.id === project.id ? project : item)) : [project, ...current];
      return [...next].sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)) || b.updatedAt.localeCompare(a.updatedAt));
    });
  }

  async function refreshBootstrap(preferredProjectId?: string) {
    const bootstrap = await fetchBootstrap();
    setWorkflowTemplates(bootstrap.workflowTemplates);
    setBuiltinAgents(bootstrap.builtinAgents);
    setCustomAgents(bootstrap.customAgents);

    let nextProjects = bootstrap.projects;
    if (!nextProjects.length) {
      const templateId = bootstrap.settings.defaultTemplateId || bootstrap.workflowTemplates.find((template) => template.isDefault)?.id || bootstrap.workflowTemplates[0]?.id;
      if (templateId) {
        const created = await createProject('החלטת רכש AYIT', templateId);
        nextProjects = [created];
      }
    }
    setProjects(nextProjects);

    const targetId =
      preferredProjectId ||
      bootstrap.settings.lastOpenedProjectId ||
      nextProjects.find((project) => !project.archivedAt)?.id ||
      nextProjects[0]?.id;
    if (targetId) {
      const loaded = await loadProject(targetId);
      setActiveProject(loaded);
      setState(loaded.workspace);
      replaceProject(loaded);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const bootstrap = await fetchBootstrap();
        let nextProjects = bootstrap.projects;
        setWorkflowTemplates(bootstrap.workflowTemplates);
        setBuiltinAgents(bootstrap.builtinAgents);
        setCustomAgents(bootstrap.customAgents);

        const legacyRaw = loadLegacyStateRaw();
        if (legacyRaw && !nextProjects.length) {
          try {
            const imported = await importLegacyProject(JSON.parse(legacyRaw));
            clearState();
            nextProjects = [imported];
          } catch {
            clearState();
          }
        }

        if (!nextProjects.length) {
          const templateId = bootstrap.settings.defaultTemplateId || bootstrap.workflowTemplates.find((template) => template.isDefault)?.id || bootstrap.workflowTemplates[0]?.id;
          if (templateId) {
            const created = await createProject('החלטת רכש AYIT', templateId);
            nextProjects = [created];
          }
        }

        if (cancelled) return;
        setProjects(nextProjects);
        const targetId =
          bootstrap.settings.lastOpenedProjectId ||
          nextProjects.find((project) => !project.archivedAt)?.id ||
          nextProjects[0]?.id;
        if (targetId) {
          const loaded = await loadProject(targetId);
          if (cancelled) return;
          setActiveProject(loaded);
          setState(loaded.workspace);
          replaceProject(loaded);
        }
        setAppError('');
      } catch (error) {
        if (!cancelled) setAppError(error instanceof Error ? error.message : 'לא ניתן לטעון את סביבת העבודה');
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (bootstrapping || !activeProject) return undefined;
    const record = updateProjectRecordWorkspace(activeProject, state);
    const handle = window.setTimeout(() => {
      saveProject(record)
        .then((saved) => {
          replaceProject(saved);
          setAppError('');
        })
        .catch((error) => setAppError(error instanceof Error ? error.message : 'שמירת הפרויקט נכשלה'));
    }, 450);
    return () => window.clearTimeout(handle);
  }, [state, activeProject?.id, bootstrapping]);

  useEffect(() => {
    let cancelled = false;
    fetchAgentInstructions()
      .then((instructions) => {
        if (cancelled) return;
        setAgentInstructions(instructions);
        setAgentInstructionError('');
      })
      .catch((error) => {
        if (cancelled) return;
        setAgentInstructionError(error instanceof Error ? error.message : 'לא ניתן לטעון את הנחיות הסוכן');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!activeProject) return undefined;
    fetchDocuments(activeProject.id)
      .then((items) => {
        if (cancelled) return;
        setDocuments(items);
        setDocumentError('');
      })
      .catch((error) => {
        if (cancelled) return;
        setDocumentError(error instanceof Error ? error.message : 'לא ניתן לטעון את המסמכים שהועלו');
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.id]);

  const activeStage = activeStages.find((stage) => stage.id === state.activeStageId) ?? activeStages[0];
  const selectedArtifact = useMemo(() => state.artifacts.find((artifact) => artifact.id === state.selectedArtifactId) ?? state.artifacts.at(-1), [state.artifacts, state.selectedArtifactId]);
  const selectedMessages = selectedArtifact ? state.artifactChats[selectedArtifact.id] ?? [] : [];
  const selectedPendingProposal = selectedArtifact
    ? [...state.artifactEditProposals].reverse().find((proposal) => proposal.artifactId === selectedArtifact.id && proposal.status === 'pending')
    : undefined;
  const projectReady = isProjectReady(state.project);
  const leadershipStage = activeStages.find((stage) => stage.id === 'leadership-package') ?? activeStages.at(-1);

  async function executeStage(stage: Stage, options?: { forceRerun?: boolean; sourceState?: AppState }): Promise<AppState | undefined> {
    const forceRerun = Boolean(options?.forceRerun);
    const sourceState = options?.sourceState ?? stateRef.current;
    if (!activeProject) return;
    if (!hasGeminiKey) {
      const blockedState = {
        ...sourceState,
        errors: {
          ...sourceState.errors,
          [stage.id]: 'חסר מפתח Gemini בפיתוח מקומי. הגדירו את .env והפעילו מחדש את Vite.',
        },
        activeStageId: stage.id,
      };
      commitWorkspace(blockedState);
      return;
    }

    const runnableState = forceRerun ? resetStageTree(sourceState, activeStages, stage.id) : sourceState;
    if (!isStageReady(runnableState, stage, activeStages)) {
      commitWorkspace({ ...runnableState, activeStageId: stage.id });
      return;
    }

    const stagePromptOverrides = Object.fromEntries(
      stage.agentApps
        .map((agentApp) => {
          const key = promptOverrideKey(stage.id, agentApp);
          const override = runnableState.agentPromptOverrides[key]?.trim();
          return [agentApp, override ?? ''];
        })
        .filter(([, value]) => Boolean(value)),
    );

    setRunningStageId(stage.id);
    const pendingState = {
      ...runnableState,
      errors: { ...runnableState.errors, [stage.id]: '' },
      activeStageId: stage.id,
    };
    commitWorkspace(pendingState);

    try {
      await activateDocumentSearchProject(activeProject.id);
      const contextArtifacts = getContextArtifacts(pendingState, stage, activeStages);
      const results = await runStage(
        activeProject.id,
        stage,
        pendingState.project,
        contextArtifacts,
        pendingState.selectedSolutions,
        stagePromptOverrides,
        runnableAgentOptions,
      );
      const artifacts = results.flatMap((result) => result.artifacts);
      const createdAt = new Date().toISOString();
      const runs = results.map((result, index) => ({
        id: `${stage.id}-${Date.now()}-${index}`,
        stageId: stage.id,
        agentApp: stage.agentApps[index],
        status: 'success' as const,
        createdAt,
        prompt: result.prompt,
        events: result.events,
      }));

      const latestState = stateRef.current;
      const nextState = {
        ...latestState,
        artifacts: [
          ...latestState.artifacts.filter((artifact) => artifact.stageId !== stage.id),
          ...artifacts,
        ],
        runs: [...latestState.runs, ...runs],
        selectedArtifactId: artifacts.at(-1)?.id ?? latestState.selectedArtifactId,
        errors: { ...latestState.errors, [stage.id]: '' },
      };
      commitWorkspace(nextState);
      return nextState;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'שגיאת ADK לא ידועה';
      const latestState = stateRef.current;
      const errorState = {
        ...latestState,
        errors: { ...latestState.errors, [stage.id]: message },
        runs: [
          ...latestState.runs,
          {
            id: `${stage.id}-${Date.now()}`,
            stageId: stage.id,
            agentApp: stage.agentApps.at(-1) ?? stage.id,
            status: 'error' as const,
            createdAt: new Date().toISOString(),
            prompt: '',
            events: [],
            error: message,
          },
        ],
      };
      commitWorkspace(errorState);
      return undefined;
    } finally {
      setRunningStageId(undefined);
    }
  }

  function nextIncompleteStage(workspace: AppState) {
    return activeStages.find((stage) => !stageHasArtifact(workspace, stage));
  }

  async function continueWorkflow() {
    if (isContinuingWorkflow || runningStageId) return;
    let nextState = stateRef.current;
    let stage = nextIncompleteStage(nextState);
    if (!stage || !isStageReady(nextState, stage, activeStages)) return;

    setIsContinuingWorkflow(true);
    try {
      while (stage && isStageReady(nextState, stage, activeStages)) {
        const result = await executeStage(stage, { sourceState: nextState });
        if (!result || !stageHasArtifact(result, stage)) break;
        nextState = result;
        stage = nextIncompleteStage(nextState);
      }
    } finally {
      setIsContinuingWorkflow(false);
      setRunningStageId(undefined);
    }
  }

  async function sendArtifactEdit(artifact: Artifact, message: string) {
    const trimmed = message.trim();
    if (!trimmed) return;
    if (!hasGeminiKey) {
      setArtifactEditErrors((current) => ({
        ...current,
        [artifact.id]: 'חסר מפתח Gemini בפיתוח מקומי. הגדירו את .env והפעילו מחדש את Vite.',
      }));
      return;
    }

    const userMessage: ArtifactChatMessage = {
      id: newId('artifact-chat'),
      artifactId: artifact.id,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    const transcript = [...(state.artifactChats[artifact.id] ?? []), userMessage];

    setRunningArtifactEditId(artifact.id);
    setArtifactEditErrors((current) => ({ ...current, [artifact.id]: '' }));
    setState((current) => ({
      ...current,
      artifactChats: {
        ...current.artifactChats,
        [artifact.id]: [...(current.artifactChats[artifact.id] ?? []), userMessage],
      },
    }));

    try {
      const result = await runArtifactEdit(state.project, artifact, transcript);
      const assistantMessage: ArtifactChatMessage = {
        id: newId('artifact-chat'),
        artifactId: artifact.id,
        role: 'assistant',
        content: result.assistantMessage,
        createdAt: new Date().toISOString(),
      };
      const proposal: ArtifactEditProposal | undefined = result.proposal
        ? {
            id: newId('artifact-proposal'),
            artifactId: artifact.id,
            status: 'pending',
            changeSummary: result.proposal.changeSummary,
            revisedArtifact: result.proposal.revisedArtifact,
            createdAt: new Date().toISOString(),
          }
        : undefined;

      setState((current) => ({
        ...current,
        artifactChats: {
          ...current.artifactChats,
          [artifact.id]: [...(current.artifactChats[artifact.id] ?? []), assistantMessage],
        },
        artifactEditProposals: proposal
          ? [
              ...current.artifactEditProposals.map((item) =>
                item.artifactId === artifact.id && item.status === 'pending' ? { ...item, status: 'rejected' as const } : item,
              ),
              proposal,
            ]
          : current.artifactEditProposals,
        runs: [
          ...current.runs,
          {
            id: newId('run'),
            stageId: 'artifact-edit',
            agentApp: 'artifact_editor_agent',
            status: 'success' as const,
            createdAt: new Date().toISOString(),
            prompt: result.prompt,
            events: result.events,
          },
        ],
      }));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'שגיאת עורך תוצרים לא ידועה';
      setArtifactEditErrors((current) => ({ ...current, [artifact.id]: errorMessage }));
      setState((current) => ({
        ...current,
        runs: [
          ...current.runs,
          {
            id: newId('run'),
            stageId: 'artifact-edit',
            agentApp: 'artifact_editor_agent',
            status: 'error',
            createdAt: new Date().toISOString(),
            prompt: '',
            events: [],
            error: errorMessage,
          },
        ],
      }));
    } finally {
      setRunningArtifactEditId(undefined);
    }
  }

  function applyArtifactProposal(artifact: Artifact, proposal: ArtifactEditProposal) {
    const revised = proposal.revisedArtifact;
    const updated: Artifact = {
      ...artifact,
      ...revised,
      content: revised.content || artifactToMarkdown(revised),
      rawText: JSON.stringify(revised, null, 2),
      parseStatus: 'parsed',
    };

    setState((current) => ({
      ...current,
      artifacts: current.artifacts.map((item) => (item.id === artifact.id ? updated : item)),
      artifactEditProposals: current.artifactEditProposals.map((item) =>
        item.id === proposal.id ? { ...item, status: 'applied' as const } : item,
      ),
    }));
  }

  function rejectArtifactProposal(proposal: ArtifactEditProposal) {
    setState((current) => ({
      ...current,
      artifactEditProposals: current.artifactEditProposals.map((item) =>
        item.id === proposal.id ? { ...item, status: 'rejected' as const } : item,
      ),
    }));
  }

  const editingPromptStage = activeStages.find((stage) => stage.id === editingPromptStageId);

  function openPromptEditor(stage: Stage) {
    const nextDrafts: Record<string, string> = {};
    for (const agentApp of stage.agentApps) {
      const key = promptOverrideKey(stage.id, agentApp);
      nextDrafts[key] = state.agentPromptOverrides[key] ?? agentOptions.find((agent) => agent.id === agentApp)?.instruction ?? agentInstructions[agentApp] ?? '';
    }
    setPromptDrafts((current) => ({ ...current, ...nextDrafts }));
    setEditingPromptStageId(stage.id);
  }

  function savePromptEdits() {
    if (!editingPromptStage) return;
    setState((current) => {
      const nextOverrides = { ...current.agentPromptOverrides };
      for (const agentApp of editingPromptStage.agentApps) {
        const key = promptOverrideKey(editingPromptStage.id, agentApp);
        const value = (promptDrafts[key] ?? '').trim();
        if (value) nextOverrides[key] = value;
        else delete nextOverrides[key];
      }
      return { ...current, agentPromptOverrides: nextOverrides };
    });
    setEditingPromptStageId(undefined);
  }

  async function refreshDocuments() {
    if (!activeProject) return;
    const items = await fetchDocuments(activeProject.id);
    setDocuments(items);
  }

  async function uploadDocuments(files: FileList | null) {
    const selectedFiles = Array.from(files ?? []);
    if (!selectedFiles.length || !activeProject) return;

    setDocumentsLoading(true);
    setDocumentError('');
    try {
      for (const file of selectedFiles) {
        await uploadDocument(activeProject.id, file);
      }
      await refreshDocuments();
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן להעלות את המסמך');
      await refreshDocuments().catch(() => undefined);
    } finally {
      setDocumentsLoading(false);
    }
  }

  async function openDocumentPreview(document: UploadedDocument) {
    setPreviewDocument(document);
    setDocumentPreviewMarkdown('');
    setDocumentPreviewError('');
    setDocumentPreviewLoading(true);
    try {
      if (!activeProject) return;
      setDocumentPreviewMarkdown(await fetchDocumentMarkdown(activeProject.id, document.id));
    } catch (error) {
      setDocumentPreviewError(error instanceof Error ? error.message : 'לא ניתן לטעון את ה-Markdown המומר');
    } finally {
      setDocumentPreviewLoading(false);
    }
  }

  async function downloadDocumentMarkdown(document: UploadedDocument) {
    try {
      if (!activeProject) return;
      const markdown =
        previewDocument?.id === document.id && documentPreviewMarkdown
          ? documentPreviewMarkdown
          : await fetchDocumentMarkdown(activeProject.id, document.id);
      download(`${document.filename.replace(/\.[^.]+$/, '')}.md`, markdown, 'text/markdown');
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן להוריד את ה-Markdown המומר');
    }
  }

  function downloadAllArtifactMarkdown() {
    if (!state.artifacts.length) return;
    downloadZip(
      zipFileName(state.project.name),
      state.artifacts.map((artifact, index) => ({
        name: indexedArtifactFileName(artifact, index),
        content: artifact.content || artifactToMarkdown(artifact),
        modifiedAt: artifact.createdAt,
      })),
    );
  }

  async function retryUploadedDocument(document: UploadedDocument) {
    if (!activeProject) return;
    setDocumentsLoading(true);
    setDocumentError('');
    try {
      await retryDocument(activeProject.id, document.id);
      await refreshDocuments();
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן לנסות מחדש את המסמך שהועלה');
      await refreshDocuments().catch(() => undefined);
    } finally {
      setDocumentsLoading(false);
    }
  }

  async function removeDocument(document: UploadedDocument) {
    if (!activeProject) return;
    setDocumentError('');
    try {
      await deleteDocument(activeProject.id, document.id);
      if (previewDocument?.id === document.id) {
        setPreviewDocument(undefined);
        setDocumentPreviewMarkdown('');
      }
      await refreshDocuments();
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן להסיר את המסמך שהועלה');
    }
  }

  async function switchProject(projectId: string) {
    if (!projectId) return;
    try {
      const loaded = await loadProject(projectId);
      setActiveProject(loaded);
      setState(loaded.workspace);
      replaceProject(loaded);
      setAppError('');
    } catch (error) {
      setAppError(error instanceof Error ? error.message : 'לא ניתן לטעון פרויקט');
    }
  }

  async function createManagedProject(name: string, templateId: string) {
    try {
      const project = await createProject(name, templateId);
      replaceProject(project);
      setActiveProject(project);
      setState(project.workspace);
      setProjectManagerError('');
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן ליצור פרויקט');
    }
  }

  async function duplicateManagedProject(projectId: string, name: string) {
    try {
      const project = await duplicateProject(projectId, name);
      replaceProject(project);
      setProjectManagerError('');
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן לשכפל פרויקט');
    }
  }

  async function archiveManagedProject(projectId: string, archived: boolean) {
    try {
      const project = await archiveProject(projectId, archived);
      replaceProject(project);
      setProjectManagerError('');
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן לעדכן פרויקט');
    }
  }

  async function deleteManagedProject(projectId: string) {
    if (!window.confirm('למחוק את הפרויקט ואת המסמכים שלו?')) return;
    try {
      await deleteProject(projectId);
      const remaining = projects.filter((project) => project.id !== projectId);
      setProjects(remaining);
      if (activeProject?.id === projectId) {
        const next = remaining.find((project) => !project.archivedAt) ?? remaining[0];
        if (next) await switchProject(next.id);
      }
      setProjectManagerError('');
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן למחוק פרויקט');
    }
  }

  async function exportManagedProject(project: ProjectRecord) {
    try {
      downloadJson(project.name, await exportProject(project.id));
      setProjectManagerError('');
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן לייצא פרויקט');
    }
  }

  function importManagedProject(file: File) {
    readJsonFile(
      file,
      async (payload) => {
        try {
          const project = await importProject(payload);
          replaceProject(project);
          setProjectManagerError('');
        } catch (error) {
          setProjectManagerError(error instanceof Error ? error.message : 'לא ניתן לייבא פרויקט');
        }
      },
      setProjectManagerError,
    );
  }

  async function saveManagedWorkflow(template: WorkflowTemplate) {
    try {
      const saved = await saveWorkflowTemplate(template);
      setWorkflowTemplates((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setWorkflowManagerError('');
    } catch (error) {
      setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן לשמור תהליך');
    }
  }

  async function duplicateManagedWorkflow(templateId: string, name: string) {
    try {
      const template = await duplicateWorkflowTemplate(templateId, name);
      setWorkflowTemplates((current) => [template, ...current]);
      setWorkflowManagerError('');
    } catch (error) {
      setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן לשכפל תהליך');
    }
  }

  async function archiveManagedWorkflow(templateId: string, archived: boolean) {
    try {
      const template = await archiveWorkflowTemplate(templateId, archived);
      setWorkflowTemplates((current) => current.map((item) => (item.id === template.id ? template : item)));
      setWorkflowManagerError('');
    } catch (error) {
      setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן לעדכן תהליך');
    }
  }

  async function deleteManagedWorkflow(templateId: string) {
    if (!window.confirm('למחוק את תבנית התהליך?')) return;
    try {
      await deleteWorkflowTemplate(templateId);
      setWorkflowTemplates((current) => current.filter((template) => template.id !== templateId));
      setWorkflowManagerError('');
    } catch (error) {
      setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן למחוק תהליך');
    }
  }

  async function setManagedDefaultWorkflow(templateId: string) {
    try {
      const template = await setDefaultWorkflowTemplate(templateId);
      setWorkflowTemplates((current) => current.map((item) => ({ ...item, isDefault: item.id === template.id })));
      setWorkflowManagerError('');
    } catch (error) {
      setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן להגדיר ברירת מחדל');
    }
  }

  function importManagedWorkflow(file: File) {
    readJsonFile(
      file,
      async (payload) => {
        try {
          const template = await importWorkflowTemplate(payload);
          setWorkflowTemplates((current) => [template, ...current]);
          setWorkflowManagerError('');
        } catch (error) {
          setWorkflowManagerError(error instanceof Error ? error.message : 'לא ניתן לייבא תהליך');
        }
      },
      setWorkflowManagerError,
    );
  }

  function applyWorkflowToActiveProject(template: WorkflowTemplate) {
    if (!activeProject) return;
    if (state.artifacts.length || state.runs.length) {
      const confirmed = window.confirm('החלפת תהליך הפרויקט תמחק תוצרים, הרצות ושיחות קיימות. להמשיך?');
      if (!confirmed) return;
    }
    const nextWorkspace: AppState = {
      ...initialState,
      project: state.project,
      activeStageId: template.stages[0]?.id ?? initialState.activeStageId,
    };
    const nextProject: ProjectRecord = {
      ...activeProject,
      templateId: template.id,
      workflowSnapshot: { ...template, isDefault: false },
      workspace: nextWorkspace,
      updatedAt: new Date().toISOString(),
    };
    setActiveProject(nextProject);
    setState(nextWorkspace);
    replaceProject(nextProject);
  }

  async function createManagedAgent() {
    try {
      const agent = await createCustomAgent({
        name: 'Custom Agent',
        description: '',
        instruction: '',
        usesSearch: false,
        usesDocumentSearch: true,
        artifactTypes: ['Artifact'],
      });
      setCustomAgents((current) => [agent, ...current]);
      setAgentManagerError('');
      return agent;
    } catch (error) {
      setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן ליצור סוכן');
      return undefined;
    }
  }

  async function saveManagedAgent(agent: AgentConfig) {
    try {
      if (agent.kind === 'builtin') {
        const saved = await saveBuiltinAgentOverride(agent);
        setBuiltinAgents((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      } else {
        const saved = await saveCustomAgent(agent);
        setCustomAgents((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      }
      setAgentManagerError('');
    } catch (error) {
      setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן לשמור סוכן');
    }
  }

  async function resetManagedBuiltinAgent(agentId: string) {
    try {
      const agent = await resetBuiltinAgentOverride(agentId);
      setBuiltinAgents((current) => current.map((item) => (item.id === agent.id ? agent : item)));
      setAgentManagerError('');
    } catch (error) {
      setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן לאפס סוכן');
    }
  }

  async function archiveManagedAgent(agentId: string, archived: boolean) {
    try {
      const agent = await archiveCustomAgent(agentId, archived);
      setCustomAgents((current) => current.map((item) => (item.id === agent.id ? agent : item)));
      setAgentManagerError('');
    } catch (error) {
      setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן לעדכן סוכן');
    }
  }

  async function deleteManagedAgent(agentId: string) {
    if (!window.confirm('למחוק את הסוכן?')) return;
    try {
      await deleteCustomAgent(agentId);
      setCustomAgents((current) => current.filter((agent) => agent.id !== agentId));
      setAgentManagerError('');
    } catch (error) {
      setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן למחוק סוכן');
    }
  }

  function importManagedAgent(file: File) {
    readJsonFile(
      file,
      async (payload) => {
        try {
          const agent = await importCustomAgent(payload);
          setCustomAgents((current) => [agent, ...current]);
          setAgentManagerError('');
        } catch (error) {
          setAgentManagerError(error instanceof Error ? error.message : 'לא ניתן לייבא סוכן');
        }
      },
      setAgentManagerError,
    );
  }

  const nextStageToContinue = nextIncompleteStage(state);
  const canContinueWorkflow = Boolean(
    activeProject &&
      hasGeminiKey &&
      !runningStageId &&
      !isContinuingWorkflow &&
      nextStageToContinue &&
      isStageReady(state, nextStageToContinue, activeStages),
  );

  return (
    <main>
      <div className="app-shell" lang="he" dir="rtl">
        <TopToolbar
          projects={projects}
          activeProject={activeProject}
          onSwitchProject={switchProject}
          onOpenProjects={() => setOpenManager('projects')}
          onOpenWorkflows={() => setOpenManager('workflows')}
          onOpenAgents={() => setOpenManager('agents')}
        />
        {bootstrapping ? (
          <aside className="api-notice ready">
            <RefreshCw size={18} />
            טוען סביבת עבודה...
          </aside>
        ) : null}
        {appError ? (
          <aside className="api-notice warning">
            <AlertCircle size={18} />
            {appError}
          </aside>
        ) : null}
        <ProjectPanel
          project={state.project}
          documents={documents}
          documentsLoading={documentsLoading}
          documentError={documentError}
          onChange={(project) => setState((current) => ({ ...current, project }))}
          onReset={() => {
            if (!window.confirm('לאפס את סביבת העבודה של הפרויקט הפעיל?')) return;
            setState({ ...initialState, project: state.project, activeStageId: activeStages[0]?.id ?? initialState.activeStageId });
          }}
          onUploadDocuments={uploadDocuments}
          onPreviewDocument={openDocumentPreview}
          onDownloadDocument={downloadDocumentMarkdown}
          onRetryDocument={retryUploadedDocument}
          onDeleteDocument={removeDocument}
        />
        <ApiNotice hasKey={hasGeminiKey} />

        <section className={isWorkflowBoardCollapsed ? 'workspace workflow-collapsed' : 'workspace'}>
          <div className={isWorkflowBoardCollapsed ? 'board collapsed' : 'board'}>
            <div className="board-header">
              <div>
                <p className="eyebrow">לוח עבודה</p>
                <h2>{stageTitle(activeStage)}</h2>
              </div>
              <div className="board-actions">
                <StatusPill status={projectReady ? 'ready' : 'locked'} />
                <button
                  className="run-button continue-button"
                  type="button"
                  onClick={continueWorkflow}
                  disabled={!canContinueWorkflow}
                  aria-label="Continue workflow"
                  title="Continue"
                >
                  <Play size={17} />
                  Continue
                </button>
                <button
                  className="icon-button board-toggle"
                  type="button"
                  aria-label={isWorkflowBoardCollapsed ? 'הרחבת לוח העבודה' : 'צמצום לוח העבודה'}
                  aria-expanded={!isWorkflowBoardCollapsed}
                  title={isWorkflowBoardCollapsed ? 'הרחבת לוח העבודה' : 'צמצום לוח העבודה'}
                  onClick={() => setIsWorkflowBoardCollapsed((current) => !current)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
            {isWorkflowBoardCollapsed ? (
              <ArtifactList
                artifacts={state.artifacts}
                selectedId={selectedArtifact?.id}
                onSelect={(artifactId) => setState((current) => ({ ...current, selectedArtifactId: artifactId }))}
                onExportAll={downloadAllArtifactMarkdown}
                embedded
              />
            ) : (
              <div className="board-body">
                <div className="stage-grid">
                  {activeStages.map((stage) => {
                    const status = getStageStatus(state, stage, runningStageId, activeStages);
                    return (
                      <StageCard
                        key={stage.id}
                        stage={stage}
                        status={status}
                        active={stage.id === activeStage.id}
                        hasKey={hasGeminiKey}
                        error={state.errors[stage.id]}
                        agentName={agentName}
                        onOpen={() => setState((current) => ({ ...current, activeStageId: stage.id }))}
                        onRun={() => executeStage(stage)}
                        onEditPrompt={() => openPromptEditor(stage)}
                        onRerun={() => executeStage(stage, { forceRerun: true })}
                        onRetry={() => executeStage(stage)}
                      />
                    );
                  })}
                </div>
                <GatePanel state={state} setState={setState} />
              </div>
            )}
          </div>

          <PromptEditorModal
            stage={editingPromptStage}
            open={Boolean(editingPromptStage)}
            drafts={promptDrafts}
            agentName={agentName}
            onChange={(stageId, agentApp, value) =>
              setPromptDrafts((current) => ({
                ...current,
                [promptOverrideKey(stageId, agentApp)]: value,
              }))
            }
            onClose={() => setEditingPromptStageId(undefined)}
            onSave={savePromptEdits}
            instructionsError={agentInstructionError}
          />

          <DocumentPreviewModal
            document={previewDocument}
            markdown={documentPreviewMarkdown}
            loading={documentPreviewLoading}
            error={documentPreviewError}
            onClose={() => setPreviewDocument(undefined)}
            onDownload={() => {
              if (previewDocument) downloadDocumentMarkdown(previewDocument);
            }}
          />

          <aside className={isWorkflowBoardCollapsed ? 'side-panel workflow-collapsed' : 'side-panel'}>
            {isWorkflowBoardCollapsed ? null : (
              <ArtifactList
                artifacts={state.artifacts}
                selectedId={selectedArtifact?.id}
                onSelect={(artifactId) => setState((current) => ({ ...current, selectedArtifactId: artifactId }))}
                onExportAll={downloadAllArtifactMarkdown}
              />
            )}
            <ArtifactPanel
              project={state.project}
              artifacts={state.artifacts}
              artifact={selectedArtifact}
              messages={selectedMessages}
              pendingProposal={selectedPendingProposal}
              editError={selectedArtifact ? artifactEditErrors[selectedArtifact.id] : undefined}
              isEditing={Boolean(selectedArtifact && runningArtifactEditId === selectedArtifact.id)}
              isRegeneratingPresentation={runningStageId === leadershipStage?.id}
              onUpdate={(artifact) =>
                setState((current) => ({
                  ...current,
                  artifacts: current.artifacts.map((item) => (item.id === artifact.id ? artifact : item)),
                }))
              }
              onSendEdit={sendArtifactEdit}
              onApplyProposal={applyArtifactProposal}
              onRejectProposal={rejectArtifactProposal}
              onRegeneratePresentation={() => {
                if (leadershipStage) executeStage(leadershipStage, { forceRerun: true });
              }}
            />
          </aside>
        </section>
        <ProjectManagerModal
          open={openManager === 'projects'}
          projects={projects}
          templates={workflowTemplates}
          activeProjectId={activeProject?.id}
          error={projectManagerError}
          onClose={() => setOpenManager(undefined)}
          onCreate={createManagedProject}
          onLoad={switchProject}
          onDuplicate={duplicateManagedProject}
          onArchive={archiveManagedProject}
          onDelete={deleteManagedProject}
          onExport={exportManagedProject}
          onImport={importManagedProject}
        />
        <WorkflowTemplateManagerModal
          open={openManager === 'workflows'}
          templates={workflowTemplates}
          agentOptions={agentOptions}
          error={workflowManagerError}
          onClose={() => setOpenManager(undefined)}
          onDuplicate={duplicateManagedWorkflow}
          onSave={saveManagedWorkflow}
          onArchive={archiveManagedWorkflow}
          onDelete={deleteManagedWorkflow}
          onDefault={setManagedDefaultWorkflow}
          onApplyToProject={applyWorkflowToActiveProject}
          onImport={importManagedWorkflow}
        />
        <AgentManagerModal
          open={openManager === 'agents'}
          agents={agentOptions}
          error={agentManagerError}
          onClose={() => setOpenManager(undefined)}
          onCreate={createManagedAgent}
          onSave={saveManagedAgent}
          onArchive={archiveManagedAgent}
          onDelete={deleteManagedAgent}
          onResetBuiltin={resetManagedBuiltinAgent}
          onImport={importManagedAgent}
        />
      </div>
    </main>
  );
}
