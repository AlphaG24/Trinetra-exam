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

type OpenAIExtractionResult = {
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
const OPENAI_API_URL = "https://api.openai.com/v1/responses";

export async function deriveQuestionsWithOpenAI(subject: string, assetSummary: AssetSummaryLike): Promise<{ questions: Question[]; parseSummary: ParseSummary } | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const model = process.env.OPENAI_INGESTION_MODEL?.trim() || "gpt-4.1";
  const prepared = await prepareAssetsForModel(assetSummary);
  if (!prepared.contentItems.length) {
    return null;
  }

  const response = await fetch(OPENAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text: buildSystemPrompt(subject)
            }
          ]
        },
        {
          role: "user",
          content: prepared.contentItems
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "trinetra_exam_extraction",
          strict: true,
          schema: extractionSchema
        }
      }
    })
  });

  if (!response.ok) {
    const errorBody = await safeReadError(response);
    throw new Error(`OpenAI extraction failed: ${errorBody}`);
  }

  const payload = await response.json() as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> };
  const outputText = getOutputText(payload);
  if (!outputText) {
    throw new Error("OpenAI extraction returned no structured output.");
  }

  const result = JSON.parse(outputText) as OpenAIExtractionResult;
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
          "OpenAI extraction returned no valid structured questions."
        ]
      }
    };
  }

  const answerCoverage = Number(
    (
      normalizedQuestions.length /
      Math.max(result.questions.length, normalizedQuestions.length)
    ).toFixed(2)
  );

  return {
    questions: normalizedQuestions,
    parseSummary: {
      source: "parsed",
      parsedQuestionCount: normalizedQuestions.length,
      answerCoverage,
      warnings: [
        `OpenAI extraction used model ${model}.`,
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

async function prepareAssetsForModel(assetSummary: AssetSummaryLike) {
  const assets = [
    ...assetSummary.questionFiles.map((asset) => ({ bucket: "Question Assets", asset })),
    ...assetSummary.answerFiles.map((asset) => ({ bucket: "Answer Assets", asset })),
    ...assetSummary.folderFiles.map((asset) => ({ bucket: "Folder Assets", asset }))
  ].filter((entry) => Boolean(entry.asset.storedPath));

  const warnings: string[] = [];
  const contentItems: Array<Record<string, string>> = [
    {
      type: "input_text",
      text: "The following uploaded files may include question papers, answer keys, and hints. Extract complete GATE-style questions and answers into structured JSON."
    }
  ];

  let totalBytes = 0;
  let includedCount = 0;

  for (const entry of assets) {
    if (includedCount >= MAX_FILE_COUNT) {
      warnings.push(`OpenAI extraction was limited to the first ${MAX_FILE_COUNT} stored assets.`);
      break;
    }

    const storedPath = entry.asset.storedPath;
    if (!storedPath) {
      continue;
    }

    const absolutePath = path.join(process.cwd(), storedPath);
    const extension = path.extname(entry.asset.name).toLowerCase();
    const mimeType = PDF_EXTENSIONS.get(extension) ?? IMAGE_EXTENSIONS.get(extension);
    const summaryLine = [
      `${entry.bucket}: ${entry.asset.name}`,
      `detected role: ${entry.asset.detectedRole}`,
      entry.asset.relativePath ? `relative path: ${entry.asset.relativePath}` : "",
      entry.asset.extractedText ? `ocr/text preview: ${truncate(entry.asset.extractedText, 2500)}` : ""
    ]
      .filter(Boolean)
      .join("\n");

    contentItems.push({ type: "input_text", text: summaryLine });

    if (!mimeType) {
      warnings.push(`Skipped non-PDF/image asset ${entry.asset.name} for direct model ingestion.`);
      continue;
    }

    const buffer = await fs.readFile(absolutePath);
    if (totalBytes + buffer.byteLength > MAX_TOTAL_BYTES) {
      warnings.push("OpenAI extraction skipped some files because the upload bundle was too large.");
      break;
    }

    totalBytes += buffer.byteLength;
    includedCount += 1;
    const base64 = buffer.toString("base64");

    if (PDF_EXTENSIONS.has(extension)) {
      contentItems.push({
        type: "input_file",
        filename: entry.asset.name,
        file_data: `data:${mimeType};base64,${base64}`
      });
    } else {
      contentItems.push({
        type: "input_image",
        image_url: `data:${mimeType};base64,${base64}`
      });
    }
  }

  return { contentItems, warnings };
}

function buildSystemPrompt(subject: string) {
  return [
    "You are extracting exam questions for the Trinetra exam platform.",
    `Preferred subject: ${subject}.`,
    "Read all provided PDFs/images and any text hints.",
    "Identify question papers, answer keys, and hints automatically.",
    "Return every recoverable question, not just a sample.",
    "For MCQ/MSQ return options in order. For NAT leave options empty.",
    "Use answerRaw as a single uppercase letter for MCQ, comma-separated letters for MSQ, and the numeric/string answer for NAT.",
    "Use marks and negativeMarks according to the document if present; otherwise default to typical GATE values.",
    "If the exact topic is unclear, use the subject name as the topic.",
    "Return only structured JSON matching the schema."
  ].join("\n");
}

function toQuestion(item: OpenAIExtractionResult["questions"][number], fallbackSubject: string): Question | null {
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
    id: `llm-${item.number || Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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

  const values = cleaned
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);

  if (!values.length || values.some((item) => !/^[A-H]$/.test(item))) {
    return null;
  }

  return type === "MSQ" ? values : values[0];
}

function getOutputText(payload: { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> }) {
  if (payload.output_text?.trim()) {
    return payload.output_text;
  }

  for (const item of payload.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.text?.trim()) {
        return content.text;
      }
    }
  }

  return "";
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