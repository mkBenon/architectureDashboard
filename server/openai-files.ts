import fs from "node:fs/promises";
import path from "node:path";
import {
  getProject,
  getUpload,
  setProjectVectorStore,
  updateUploadIndexing,
  type WorkbenchDb,
} from "./db.js";

const OPENAI_BASE_URL = "https://api.openai.com/v1";

export async function indexUploadWithOpenAI(db: WorkbenchDb, uploadId: string) {
  const upload = getUpload(db, uploadId);
  const projectId = String(upload.project_id);

  if (!process.env.OPENAI_API_KEY) {
    return updateUploadIndexing(db, uploadId, {
      error: "OPENAI_API_KEY is not configured. File is stored locally but not indexed.",
      status: "not-indexed",
    });
  }

  updateUploadIndexing(db, uploadId, { status: "indexing" });

  try {
    const vectorStoreId = await ensureProjectVectorStore(db, projectId);
    const fileId = await uploadOpenAIFile({
      fileName: String(upload.original_name),
      filePath: String(upload.local_path),
      mimeType: String(upload.mime_type || "application/octet-stream"),
    });
    await attachFileToVectorStore(vectorStoreId, fileId);
    return updateUploadIndexing(db, uploadId, {
      openaiFileId: fileId,
      openaiVectorStoreId: vectorStoreId,
      status: "indexed",
    });
  } catch (error) {
    return updateUploadIndexing(db, uploadId, {
      error: error instanceof Error ? error.message : "OpenAI indexing failed.",
      status: "failed",
    });
  }
}

async function ensureProjectVectorStore(db: WorkbenchDb, projectId: string) {
  const project = getProject(db, projectId);
  if (typeof project.openai_vector_store_id === "string" && project.openai_vector_store_id) {
    return project.openai_vector_store_id;
  }

  const result = await openAiJson<{ id: string }>("/vector_stores", {
    body: {
      name: `${String(project.name)} document index`,
    },
    method: "POST",
  });
  setProjectVectorStore(db, projectId, result.id);
  return result.id;
}

async function uploadOpenAIFile({
  fileName,
  filePath,
  mimeType,
}: {
  fileName: string;
  filePath: string;
  mimeType: string;
}) {
  const bytes = await fs.readFile(filePath);
  const form = new FormData();
  form.append("purpose", "assistants");
  form.append("file", new Blob([bytes], { type: mimeType }), path.basename(fileName));

  const response = await fetch(`${OPENAI_BASE_URL}/files`, {
    body: form,
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    method: "POST",
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(extractOpenAiError(payload, response.status));
  }

  return String(payload.id);
}

async function attachFileToVectorStore(vectorStoreId: string, fileId: string) {
  return openAiJson(`/vector_stores/${encodeURIComponent(vectorStoreId)}/files`, {
    body: {
      file_id: fileId,
    },
    method: "POST",
  });
}

async function openAiJson<T>(
  endpoint: string,
  {
    body,
    method = "GET",
  }: {
    body?: Record<string, unknown>;
    method?: string;
  } = {},
) {
  const response = await fetch(`${OPENAI_BASE_URL}${endpoint}`, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    method,
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(extractOpenAiError(payload, response.status));
  }

  return payload as T;
}

function extractOpenAiError(payload: unknown, status: number) {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object" &&
    "message" in payload.error
  ) {
    return String(payload.error.message);
  }

  return `OpenAI request failed with HTTP ${status}.`;
}
