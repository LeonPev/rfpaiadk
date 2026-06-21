import type { Artifact, ArtifactSection, ParsedArtifact } from './types';
import { artifactMarkdownLabels } from './i18n';

type ZipFile = {
  name: string;
  content: string;
  modifiedAt?: Date | string;
};

const zipTextEncoder = new TextEncoder();
let crcTable: Uint32Array | undefined;

function bodyToMarkdown(body: string | string[]) {
  if (Array.isArray(body)) {
    return body.map((item) => `- ${item}`).join('\n');
  }
  return body;
}

function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    crcTable[index] = value >>> 0;
  }
  return crcTable;
}

function crc32(bytes: Uint8Array) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(value: Date | string | undefined) {
  const date = value instanceof Date ? value : value ? new Date(value) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = Math.min(Math.max(safeDate.getFullYear(), 1980), 2107);
  const dosTime = (safeDate.getHours() << 11) | (safeDate.getMinutes() << 5) | Math.floor(safeDate.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((safeDate.getMonth() + 1) << 5) | safeDate.getDate();
  return { dosTime, dosDate };
}

function safeZipPath(name: string) {
  const cleaned = name
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.replace(/[\u0000-\u001f\u007f]+/g, '').trim())
    .filter(Boolean)
    .join('/');
  return cleaned || 'artifact.md';
}

export function artifactToMarkdown(artifact: ParsedArtifact) {
  const sections = artifact.sections
    .map((section) => `## ${section.heading}\n${bodyToMarkdown(section.body)}`)
    .join('\n\n');

  const risks = artifact.risks.length ? artifact.risks.map((risk) => `- ${risk}`).join('\n') : `- ${artifactMarkdownLabels.noneCaptured}`;
  const questions = artifact.openQuestions.length
    ? artifact.openQuestions.map((question) => `- ${question}`).join('\n')
    : `- ${artifactMarkdownLabels.noneCaptured}`;

  return `# ${artifact.artifactTitle}

${artifact.summary}

${sections}

## ${artifactMarkdownLabels.risks}
${risks}

## ${artifactMarkdownLabels.openQuestions}
${questions}

## ${artifactMarkdownLabels.recommendedNextAction}
${artifact.recommendedNextAction}
`;
}

export function normalizeSections(value: unknown): ArtifactSection[] {
  if (!Array.isArray(value)) return [];
  return value.map((section, index) => {
    if (typeof section === 'string') {
      return { heading: `${artifactMarkdownLabels.section} ${index + 1}`, body: section };
    }
    const record = section as Record<string, unknown>;
    const heading = String(record.heading ?? record.title ?? `${artifactMarkdownLabels.section} ${index + 1}`);
    const body = record.body ?? record.content ?? '';
    if (Array.isArray(body)) return { heading, body: body.map(String) };
    return { heading, body: String(body) };
  });
}

export function parsedFromUnknown(value: unknown, fallbackType: string): ParsedArtifact | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const artifactTitle = String(record.artifactTitle ?? record.title ?? fallbackType);
  const artifactType = String(record.artifactType ?? record.type ?? fallbackType);
  const sections = normalizeSections(record.sections);
  return {
    artifactTitle,
    artifactType,
    summary: String(record.summary ?? ''),
    sections,
    risks: Array.isArray(record.risks) ? record.risks.map(String) : [],
    openQuestions: Array.isArray(record.openQuestions) ? record.openQuestions.map(String) : [],
    recommendedNextAction: String(record.recommendedNextAction ?? ''),
  };
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function createZip(files: ZipFile[]) {
  const localChunks: Array<Uint8Array<ArrayBuffer>> = [];
  const centralChunks: Array<Uint8Array<ArrayBuffer>> = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = zipTextEncoder.encode(safeZipPath(file.name));
    const contentBytes = zipTextEncoder.encode(file.content);
    const checksum = crc32(contentBytes);
    const { dosTime, dosDate } = toDosDateTime(file.modifiedAt);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, contentBytes.length, true);
    localView.setUint32(22, contentBytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, contentBytes.length, true);
    centralView.setUint32(24, contentBytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, contentBytes);
    centralChunks.push(centralHeader);
    offset += localHeader.length + contentBytes.length;
  }

  const centralOffset = offset;
  const centralSize = centralChunks.reduce((total, chunk) => total + chunk.length, 0);
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);

  return new Blob([...localChunks, ...centralChunks, endRecord], { type: 'application/zip' });
}

export function downloadZip(filename: string, files: ZipFile[]) {
  downloadBlob(filename, createZip(files));
}

export function artifactFileName(artifact: Artifact, extension: string) {
  const slug = artifact.artifactType.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'artifact'}.${extension}`;
}
