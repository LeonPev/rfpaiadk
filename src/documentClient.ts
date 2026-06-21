export type UploadedDocument = {
  id: string;
  projectId: string;
  filename: string;
  fileType: string;
  status: 'converting' | 'indexing' | 'indexed' | 'failed';
  chunkCount: number;
  error: string;
  createdAt: string;
  updatedAt: string;
};

async function expectOk(response: Response, message: string) {
  if (response.ok) return;
  const text = await response.text();
  throw new Error(`${message}: ${response.status} ${text}`);
}

function expectDocument(data: { document?: UploadedDocument }, message: string) {
  if (!data.document) throw new Error(message);
  return data.document;
}

export async function fetchDocuments(projectId: string): Promise<UploadedDocument[]> {
  const response = await fetch(`/api/projects/${projectId}/documents`);
  await expectOk(response, 'לא ניתן לטעון את המסמכים שהועלו');
  const data = (await response.json()) as { documents?: UploadedDocument[] };
  return data.documents ?? [];
}

export async function uploadDocument(projectId: string, file: File): Promise<UploadedDocument> {
  const formData = new FormData();
  formData.append('file', file);
  const response = await fetch(`/api/projects/${projectId}/documents`, {
    method: 'POST',
    body: formData,
  });
  await expectOk(response, `לא ניתן להעלות את ${file.name}`);
  const data = (await response.json()) as { document?: UploadedDocument };
  return expectDocument(data, `העלאת ${file.name} לא החזירה מטא-דאטה של מסמך.`);
}

export async function fetchDocumentMarkdown(projectId: string, documentId: string): Promise<string> {
  const response = await fetch(`/api/projects/${projectId}/documents/${documentId}/markdown`);
  await expectOk(response, 'לא ניתן לטעון את ה-Markdown המומר');
  return response.text();
}

export async function retryDocument(projectId: string, documentId: string): Promise<UploadedDocument> {
  const response = await fetch(`/api/projects/${projectId}/documents/${documentId}/retry`, {
    method: 'POST',
  });
  await expectOk(response, 'לא ניתן לנסות מחדש את המסמך שהועלה');
  const data = (await response.json()) as { document?: UploadedDocument };
  return expectDocument(data, 'הניסיון מחדש לא החזיר מטא-דאטה של מסמך.');
}

export async function deleteDocument(projectId: string, documentId: string): Promise<void> {
  const response = await fetch(`/api/projects/${projectId}/documents/${documentId}`, {
    method: 'DELETE',
  });
  await expectOk(response, 'לא ניתן להסיר את המסמך שהועלה');
}

export async function activateDocumentSearchProject(projectId: string): Promise<void> {
  const response = await fetch(`/api/projects/${projectId}/documents/activate-search`, {
    method: 'POST',
  });
  await expectOk(response, 'לא ניתן להגדיר את פרויקט המסמכים הפעיל');
}
