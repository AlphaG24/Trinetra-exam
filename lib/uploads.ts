import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { UploadedAsset } from "@/lib/types";

export const UPLOAD_ROOT = path.join(process.cwd(), "data", "uploads");
const ALLOWED_EXTENSIONS = new Set([".pdf", ".png", ".jpg", ".jpeg"]);
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const MAX_FILES_PER_BATCH = 60;
const MAX_BATCH_SIZE_BYTES = 180 * 1024 * 1024;

export function detectAssetRole(fileName: string): UploadedAsset["detectedRole"] {
  const name = fileName.toLowerCase();
  if (name.includes("answer") || name.includes("key") || name.includes("ans")) {
    return "answer-key";
  }
  if (name.includes("hint") || name.includes("solution") || name.includes("explanation")) {
    return "hint-solution";
  }
  if (name.includes("question") || name.includes("paper") || name.includes("test") || name.includes("mock")) {
    return "question-paper";
  }
  if (name.includes("folder")) {
    return "question-folder";
  }
  return "unclassified";
}

export async function storeUploadedFiles(files: File[], relativePaths: string[]): Promise<UploadedAsset[]> {
  if (files.length > MAX_FILES_PER_BATCH) {
    throw new Error(`Too many files in one upload. Limit is ${MAX_FILES_PER_BATCH}.`);
  }

  let batchSize = 0;
  for (const file of files) {
    const extension = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      throw new Error(`Unsupported file type for ${file.name}. Only PDF, PNG, JPG, and JPEG are allowed.`);
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`${file.name} is too large. Maximum file size is 15 MB.`);
    }
    batchSize += file.size;
  }

  if (batchSize > MAX_BATCH_SIZE_BYTES) {
    throw new Error("The total upload batch is too large. Split the upload into smaller parts.");
  }

  await fs.mkdir(UPLOAD_ROOT, { recursive: true });

  const batchId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const batchDir = path.join(UPLOAD_ROOT, batchId);
  await fs.mkdir(batchDir, { recursive: true });

  const assets: UploadedAsset[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const extension = path.extname(file.name);
    const baseName = path.basename(file.name, extension).replace(/[^a-zA-Z0-9-_]+/g, "-").replace(/-+/g, "-").toLowerCase();
    const safeName = `${String(index + 1).padStart(2, "0")}-${baseName || "asset"}${extension.toLowerCase()}`;
    const targetPath = path.join(batchDir, safeName);
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(targetPath, buffer);

    assets.push({
      name: file.name,
      relativePath: relativePaths[index] || undefined,
      storedPath: path.relative(process.cwd(), targetPath).replace(/\\/g, "/"),
      detectedRole: detectAssetRole(file.name)
    });
  }

  return assets;
}

export function resolveStoredAssetPath(storedPath: string) {
  const uploadRoot = path.resolve(UPLOAD_ROOT);
  const resolvedPath = path.resolve(process.cwd(), storedPath);
  const rootWithSeparator = `${uploadRoot}${path.sep}`;

  if (resolvedPath !== uploadRoot && !resolvedPath.startsWith(rootWithSeparator)) {
    throw new Error("Stored asset path is outside the upload directory.");
  }

  return resolvedPath;
}
