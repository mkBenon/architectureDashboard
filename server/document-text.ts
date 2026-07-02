import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";

const MAX_EXTRACTED_TEXT_CHARS = 60000;
const MAX_DOCX_XML_BYTES = 12 * 1024 * 1024;

export type DocumentTextExtraction = {
  error?: string;
  status: "extracted" | "empty" | "unsupported" | "failed";
  text: string;
};

type ZipEntry = {
  compressedSize: number;
  compressionMethod: number;
  localHeaderOffset: number;
  name: string;
};

export async function extractTextFromUploadFile({
  filename,
  localPath,
  mimeType,
}: {
  filename: string;
  localPath: string;
  mimeType?: string;
}): Promise<DocumentTextExtraction> {
  const extension = path.extname(filename || localPath).toLowerCase();
  const normalizedMime = (mimeType ?? "").toLowerCase();

  try {
    if (isPlainTextLike(extension, normalizedMime)) {
      return normalizeExtraction(await fs.readFile(localPath, "utf8"));
    }
    if (extension === ".docx" || normalizedMime.includes("wordprocessingml.document")) {
      const buffer = await fs.readFile(localPath);
      return normalizeExtraction(extractDocxText(buffer));
    }
    return { status: "unsupported", text: "" };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      status: "failed",
      text: "",
    };
  }
}

export function extractTextFromUploadFileSync({
  filename,
  localPath,
  mimeType,
}: {
  filename: string;
  localPath: string;
  mimeType?: string;
}): DocumentTextExtraction {
  const extension = path.extname(filename || localPath).toLowerCase();
  const normalizedMime = (mimeType ?? "").toLowerCase();

  try {
    if (isPlainTextLike(extension, normalizedMime)) {
      return normalizeExtraction(fsSync.readFileSync(localPath, "utf8"));
    }
    if (extension === ".docx" || normalizedMime.includes("wordprocessingml.document")) {
      return normalizeExtraction(extractDocxText(fsSync.readFileSync(localPath)));
    }
    return { status: "unsupported", text: "" };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      status: "failed",
      text: "",
    };
  }
}

export function extractDocxText(buffer: Buffer): string {
  const entries = readZipCentralDirectory(buffer);
  const documentEntries = entries.filter((entry) =>
    /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/i.test(entry.name),
  );
  const paragraphs: string[] = [];

  for (const entry of documentEntries) {
    const xml = readZipEntry(buffer, entry);
    if (!xml || xml.length > MAX_DOCX_XML_BYTES) {
      continue;
    }
    paragraphs.push(...extractWordParagraphs(xml.toString("utf8")));
  }

  return paragraphs.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function isPlainTextLike(extension: string, mimeType: string) {
  return (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    [".csv", ".json", ".md", ".txt", ".yaml", ".yml"].includes(extension)
  );
}

function normalizeExtraction(text: string): DocumentTextExtraction {
  const normalized = text
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
    .slice(0, MAX_EXTRACTED_TEXT_CHARS);

  return {
    status: normalized ? "extracted" : "empty",
    text: normalized,
  };
}

function readZipCentralDirectory(buffer: Buffer): ZipEntry[] {
  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new Error("DOCX central directory was not found.");
  }

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntry[] = [];
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    entries.push({ compressedSize, compressionMethod, localHeaderOffset, name });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

function findEndOfCentralDirectory(buffer: Buffer) {
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      return offset;
    }
  }
  return -1;
}

function readZipEntry(buffer: Buffer, entry: ZipEntry): Buffer | undefined {
  const headerOffset = entry.localHeaderOffset;
  if (headerOffset + 30 > buffer.length || buffer.readUInt32LE(headerOffset) !== 0x04034b50) {
    return undefined;
  }
  const nameLength = buffer.readUInt16LE(headerOffset + 26);
  const extraLength = buffer.readUInt16LE(headerOffset + 28);
  const dataOffset = headerOffset + 30 + nameLength + extraLength;
  const dataEnd = dataOffset + entry.compressedSize;
  if (dataOffset < 0 || dataEnd > buffer.length) {
    return undefined;
  }
  const compressed = buffer.subarray(dataOffset, dataEnd);
  if (entry.compressionMethod === 0) {
    return compressed;
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(compressed);
  }
  return undefined;
}

function extractWordParagraphs(xml: string) {
  const blocks = xml.match(/<w:p[\s\S]*?<\/w:p>/g) ?? [];
  return blocks
    .map((block) => {
      const withLineBreaks = block.replace(/<w:(?:br|tab)\b[^>]*\/>/g, "\n");
      const textRuns = [...withLineBreaks.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) =>
        decodeXmlText(match[1]),
      );
      return textRuns.join("").replace(/\n{2,}/g, "\n").trim();
    })
    .filter(Boolean);
}

function decodeXmlText(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
