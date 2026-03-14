import { promises as fs } from "node:fs";
import path from "node:path";
import type { ParseSummary, Question, QuestionType, UploadedAsset } from "@/lib/types";

type AssetWithText = UploadedAsset & {
  extractedText?: string;
};

type AssetSummaryLike = {
  questionFiles: AssetWithText[];
  answerFiles: AssetWithText[];
  folderFiles: AssetWithText[];
};

type GeminiExtractionResult = {
  detectedSubject: string;
  notes: string;
  warnings: string[];
  questions: Array<{
    number: number;
    prompt: string;
    topic: string;
    questionType: QuestionType;
    marks: number;
    negativeMarks: number;
    options: string[];
    answerRaw: string;
  }>;
};

const IMAGE_EXTENSIONS = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".bmp", "image/bmp"]
]);
const PDF_EXTENSIONS = new Map([[".pdf", "application/pdf"]]);
const MAX_FILE_COUNT = 10;
const MAX_TOTAL_BYTES = 18 * 1024 * 1024;
const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models";

export async function deriveQuestionsWithGemini(subject: string, assetSummary: AssetSummaryLike): Promise<{ questions: Question[]; parseSummary: ParseSummary } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const model = process.env.GEMINI_INGESTION_MODEL?.trim() || "gemini-2.5-flash";
  const prepared = await prepareAssetsForModel(subject, assetSummary);
  if (!prepared.parts.length) {
    return null;
  }

  const response = await fetch(`${GEMINI_API_ROOT}/${model}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      contents: [
        {
          parts: prepared.parts
        }
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: extractionSchema,
        temperature: 0.1
      }
    })
  });

  if (!response.ok) {
    const errorBody = await safeReadError(response);
    throw new Error(`Gemini extraction failed: ${errorBody}`);
  }

  const payload = await response.json() as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
    promptFeedback?: {
      blockReason?: string;
    };
  };

  if (payload.promptFeedback?.blockReason) {
    throw new Error(`Gemini blocked the prompt: ${payload.promptFeedback.blockReason}`);
  }

  const outputText = getOutputText(payload);
  if (!outputText) {
    throw new Error("Gemini extraction returned no structured output.");
  }

  const result = JSON.parse(outputText) as GeminiExtractionResult;
  const normalizedQuestions = result.questions
    .map((item) => toQuestion(item, subject))
    .filter((question): question is Question => Boolean(question));

  if (!normalizedQuestions.length) {
    return {
      questions: [],
      parseSummary: {
        source: "template",
        parsedQuestionCount: 0,
        answerCoverage: 0,
        warnings: [
          ...prepared.warnings,
          ...result.warnings,
          "Gemini extraction returned no valid structured questions."
        ]
      }
    };
  }

  const answerCoverage = Number((normalizedQuestions.length / Math.max(result.questions.length, normalizedQuestions.length)).toFixed(2));

  return {
    questions: normalizedQuestions,
    parseSummary: {
      source: "parsed",
      parsedQuestionCount: normalizedQuestions.length,
      answerCoverage,
      warnings: [
        `Gemini extraction used model ${model}.`,
        ...prepared.warnings,
        ...result.warnings,
        ...(result.detectedSubject && result.detectedSubject !== subject
          ? [`Model suggested subject ${result.detectedSubject}. Admin review is recommended.`]
          : []),
        ...(result.notes ? [result.notes] : [])
      ].filter(Boolean)
    }
  };
}

async function prepareAssetsForModel(subject: string, assetSummary: AssetSummaryLike) {
  const assets = [
    ...assetSummary.questionFiles.map((asset) => ({ bucket: "Question Assets", asset })),
    ...assetSummary.answerFiles.map((asset) => ({ bucket: "Answer Assets", asset })),
    ...assetSummary.folderFiles.map((asset) => ({ bucket: "Folder Assets", asset }))
  ].filter((entry) => Boolean(entry.asset.storedPath));

  const warnings: string[] = [];
  const parts: Array<Record<string, unknown>> = [
    {
      text: [
        "Extract complete GATE-style questions and answers from the uploaded documents.",
        `Preferred subject: ${subject}.`,
        "Use all files together to infer question papers, answer keys, hints, and topics.",
        "Return every recoverable question in structured JSON."
      ].join("\n")
    }
  ];

  let totalBytes = 0;
  let includedCount = 0;

  for (const entry of assets) {
    if (includedCount >= MAX_FILE_COUNT) {
      warnings.push(`Gemini extraction was limited to the first ${MAX_FILE_COUNT} stored assets.`);
      break;
    }

    const storedPath = entry.asset.storedPath;
    if (!storedPath) {
      continue;
    }

    const absolutePath = path.join(process.cwd(), storedPath);
    const extension = path.extname(entry.asset.name).toLowerCase();
    const mimeType = PDF_EXTENSIONS.get(extension) ?? IMAGE_EXTENSIONS.get(extension);

    parts.push({
      text: [
        `${entry.bucket}: ${entry.asset.name}`,
        `detected role: ${entry.asset.detectedRole}`,
        entry.asset.relativePath ? `relative path: ${entry.asset.relativePath}` : "",
        entry.asset.extractedText ? `ocr/text preview: ${truncate(entry.asset.extractedText, 2500)}` : ""
      ]
        .filter(Boolean)
        .join("\n")
    });

    if (!mimeType) {
      warnings.push(`Skipped non-PDF/image asset ${entry.asset.name} for Gemini ingestion.`);
      continue;
    }

    const buffer = await fs.readFile(absolutePath);
    if (totalBytes + buffer.byteLength > MAX_TOTAL_BYTES) {
      warnings.push("Gemini extraction skipped some files because the upload bundle was too large.");
      break;
    }

    totalBytes += buffer.byteLength;
    includedCount += 1;

    parts.push({
      inline_data: {
        mime_type: mimeType,
        data: buffer.toString("base64")
      }
    });
  }

  return { parts, warnings };
}

function toQuestion(item: GeminiExtractionResult["questions"][number], fallbackSubject: string): Question | null {
  const prompt = item.prompt.trim();
  if (!prompt) {
    return null;
  }

  const type = item.questionType;
  const options = item.options.map((option) => option.trim()).filter(Boolean);
  const answer = normalizeAnswerForType(item.answerRaw, type);
  if (!answer) {
    return null;
  }

  return {
    id: `gemini-${item.number || Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    prompt,
    topic: item.topic.trim() || fallbackSubject,
    type,
    marks: normalizeMarks(item.marks),
    negativeMarks: type === "MCQ" ? normalizeNegativeMarks(item.negativeMarks, item.marks) : 0,
    options: type === "NAT" ? undefined : options,
    answer
  };
}

function normalizeMarks(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return 2;
  }
  return Number(value);
}

function normalizeNegativeMarks(value: number, marks: number) {
  if (!Number.isFinite(value) || value < 0) {
    return normalizeMarks(marks) === 1 ? 0.33 : 0.67;
  }
  return Number(value);
}

function normalizeAnswerForType(answerRaw: string, type: QuestionType): Question["answer"] | null {
  const cleaned = String(answerRaw || "").trim();
  if (!cleaned) {
    return null;
  }

  if (type === "NAT") {
    return cleaned;
  }

  const values = cleaned.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
  if (!values.length || values.some((item) => !/^[A-H]$/.test(item))) {
    return null;
  }

  return type === "MSQ" ? values : values[0];
}

function getOutputText(payload: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }) {
  const texts: string[] = [];
  for (const candidate of payload.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (part.text?.trim()) {
        texts.push(part.text);
      }
    }
  }
  return texts.join("").trim();
}

async function safeReadError(response: Response) {
  try {
    const payload = await response.json() as { error?: { message?: string } };
    return payload.error?.message ?? `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

function truncate(value: string, limit: number) {
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > limit ? `${cleaned.slice(0, limit - 3)}...` : cleaned;
}

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["detectedSubject", "notes", "warnings", "questions"],
  properties: {
    detectedSubject: { type: "string" },
    notes: { type: "string" },
    warnings: {
      type: "array",
      items: { type: "string" }
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["number", "prompt", "topic", "questionType", "marks", "negativeMarks", "options", "answerRaw"],
        properties: {
          number: { type: "integer" },
          prompt: { type: "string" },
          topic: { type: "string" },
          questionType: {
            type: "string",
            enum: ["MCQ", "MSQ", "NAT"]
          },
          marks: { type: "number" },
          negativeMarks: { type: "number" },
          options: {
            type: "array",
            items: { type: "string" }
          },
          answerRaw: { type: "string" }
        }
      }
    }
  }
};