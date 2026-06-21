import { artifactToMarkdown, parsedFromUnknown } from './format';
import { artifactTypeLabel, normalizeArtifactType } from './i18n';
import type { AgentConfig, Artifact, ArtifactChatMessage, ParsedArtifact, Project, ProposedArtifact, Stage } from './types';
import { fallbackByArtifactType, userId } from './workflow';

type RunResult = {
  artifacts: Artifact[];
  events: unknown[];
  prompt: string;
};
type AgentRunner = (prompt: string) => Promise<unknown[]>;

export type AgentInstructionMap = Record<string, string>;

export type ArtifactEditResult = {
  assistantMessage: string;
  needsMoreInput: boolean;
  proposal?: {
    changeSummary: string;
    revisedArtifact: ProposedArtifact;
  };
  events: unknown[];
  prompt: string;
  rawText: string;
};

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function extractText(events: unknown[]) {
  const texts: string[] = [];
  for (const event of events) {
    const parts = (event as { content?: { parts?: unknown[] } }).content?.parts ?? [];
    for (const part of parts) {
      const text = (part as { text?: unknown }).text;
      if (typeof text === 'string' && text.trim()) texts.push(text);
    }
  }
  return texts.at(-1) ?? '';
}

function stripCodeFence(text: string) {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

const hebrewLetterPattern = /[\u0590-\u05ff]/g;
const englishLetterPattern = /[A-Za-z]/g;

function countPattern(text: string, pattern: RegExp) {
  return text.match(pattern)?.length ?? 0;
}

function isMostlyEnglish(text: string) {
  const englishLetters = countPattern(text, englishLetterPattern);
  const hebrewLetters = countPattern(text, hebrewLetterPattern);
  return englishLetters >= 24 && englishLetters > Math.max(hebrewLetters * 1.8, hebrewLetters + 18);
}

function sectionBodyText(body: string | string[]) {
  return Array.isArray(body) ? body.join('\n') : body;
}

function artifactVisibleText(artifact: ParsedArtifact & { content?: string }) {
  return [
    artifact.artifactTitle,
    artifact.summary,
    ...artifact.sections.flatMap((section) => [section.heading, sectionBodyText(section.body)]),
    ...artifact.risks,
    ...artifact.openQuestions,
    artifact.recommendedNextAction,
    artifact.content ?? '',
  ].join('\n');
}

function artifactNeedsTranslation(artifact: ParsedArtifact & { content?: string }) {
  return isMostlyEnglish(artifactVisibleText(artifact));
}

function editResultVisibleText(result: Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'>) {
  return [
    result.assistantMessage,
    result.proposal?.changeSummary ?? '',
    result.proposal?.revisedArtifact ? artifactVisibleText(result.proposal.revisedArtifact) : '',
  ].join('\n');
}

function parseArtifacts(text: string, fallbackType: string): ParsedArtifact[] {
  try {
    const parsed = JSON.parse(stripCodeFence(text));
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { artifacts?: unknown[] }).artifacts)) {
      return (parsed as { artifacts: unknown[] }).artifacts
        .map((artifact) => parsedFromUnknown(artifact, fallbackType))
        .filter((artifact): artifact is ParsedArtifact => Boolean(artifact));
    }
    const artifact = parsedFromUnknown(parsed, fallbackType);
    return artifact ? [artifact] : [];
  } catch {
    return [];
  }
}

function normalizeParsedArtifactsForStage(stage: Stage, artifacts: ParsedArtifact[]) {
  return artifacts.map((artifact, index) => {
    const normalizedType = normalizeArtifactType(artifact.artifactType);
    const artifactType = stage.artifactTypes.includes(normalizedType)
      ? normalizedType
      : stage.artifactTypes[index] ?? stage.artifactTypes.at(-1) ?? artifact.artifactType;
    return { ...artifact, artifactType };
  });
}

function createRawArtifact(stage: Stage, agentApp: string, rawText: string): Artifact {
  const fallbackType = stage.artifactTypes.at(-1) ?? 'Artifact';
  const fallback = fallbackByArtifactType[fallbackType] ?? {
    artifactTitle: artifactTypeLabel(fallbackType),
    artifactType: fallbackType,
    summary: 'לא ניתן היה לנתח את תגובת הסוכן כ-JSON תקין. התגובה הגולמית נשמרת למטה.',
    sections: [{ heading: 'תגובה גולמית', body: rawText }],
    risks: ['בדקו את התגובה הזו לפני שימוש בה בהמשך התהליך.'],
    openQuestions: [],
    recommendedNextAction: 'נסו להריץ את הסוכן מחדש או ערכו את התוצר ידנית.',
  };

  return {
    ...fallback,
    id: newId('artifact'),
    stageId: stage.id,
    agentApp,
    createdAt: new Date().toISOString(),
    content: rawText || artifactToMarkdown(fallback),
    rawText,
    parseStatus: 'raw',
  };
}

function createArtifact(stage: Stage, agentApp: string, parsed: ParsedArtifact, rawText: string): Artifact {
  return {
    ...parsed,
    id: newId('artifact'),
    stageId: stage.id,
    agentApp,
    createdAt: new Date().toISOString(),
    content: artifactToMarkdown(parsed),
    rawText,
    parseStatus: 'parsed',
  };
}

function artifactContext(artifacts: Artifact[]) {
  if (!artifacts.length) return 'No upstream artifacts yet.';
  return artifacts
    .map((artifact) => `## ${artifact.artifactType}\n${artifact.content}`)
    .join('\n\n---\n\n');
}

const humanInputArtifactType = 'Human Source Input';

type ProjectInputRow = {
  label: string;
  promptLabel: string;
  value: string;
};

function mergedProjectValue(...values: Array<string | undefined>) {
  const seen = new Set<string>();
  return values
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .filter((value) => {
      if (seen.has(value)) return false;
      seen.add(value);
      return true;
    })
    .join('\n');
}

function projectInputRows(project: Project): ProjectInputRow[] {
  return [
    {
      label: '1. מה הפרויקט',
      promptLabel: '1. מה הפרויקט / What project',
      value: mergedProjectValue(project.name, project.projectSimpleDescription),
    },
    {
      label: '2. למה עכשיו',
      promptLabel: '2. למה עכשיו / Why now',
      value: mergedProjectValue(project.whyNow, project.whyNowReason),
    },
    {
      label: '3. מה עבד טוב עד היום',
      promptLabel: '3. מה עבד טוב עד היום / What has worked well so far',
      value: mergedProjectValue(project.workedSoFar, project.workedSoFarDetails),
    },
    {
      label: '4. מה לא עבד טוב עד היום',
      promptLabel: '4. מה לא עבד טוב עד היום / What has not worked well so far',
      value: mergedProjectValue(project.notWorkedSoFar, project.notWorkedSoFarDetails),
    },
    {
      label: '5. לאן רוצים להגיע',
      promptLabel: '5. לאן רוצים להגיע / Desired destination',
      value: mergedProjectValue(project.desiredOutcome, project.desiredOutcomeDetails),
    },
    {
      label: '6. מה בפנים',
      promptLabel: '6. מה בפנים / In scope',
      value: mergedProjectValue(project.inScope, project.inScopeDetails),
    },
    {
      label: '7. מה בחוץ',
      promptLabel: '7. מה בחוץ / Out of scope',
      value: mergedProjectValue(project.outOfScope, project.outOfScopeDetails),
    },
    {
      label: '8. איך מודדים הצלחה',
      promptLabel: '8. איך מודדים הצלחה / How success is measured',
      value: mergedProjectValue(project.successMeasures, project.successSignals),
    },
  ];
}

function projectContext(project: Project) {
  return projectInputRows(project).map((row) => `${row.promptLabel}: ${row.value || 'Unspecified'}`).join('\n');
}

function projectInputMarkdown(project: Project) {
  return `# קלט המשתמש

${projectInputRows(project)
  .map((row) => `## ${row.label}\n${row.value || 'לא צוין.'}`)
  .join('\n\n')}
`;
}

export function createHumanInputArtifact(stage: Stage, project: Project): Artifact {
  const rows = projectInputRows(project);
  const missingLabels = rows.filter((row) => !row.value).map((row) => row.label);
  const content = projectInputMarkdown(project);

  return {
    id: newId('artifact'),
    stageId: stage.id,
    agentApp: 'human_input',
    createdAt: new Date().toISOString(),
    artifactTitle: 'קלט המשתמש',
    artifactType: humanInputArtifactType,
    summary: 'תיעוד מקור של תשובות המשתמש לשדות הפרויקט בתחילת התהליך.',
    sections: rows.map((row) => ({
      heading: row.label,
      body: row.value || 'לא צוין.',
    })),
    risks: missingLabels.length ? ['חלק משדות הקלט לא מולאו ולכן התוצרים הבאים צריכים לשמר אי-ודאות.'] : [],
    openQuestions: missingLabels.map((label) => `${label}: חסר קלט משתמש.`),
    recommendedNextAction: 'השתמשו בקלט זה כמקור אנושי לצד התוצרים שנוצרו על ידי הסוכנים.',
    content,
    rawText: content,
    parseStatus: 'parsed',
  };
}

function chatContext(messages: ArtifactChatMessage[]) {
  if (!messages.length) return 'No artifact edit conversation yet.';
  return messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join('\n');
}

function parseArtifactEditResponse(text: string, fallbackArtifact: Artifact): Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'> {
  try {
    const parsed = JSON.parse(stripCodeFence(text)) as {
      assistantMessage?: unknown;
      needsMoreInput?: unknown;
      proposal?: {
        changeSummary?: unknown;
        revisedArtifact?: unknown;
      };
    };
    const assistantMessage =
      typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
        ? parsed.assistantMessage.trim()
        : 'בדקתי את בקשת עריכת התוצר.';
    const artifact = parsed.proposal?.revisedArtifact
      ? parsedFromUnknown(parsed.proposal.revisedArtifact, fallbackArtifact.artifactType)
      : undefined;

    if (!artifact) {
      return {
        assistantMessage,
        needsMoreInput: Boolean(parsed.needsMoreInput),
      };
    }

    const normalizedArtifact = {
      ...artifact,
      artifactType: normalizeArtifactType(artifact.artifactType),
    };
    const record = parsed.proposal?.revisedArtifact as { content?: unknown };
    const content = typeof record.content === 'string' && record.content.trim() ? record.content : artifactToMarkdown(normalizedArtifact);
    return {
      assistantMessage,
      needsMoreInput: false,
      proposal: {
        changeSummary:
          typeof parsed.proposal?.changeSummary === 'string' && parsed.proposal.changeSummary.trim()
            ? parsed.proposal.changeSummary.trim()
            : 'הצעת עדכון לתוצר.',
        revisedArtifact: {
          ...normalizedArtifact,
          content,
        },
      },
    };
  } catch {
    return {
      assistantMessage: text.trim() || 'עורך התוצרים לא החזיר תגובה קריאה.',
      needsMoreInput: false,
    };
  }
}

export function buildPrompt(stage: Stage, agentApp: string, project: Project, artifacts: Artifact[], selectedSolutions: string[]) {
  const targetArtifacts = stage.artifactTypes.join(', ');
  const selected = selectedSolutions.length ? selectedSolutions.map((solution) => `- ${solution}`).join('\n') : 'None selected.';

  return `You are running the AYIT procurement workflow stage "${stage.title}" as ${agentApp}.

Generate the target artifact type(s): ${targetArtifacts}.

Core rule: agents do not talk directly to each other. Treat the upstream artifacts below as the source of truth.

For the first workflow stage, treat every non-empty Project context field as human source input and account for all 8 fields in the generated artifact. When fields are sparse or missing, preserve that uncertainty as open questions instead of inventing details.

Language rule: think and follow instructions in English if that improves reasoning quality, but every user-visible prose value you return must be in Hebrew for a right-to-left UI. This includes artifactTitle, summary, section headings, section body text, risks, openQuestions, and recommendedNextAction. Keep product names, vendor names, URLs, filenames, acronyms, and exact evidence quotes unchanged when translation would damage meaning. The artifactType field is a machine identifier and must remain exactly one of the requested English artifact type strings.

Return strict JSON only. For a single artifact, return:
{
  "artifactTitle": "... Hebrew title ...",
  "artifactType": "${stage.artifactTypes.at(-1) ?? 'Artifact'}",
  "summary": "... Hebrew summary ...",
  "sections": [{"heading": "... Hebrew heading ...", "body": "... Hebrew body or array of Hebrew strings"}],
  "risks": ["... Hebrew risk ..."],
  "openQuestions": ["... Hebrew question ..."],
  "recommendedNextAction": "... Hebrew next action ..."
}

If this stage requests multiple artifacts, return:
{
  "artifacts": [
    {
      "artifactTitle": "... Hebrew title ...",
      "artifactType": "... exact requested English artifact type ...",
      "summary": "... Hebrew summary ...",
      "sections": [{"heading": "... Hebrew heading ...", "body": "... Hebrew body or array of Hebrew strings"}],
      "risks": ["... Hebrew risk ..."],
      "openQuestions": ["... Hebrew question ..."],
      "recommendedNextAction": "... Hebrew next action ..."
    }
  ]
}

Project context:
${projectContext(project)}

Human-selected solutions:
${selected}

Upstream artifacts:
${artifactContext(artifacts)}`;
}

function buildPromptWithOverride(basePrompt: string, override?: string) {
  const trimmed = override?.trim();
  if (!trimmed) return basePrompt;

  return `Run-specific system prompt override for ${new Date().toISOString()}:
${trimmed}

---

${basePrompt}`;
}

export function buildArtifactEditPrompt(project: Project, artifact: Artifact, messages: ArtifactChatMessage[]) {
  return `You are editing one AYIT procurement artifact through a human review workflow.

Return strict JSON only using your artifact edit response contract.

Language rule: think and follow instructions in English if useful, but return every user-visible prose field in Hebrew. This includes assistantMessage, changeSummary, revised artifact title, summary, sections, risks, open questions, recommended next action, and revised Markdown content. Keep artifactType exactly "${artifact.artifactType}" because it is a workflow machine identifier. Preserve product names, vendor names, URLs, filenames, acronyms, and exact evidence quotes when translation would damage meaning.

Project context:
${projectContext(project)}

Current artifact metadata:
ID: ${artifact.id}
Artifact title: ${artifact.artifactTitle}
Artifact type: ${artifact.artifactType}
Stage ID: ${artifact.stageId}
Parse status: ${artifact.parseStatus}

Current artifact summary:
${artifact.summary || 'No summary.'}

Current artifact Markdown:
${artifact.content || 'No content.'}

Artifact edit conversation:
${chatContext(messages)}`;
}

async function createSession(appName: string, sessionId: string, state: Record<string, unknown>) {
  const response = await fetch(`/adk/apps/${appName}/users/${userId}/sessions/${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  });

  if (!response.ok) {
    const text = await response.text();
    if (!text.includes('Session already exists')) {
      throw new Error(`יצירת סשן ADK נכשלה: ${response.status} ${text}`);
    }
  }
}

async function runAgent(appName: string, sessionId: string, prompt: string) {
  const response = await fetch('/adk/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appName,
      userId,
      sessionId,
      newMessage: {
        role: 'user',
        parts: [{ text: prompt }],
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`הרצת ADK נכשלה: ${response.status} ${text}`);
  }
  return (await response.json()) as unknown[];
}

async function runSavedCustomAgent(agentId: string, projectId: string, prompt: string) {
  const response = await fetch(`/api/custom-agents/${agentId}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, prompt }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`הרצת סוכן מותאם נכשלה: ${response.status} ${text}`);
  }
  const data = (await response.json()) as { events?: unknown[] };
  return data.events ?? [];
}

function artifactPayload(artifacts: ParsedArtifact[]) {
  return artifacts.length === 1 ? artifacts[0] : { artifacts };
}

function preserveArtifactTypes(translated: ParsedArtifact[], source: ParsedArtifact[]) {
  if (translated.length !== source.length) return source;
  return translated.map((artifact, index) => ({
    ...artifact,
    artifactType: source[index].artifactType,
  }));
}

function appendFallbackPrompt(originalPrompt: string, label: string, fallbackPrompt: string) {
  return `${originalPrompt}

---

${label}:
${fallbackPrompt}`;
}

function buildArtifactTranslationPrompt(stage: Stage, artifacts: ParsedArtifact[]) {
  return `You are the Hebrew translation fallback for the AYIT procurement workflow.

Think in English if useful, but return strict JSON only.
Translate every user-visible prose value to Hebrew for a right-to-left UI.
Preserve the existing JSON shape and all facts.
Do not translate or change artifactType values; they must remain exactly these machine identifiers: ${artifacts.map((artifact) => artifact.artifactType).join(', ')}.
Do not translate product names, vendor names, URLs, filenames, acronyms, or exact evidence quotes when translation would damage meaning.

Requested stage: ${stage.title}
Requested artifact types: ${stage.artifactTypes.join(', ')}

JSON to translate:
${JSON.stringify(artifactPayload(artifacts), null, 2)}`;
}

function buildArtifactRepairPrompt(stage: Stage, rawText: string) {
  return `You are repairing an AYIT procurement agent response for a Hebrew right-to-left UI.

Think in English if useful, but return strict JSON only.
Convert the raw response into the requested artifact JSON contract.
Every user-visible prose value must be in Hebrew.
Preserve facts, vendor names, product names, URLs, filenames, acronyms, and exact evidence quotes when translation would damage meaning.
The artifactType field is a machine identifier and must remain exactly one of: ${stage.artifactTypes.join(', ')}.

Requested stage: ${stage.title}
Requested artifact type(s): ${stage.artifactTypes.join(', ')}

Raw response:
${rawText}`;
}

async function repairArtifactsIfNeeded(runPrompt: AgentRunner, stage: Stage, rawText: string) {
  if (!rawText.trim()) return { artifacts: [] as ParsedArtifact[], events: [] as unknown[], prompt: '', rawText: '' };

  const prompt = buildArtifactRepairPrompt(stage, rawText);
  const events = await runPrompt(prompt);
  const repairedRawText = extractText(events);
  const artifacts = parseArtifacts(repairedRawText, stage.artifactTypes.at(-1) ?? 'Artifact');
  return {
    artifacts,
    events,
    prompt,
    rawText: repairedRawText,
  };
}

async function translateArtifactsIfNeeded(runPrompt: AgentRunner, stage: Stage, artifacts: ParsedArtifact[]) {
  if (!artifacts.some(artifactNeedsTranslation)) {
    return { artifacts, events: [] as unknown[], prompt: '', rawText: '' };
  }

  const prompt = buildArtifactTranslationPrompt(stage, artifacts);
  const events = await runPrompt(prompt);
  const translatedRawText = extractText(events);
  const translated = parseArtifacts(translatedRawText, stage.artifactTypes.at(-1) ?? 'Artifact');
  const accepted = translated.length === artifacts.length;

  return {
    artifacts: accepted ? preserveArtifactTypes(translated, artifacts) : artifacts,
    events,
    prompt,
    rawText: accepted ? translatedRawText : '',
  };
}

function buildArtifactEditTranslationPrompt(artifact: Artifact, result: Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'>) {
  return `You are the Hebrew translation fallback for the AYIT artifact editor.

Think in English if useful, but return strict JSON only using the artifact edit response contract.
Translate every user-visible prose value to Hebrew for a right-to-left UI.
Preserve the existing JSON shape and all facts.
If proposal.revisedArtifact exists, keep proposal.revisedArtifact.artifactType exactly "${result.proposal?.revisedArtifact.artifactType ?? artifact.artifactType}".
Do not translate product names, vendor names, URLs, filenames, acronyms, or exact evidence quotes when translation would damage meaning.

Current artifact machine type: ${artifact.artifactType}

JSON to translate:
${JSON.stringify(result, null, 2)}`;
}

function preserveEditArtifactType(
  translated: Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'>,
  source: Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'>,
  fallbackArtifact: Artifact,
) {
  if (source.proposal && !translated.proposal) return source;
  if (!translated.proposal?.revisedArtifact) return translated;
  return {
    ...translated,
    proposal: {
      ...translated.proposal,
      revisedArtifact: {
        ...translated.proposal.revisedArtifact,
        artifactType: source.proposal?.revisedArtifact.artifactType ?? fallbackArtifact.artifactType,
        content: translated.proposal.revisedArtifact.content || artifactToMarkdown(translated.proposal.revisedArtifact),
      },
    },
  };
}

async function translateArtifactEditIfNeeded(
  agentApp: string,
  sessionId: string,
  artifact: Artifact,
  result: Omit<ArtifactEditResult, 'events' | 'prompt' | 'rawText'>,
) {
  if (!isMostlyEnglish(editResultVisibleText(result))) {
    return { result, events: [] as unknown[], prompt: '', rawText: '' };
  }

  const prompt = buildArtifactEditTranslationPrompt(artifact, result);
  const events = await runAgent(agentApp, sessionId, prompt);
  const translatedRawText = extractText(events);
  const translated = parseArtifactEditResponse(translatedRawText, artifact);

  return {
    result: preserveEditArtifactType(translated, result, artifact),
    events,
    prompt,
    rawText: translatedRawText,
  };
}

export async function runStage(
  projectId: string,
  stage: Stage,
  project: Project,
  contextArtifacts: Artifact[],
  selectedSolutions: string[],
  agentPromptOverrides: Record<string, string> = {},
  agentConfigs: AgentConfig[] = [],
): Promise<RunResult[]> {
  const results: RunResult[] = [];
  let rollingArtifacts = [...contextArtifacts];

  for (const agentApp of stage.agentApps) {
    const agentConfig = agentConfigs.find((agent) => agent.id === agentApp && !agent.archivedAt);
    const customAgent = agentConfig?.kind === 'custom' ? agentConfig : undefined;
    const builtinAgentOverride =
      agentConfig?.kind === 'builtin' && agentConfig.isOverridden
        ? [
            `Saved built-in agent configuration override for ${agentConfig.name}:`,
            agentConfig.description ? `Description: ${agentConfig.description}` : '',
            agentConfig.instruction ? `Instruction:\n${agentConfig.instruction}` : '',
          ]
            .filter(Boolean)
            .join('\n\n')
        : '';
    const sessionId = `${stage.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const basePrompt = buildPrompt(stage, agentApp, project, rollingArtifacts, selectedSolutions);
    const override = [builtinAgentOverride, stage.instructionOverride, agentPromptOverrides[agentApp]].filter((value) => value?.trim()).join('\n\n');
    const prompt = buildPromptWithOverride(basePrompt, override);

    let events: unknown[];
    let runPrompt: AgentRunner;
    if (customAgent) {
      runPrompt = (nextPrompt) => runSavedCustomAgent(customAgent.id, projectId, nextPrompt);
      events = await runPrompt(prompt);
    } else {
      await createSession(agentApp, sessionId, {
        stageId: stage.id,
        projectId,
        projectName: project.name,
        selectedSolutions,
      });
      runPrompt = (nextPrompt) => runAgent(agentApp, sessionId, nextPrompt);
      events = await runPrompt(prompt);
    }
    let resultEvents = [...events];
    let resultPrompt = prompt;
    let rawText = extractText(events);
    let parsed = normalizeParsedArtifactsForStage(stage, parseArtifacts(rawText, stage.artifactTypes.at(-1) ?? 'Artifact'));

    if (!parsed.length) {
      const repaired = await repairArtifactsIfNeeded(runPrompt, stage, rawText);
      if (repaired.artifacts.length) {
        parsed = normalizeParsedArtifactsForStage(stage, repaired.artifacts);
        rawText = repaired.rawText;
        resultEvents = [...resultEvents, ...repaired.events];
        resultPrompt = appendFallbackPrompt(resultPrompt, 'Hebrew JSON repair fallback prompt', repaired.prompt);
      }
    }

    if (parsed.length) {
      const translated = await translateArtifactsIfNeeded(runPrompt, stage, parsed);
      parsed = translated.artifacts;
      if (translated.rawText) rawText = translated.rawText;
      if (translated.events.length) resultEvents = [...resultEvents, ...translated.events];
      if (translated.prompt) resultPrompt = appendFallbackPrompt(resultPrompt, 'Hebrew translation fallback prompt', translated.prompt);
    }

    const artifacts = parsed.length
      ? parsed.map((artifact) => createArtifact(stage, agentApp, artifact, rawText))
      : [createRawArtifact(stage, agentApp, rawText)];

    rollingArtifacts = [...rollingArtifacts, ...artifacts];
    results.push({ artifacts, events: resultEvents, prompt: resultPrompt });
  }

  return results;
}

export async function fetchAgentInstructions(): Promise<AgentInstructionMap> {
  const response = await fetch('/api/agent-instructions');
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`לא ניתן לטעון את הנחיות הסוכן: ${response.status} ${text}`);
  }
  return (await response.json()) as AgentInstructionMap;
}

export async function runArtifactEdit(project: Project, artifact: Artifact, messages: ArtifactChatMessage[]): Promise<ArtifactEditResult> {
  const agentApp = 'artifact_editor_agent';
  const sessionId = `artifact-edit-${artifact.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const prompt = buildArtifactEditPrompt(project, artifact, messages);

  await createSession(agentApp, sessionId, {
    artifactId: artifact.id,
    artifactType: artifact.artifactType,
    projectName: project.name,
  });

  const events = await runAgent(agentApp, sessionId, prompt);
  const rawText = extractText(events);
  const parsedResult = parseArtifactEditResponse(rawText, artifact);
  const translated = await translateArtifactEditIfNeeded(agentApp, sessionId, artifact, parsedResult);
  return {
    ...translated.result,
    events: [...events, ...translated.events],
    prompt: translated.prompt ? appendFallbackPrompt(prompt, 'Hebrew translation fallback prompt', translated.prompt) : prompt,
    rawText: translated.rawText || rawText,
  };
}
