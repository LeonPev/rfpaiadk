import {
  AlertCircle,
  AlignLeft,
  AlignRight,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileDown,
  FileJson,
  FileText,
  Library,
  MonitorPlay,
  MessageSquare,
  Pencil,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchAgentInstructions, runArtifactEdit, runStage } from './adkClient';
import {
  deleteDocument,
  fetchDocumentMarkdown,
  fetchDocuments,
  retryDocument,
  uploadDocument,
  type UploadedDocument,
} from './documentClient';
import { artifactFileName, artifactToMarkdown, download } from './format';
import { agentLabel, artifactTitleLabel, artifactTypeLabel, normalizeArtifactType, stageDescription, stageTitle, statusLabel } from './i18n';
import { buildPresentationHtml, isFinalPresentationArtifact, presentationFileName } from './reportBuilder';
import { clearState, loadState, saveState } from './storage';
import type { AppState, Artifact, ArtifactChatMessage, ArtifactEditProposal, Project, Stage } from './types';
import {
  getContextArtifacts,
  getStageStatus,
  initialState,
  isProjectReady,
  isStageReady,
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

function promptOverrideKey(stageId: string, agentApp: string) {
  return `${stageId}::${agentApp}`;
}

function collectDownstreamStageIds(stageId: string) {
  const startIndex = stages.findIndex((stage) => stage.id === stageId);
  if (startIndex < 0) return new Set<string>();
  return new Set(stages.slice(startIndex).map((stage) => stage.id));
}

function resetStageTree(state: AppState, stageId: string): AppState {
  const affectedStageIds = collectDownstreamStageIds(stageId);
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
      <div className="project-grid">
        <label>
          פרויקט
          <input value={project.name} onChange={(event) => onChange(updateProject(project, 'name', event.target.value))} />
        </label>
        <label>
          נותן חסות
          <input value={project.sponsor} onChange={(event) => onChange(updateProject(project, 'sponsor', event.target.value))} />
        </label>
        <label>
          מועד החלטה
          <input
            type="date"
            value={project.decisionDeadline}
            onChange={(event) => onChange(updateProject(project, 'decisionDeadline', event.target.value))}
          />
        </label>
      </div>
      <label>
        הגדרת הבעיה
        <textarea
          rows={3}
          value={project.problemStatement}
          onChange={(event) => onChange(updateProject(project, 'problemStatement', event.target.value))}
        />
      </label>
      <div className="project-grid two">
        <label>
          בעלי עניין
          <textarea
            rows={3}
            value={project.stakeholders}
            onChange={(event) => onChange(updateProject(project, 'stakeholders', event.target.value))}
          />
        </label>
        <label>
          אילוצים
          <textarea
            rows={3}
            value={project.constraints}
            onChange={(event) => onChange(updateProject(project, 'constraints', event.target.value))}
          />
        </label>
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
          <span key={agent}>{agentLabel(agent)}</span>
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
  embedded = false,
}: {
  artifacts: Artifact[];
  selectedId?: string;
  onSelect: (artifactId: string) => void;
  embedded?: boolean;
}) {
  return (
    <section className={embedded ? 'artifact-list embedded' : 'artifact-list'}>
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">תוצרים</p>
          <h2>{artifacts.length}</h2>
        </div>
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
  onChange,
  onClose,
  onSave,
  instructionsError,
}: {
  stage?: Stage;
  open: boolean;
  drafts: Record<string, string>;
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
        <p className="prompt-help">ערכו את הנחיות הסוכן לפני הרצת השלב. תוכן ההנחיות נשאר באנגלית ונשמר רק בסשן הנוכחי של הממשק.</p>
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
                {agentLabel(agentApp)}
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
  const [state, setState] = useState<AppState>(() => loadState());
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

  useEffect(() => saveState(state), [state]);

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
    fetchDocuments()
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
  }, []);

  const activeStage = stages.find((stage) => stage.id === state.activeStageId) ?? stages[0];
  const selectedArtifact = useMemo(() => state.artifacts.find((artifact) => artifact.id === state.selectedArtifactId) ?? state.artifacts.at(-1), [state.artifacts, state.selectedArtifactId]);
  const selectedMessages = selectedArtifact ? state.artifactChats[selectedArtifact.id] ?? [] : [];
  const selectedPendingProposal = selectedArtifact
    ? [...state.artifactEditProposals].reverse().find((proposal) => proposal.artifactId === selectedArtifact.id && proposal.status === 'pending')
    : undefined;
  const projectReady = isProjectReady(state.project);
  const leadershipStage = stages.find((stage) => stage.id === 'leadership-package');

  async function executeStage(stage: Stage, options?: { forceRerun?: boolean }) {
    const forceRerun = Boolean(options?.forceRerun);
    if (!hasGeminiKey) {
      setState((current) => ({
        ...current,
        errors: {
          ...current.errors,
          [stage.id]: 'חסר מפתח Gemini בפיתוח מקומי. הגדירו את .env והפעילו מחדש את Vite.',
        },
      }));
      return;
    }

    const sourceState = forceRerun ? resetStageTree(state, stage.id) : state;
    if (!isStageReady(sourceState, stage)) return;

    const stagePromptOverrides = Object.fromEntries(
      stage.agentApps
        .map((agentApp) => {
          const key = promptOverrideKey(stage.id, agentApp);
          const override = sourceState.agentPromptOverrides[key]?.trim();
          return [agentApp, override ?? ''];
        })
        .filter(([, value]) => Boolean(value)),
    );

    setRunningStageId(stage.id);
    setState((current) => {
      const base = forceRerun ? resetStageTree(current, stage.id) : current;
      return {
        ...base,
        errors: { ...base.errors, [stage.id]: '' },
        activeStageId: stage.id,
      };
    });

    try {
      const contextArtifacts = getContextArtifacts(sourceState, stage);
      const results = await runStage(stage, sourceState.project, contextArtifacts, sourceState.selectedSolutions, stagePromptOverrides);
      const artifacts = results.flatMap((result) => result.artifacts);
      const runs = results.map((result, index) => ({
        id: `${stage.id}-${Date.now()}-${index}`,
        stageId: stage.id,
        agentApp: stage.agentApps[index],
        status: 'success' as const,
        createdAt: new Date().toISOString(),
        prompt: result.prompt,
        events: result.events,
      }));

      setState((current) => ({
        ...current,
        artifacts: [
          ...current.artifacts.filter((artifact) => !stage.artifactTypes.includes(normalizeArtifactType(artifact.artifactType))),
          ...artifacts,
        ],
        runs: [...current.runs, ...runs],
        selectedArtifactId: artifacts.at(-1)?.id ?? current.selectedArtifactId,
        errors: { ...current.errors, [stage.id]: '' },
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'שגיאת ADK לא ידועה';
      setState((current) => ({
        ...current,
        errors: { ...current.errors, [stage.id]: message },
        runs: [
          ...current.runs,
          {
            id: `${stage.id}-${Date.now()}`,
            stageId: stage.id,
            agentApp: stage.agentApps.at(-1) ?? stage.id,
            status: 'error',
            createdAt: new Date().toISOString(),
            prompt: '',
            events: [],
            error: message,
          },
        ],
      }));
    } finally {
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

  const editingPromptStage = stages.find((stage) => stage.id === editingPromptStageId);

  function openPromptEditor(stage: Stage) {
    const nextDrafts: Record<string, string> = {};
    for (const agentApp of stage.agentApps) {
      const key = promptOverrideKey(stage.id, agentApp);
      nextDrafts[key] = state.agentPromptOverrides[key] ?? agentInstructions[agentApp] ?? '';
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
    const items = await fetchDocuments();
    setDocuments(items);
  }

  async function uploadDocuments(files: FileList | null) {
    const selectedFiles = Array.from(files ?? []);
    if (!selectedFiles.length) return;

    setDocumentsLoading(true);
    setDocumentError('');
    try {
      for (const file of selectedFiles) {
        await uploadDocument(file);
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
      setDocumentPreviewMarkdown(await fetchDocumentMarkdown(document.id));
    } catch (error) {
      setDocumentPreviewError(error instanceof Error ? error.message : 'לא ניתן לטעון את ה-Markdown המומר');
    } finally {
      setDocumentPreviewLoading(false);
    }
  }

  async function downloadDocumentMarkdown(document: UploadedDocument) {
    try {
      const markdown = previewDocument?.id === document.id && documentPreviewMarkdown ? documentPreviewMarkdown : await fetchDocumentMarkdown(document.id);
      download(`${document.filename.replace(/\.[^.]+$/, '')}.md`, markdown, 'text/markdown');
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן להוריד את ה-Markdown המומר');
    }
  }

  async function retryUploadedDocument(document: UploadedDocument) {
    setDocumentsLoading(true);
    setDocumentError('');
    try {
      await retryDocument(document.id);
      await refreshDocuments();
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן לנסות מחדש את המסמך שהועלה');
      await refreshDocuments().catch(() => undefined);
    } finally {
      setDocumentsLoading(false);
    }
  }

  async function removeDocument(document: UploadedDocument) {
    setDocumentError('');
    try {
      await deleteDocument(document.id);
      if (previewDocument?.id === document.id) {
        setPreviewDocument(undefined);
        setDocumentPreviewMarkdown('');
      }
      await refreshDocuments();
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'לא ניתן להסיר את המסמך שהועלה');
    }
  }

  return (
    <main>
      <div className="app-shell" lang="he" dir="rtl">
        <ProjectPanel
          project={state.project}
          documents={documents}
          documentsLoading={documentsLoading}
          documentError={documentError}
          onChange={(project) => setState((current) => ({ ...current, project }))}
          onReset={() => {
            clearState();
            setState(initialState);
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
                embedded
              />
            ) : (
              <div className="board-body">
                <div className="stage-grid">
                  {stages.map((stage) => {
                    const status = getStageStatus(state, stage, runningStageId);
                    return (
                      <StageCard
                        key={stage.id}
                        stage={stage}
                        status={status}
                        active={stage.id === activeStage.id}
                        hasKey={hasGeminiKey}
                        error={state.errors[stage.id]}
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
              isRegeneratingPresentation={runningStageId === 'leadership-package'}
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
      </div>
    </main>
  );
}
