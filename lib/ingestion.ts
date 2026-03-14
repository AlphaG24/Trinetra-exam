import { promises as fs } from "node:fs";
import path from "node:path";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import Tesseract from "tesseract.js";
import { deriveQuestionsWithGemini } from "@/lib/gemini-ingestion";
import { deriveQuestionsWithOpenAI } from "@/lib/openai-ingestion";
import type { AssetRole, DetectionMethod, ParseSummary, Question, QuestionType, Test, UploadedAsset } from "@/lib/types";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp"]);
const PDF_EXTENSIONS = new Set([".pdf"]);
const QUESTION_NUMBER_PATTERN = /(?:^|\n)\s*(?:q(?:uestion)?\s*)?(\d{1,3})\s*[).:-]\s+/gim;
const OPTION_PATTERN = /^\s*[([{]?([A-H])[\])}]?\s*[.:-]\s*(.+)$/i;
const ANSWER_LINE_PATTERN = /^\s*(?:q(?:uestion)?\s*)?(\d{1,3})\s*[).:-]?\s*(?:ans(?:wer)?\s*[:=-]\s*)?([A-H](?:\s*,\s*[A-H])+|[A-H]|-?\d+(?:\.\d+)?)\s*$/i;

type ExtractedAsset = UploadedAsset & {
  extractedText?: string;
};

type ExtractedAssetSummary = {
  questionFiles: ExtractedAsset[];
  answerFiles: ExtractedAsset[];
  folderFiles: ExtractedAsset[];
};

export async function extractAssetSummary(assetSummary: Test["assetSummary"]): Promise<ExtractedAssetSummary> {
  return {
    questionFiles: await Promise.all(assetSummary.questionFiles.map(extractAsset)),
    answerFiles: await Promise.all(assetSummary.answerFiles.map(extractAsset)),
    folderFiles: await Promise.all(assetSummary.folderFiles.map(extractAsset))
  };
}

export function toStoredAssetSummary(assetSummary: ExtractedAssetSummary): Test["assetSummary"] {
  return {
    questionFiles: assetSummary.questionFiles.map(stripExtractedText),
    answerFiles: assetSummary.answerFiles.map(stripExtractedText),
    folderFiles: assetSummary.folderFiles.map(stripExtractedText)
  };
}

export async function deriveQuestionsFromAssets(subject: string, assetSummary: ExtractedAssetSummary): Promise<{ questions: Question[]; parseSummary: ParseSummary }> {
  const modelExtractors = [
    {
      label: "Gemini",
      run: () => deriveQuestionsWithGemini(subject, assetSummary)
    },
    {
      label: "OpenAI",
      run: () => deriveQuestionsWithOpenAI(subject, assetSummary)
    }
  ];

  for (const extractor of modelExtractors) {
    try {
      const result = await extractor.run();
      if (result?.questions.length) {
        return result;
      }
      if (result && result.parseSummary.warnings.length) {
        const fallback = deriveQuestionsFromExtractedText(subject, assetSummary);
        return {
          ...fallback,
          parseSummary: {
            ...fallback.parseSummary,
            warnings: [...result.parseSummary.warnings, ...fallback.parseSummary.warnings]
          }
        };
      }
    } catch (error) {
      const fallback = deriveQuestionsFromExtractedText(subject, assetSummary);
      return {
        ...fallback,
        parseSummary: {
          ...fallback.parseSummary,
          warnings: [
            `${extractor.label} extraction failed and the local parser was used instead: ${error instanceof Error ? error.message : "Unknown error"}`,
            ...fallback.parseSummary.warnings
          ]
        }
      };
    }
  }

  return deriveQuestionsFromExtractedText(subject, assetSummary);
}

function deriveQuestionsFromExtractedText(subject: string, assetSummary: ExtractedAssetSummary): { questions: Question[]; parseSummary: ParseSummary } {
  const questionAssets = [...assetSummary.questionFiles, ...assetSummary.folderFiles].filter((asset) => asset.detectedRole === "question-paper" || asset.detectedRole === "question-folder");
  const answerAssets = [...assetSummary.answerFiles, ...assetSummary.folderFiles, ...assetSummary.questionFiles].filter((asset) => asset.detectedRole === "answer-key" || asset.detectedRole === "hint-solution");

  const questionBlocks = questionAssets.flatMap((asset) => parseQuestionBlocks(asset.extractedText || ""));
  const answerMap = buildAnswerMap(answerAssets.map((asset) => asset.extractedText || ""));

  const parsedQuestions: Question[] = [];
  let matchedAnswers = 0;

  for (const block of questionBlocks) {
    const parsed = convertBlockToQuestion(block, subject, answerMap.get(block.number));
    if (!parsed) {
      continue;
    }
    if (answerMap.has(block.number)) {
      matchedAnswers += 1;
    }
    parsedQuestions.push(parsed);
  }

  const answerCoverage = questionBlocks.length ? Number((matchedAnswers / questionBlocks.length).toFixed(2)) : 0;
  const warnings: string[] = [];

  if (!questionBlocks.length) {
    warnings.push("No numbered questions could be parsed from uploaded question assets.");
  }
  if (!answerMap.size) {
    warnings.push("No structured answer key entries were extracted from uploaded assets.");
  }
  if (questionBlocks.length && answerCoverage < 0.6) {
    warnings.push("Answer coverage is below 60%, so the parser may be incomplete.");
  }
  const skippedBlocks = questionBlocks.length - parsedQuestions.length;
  if (skippedBlocks > 0) {
    warnings.push(`${skippedBlocks} parsed question block(s) were skipped because no usable answer could be resolved.`);
  }

  const shouldUseParsed = parsedQuestions.length > 0;
  return {
    questions: shouldUseParsed ? parsedQuestions : [],
    parseSummary: {
      source: shouldUseParsed ? "parsed" : "template",
      parsedQuestionCount: parsedQuestions.length,
      answerCoverage,
      warnings
    }
  };
}

function stripExtractedText(asset: ExtractedAsset): UploadedAsset {
  return {
    name: asset.name,
    detectedRole: asset.detectedRole,
    relativePath: asset.relativePath,
    storedPath: asset.storedPath,
    extractedTextPreview: asset.extractedTextPreview,
    confidence: asset.confidence,
    detectionMethod: asset.detectionMethod,
    extractionStatus: asset.extractionStatus,
    extractionError: asset.extractionError
  };
}

async function extractAsset(asset: UploadedAsset): Promise<ExtractedAsset> {
  if (!asset.storedPath) {
    return {
      ...asset,
      extractionStatus: "skipped",
      detectionMethod: asset.detectionMethod ?? "filename",
      confidence: asset.confidence ?? 0.35,
      extractedText: ""
    };
  }

  const absolutePath = path.join(process.cwd(), asset.storedPath);
  const extension = path.extname(asset.name).toLowerCase();

  try {
    let extractedText = "";
    let detectionMethod: DetectionMethod = "filename";

    if (PDF_EXTENSIONS.has(extension)) {
      const buffer = await fs.readFile(absolutePath);
      const parsed = await pdfParse(buffer);
      extractedText = parsed.text || "";
      detectionMethod = extractedText.trim() ? "content+filename" : "filename";
    } else if (IMAGE_EXTENSIONS.has(extension)) {
      const result = await Tesseract.recognize(absolutePath, "eng");
      extractedText = result.data.text || "";
      detectionMethod = extractedText.trim() ? "ocr" : "filename";
    }

    const classified = classifyAsset(asset.name, extractedText, asset.detectedRole, detectionMethod);
    return {
      ...asset,
      ...classified,
      extractionStatus: extractedText.trim() ? "extracted" : "skipped",
      extractedText
    };
  } catch (error) {
    return {
      ...asset,
      extractionStatus: "failed",
      extractionError: error instanceof Error ? error.message : "Extraction failed",
      detectionMethod: asset.detectionMethod ?? "filename",
      confidence: asset.confidence ?? 0.35,
      extractedText: ""
    };
  }
}

function classifyAsset(
  fileName: string,
  extractedText: string,
  fallbackRole: AssetRole,
  detectionMethod: DetectionMethod
): Pick<UploadedAsset, "detectedRole" | "confidence" | "detectionMethod" | "extractedTextPreview"> {
  const normalized = extractedText.toLowerCase().replace(/\s+/g, " ");
  const fileHint = fileName.toLowerCase();
  let answerScore = 0;
  let hintScore = 0;
  let questionScore = 0;

  if (/(answer key|final answer|correct answer|official key|responses?\s*:)/.test(normalized)) {
    answerScore += 4;
  }
  if (/\b(solution|explanation|hint|detailed solution|approach)\b/.test(normalized)) {
    hintScore += 4;
  }
  if (/\b(question|choose the correct answer|mcq|msq|nat|marks|section)\b/.test(normalized)) {
    questionScore += 3;
  }
  if (/\b\d+\s*[-.):]\s*[abcd]\b/.test(normalized)) {
    answerScore += 3;
  }
  if (/\b(option|answer)\s*[abcd]\b/.test(normalized)) {
    answerScore += 2;
  }
  if (/\b(lexical analysis|compiler design|operating systems|algorithms|computer networks|dbms)\b/.test(normalized)) {
    questionScore += 1;
  }

  if (fileHint.includes("answer") || fileHint.includes("key")) {
    answerScore += 2;
  }
  if (fileHint.includes("hint") || fileHint.includes("solution") || fileHint.includes("explanation")) {
    hintScore += 2;
  }
  if (fileHint.includes("question") || fileHint.includes("paper") || fileHint.includes("test") || fileHint.includes("mock")) {
    questionScore += 2;
  }

  const ranked = [
    { role: "answer-key" as const, score: answerScore },
    { role: "hint-solution" as const, score: hintScore },
    { role: "question-paper" as const, score: questionScore }
  ].sort((left, right) => right.score - left.score);

  const winner = ranked[0];
  const detectedRole = winner.score > 0 ? winner.role : fallbackRole;
  const confidence = Math.min(0.98, Math.max(0.35, 0.35 + winner.score * 0.1));

  return {
    detectedRole,
    confidence: Number(confidence.toFixed(2)),
    detectionMethod,
    extractedTextPreview: compactPreview(extractedText)
  };
}

function parseQuestionBlocks(text: string): Array<{ number: number; body: string }> {
  const normalized = normalizeText(text);
  const matches = [...normalized.matchAll(QUESTION_NUMBER_PATTERN)];
  if (!matches.length) {
    return [];
  }

  const blocks: Array<{ number: number; body: string }> = [];
  for (let index = 0; index < matches.length; index += 1) {
    const current = matches[index];
    const next = matches[index + 1];
    const start = current.index ?? 0;
    const end = next?.index ?? normalized.length;
    const chunk = normalized.slice(start, end).trim();
    const number = Number(current[1]);
    if (chunk && number) {
      blocks.push({ number, body: chunk });
    }
  }
  return blocks;
}

function convertBlockToQuestion(block: { number: number; body: string }, subject: string, resolvedAnswer?: string): Question | null {
  const lines = block.body.split("\n").map((line) => line.trim()).filter(Boolean);
  const promptLines: string[] = [];
  const options: string[] = [];
  let currentOptionIndex = -1;

  for (const line of lines) {
    const optionMatch = line.match(OPTION_PATTERN);
    if (optionMatch) {
      currentOptionIndex += 1;
      options[currentOptionIndex] = optionMatch[2].trim();
      continue;
    }

    if (currentOptionIndex >= 0) {
      options[currentOptionIndex] = `${options[currentOptionIndex]} ${line}`.trim();
    } else {
      promptLines.push(line.replace(/^\s*(?:q(?:uestion)?\s*)?\d{1,3}\s*[).:-]\s*/i, ""));
    }
  }

  const prompt = promptLines.join(" ").replace(/\s+/g, " ").trim();
  if (!prompt) {
    return null;
  }

  const inferredType = inferQuestionType(prompt, options, resolvedAnswer);
  if (!resolvedAnswer) {
    return null;
  }

  const marks = inferMarks(prompt);
  const answer = normalizeAnswerForType(resolvedAnswer, inferredType);
  if (!answer) {
    return null;
  }

  return {
    id: `parsed-${block.number}-${Math.random().toString(36).slice(2, 7)}`,
    prompt,
    topic: inferTopic(subject, prompt),
    type: inferredType,
    marks,
    negativeMarks: inferredType === "MCQ" ? (marks === 1 ? 0.33 : 0.67) : 0,
    options: inferredType === "NAT" ? undefined : options.slice(0, 8),
    answer
  };
}

function buildAnswerMap(texts: string[]): Map<number, string> {
  const map = new Map<number, string>();
  for (const text of texts) {
    const lines = normalizeText(text).split("\n");
    for (const line of lines) {
      const match = line.match(ANSWER_LINE_PATTERN);
      if (!match) {
        continue;
      }
      map.set(Number(match[1]), match[2].replace(/\s+/g, "").toUpperCase());
    }
  }
  return map;
}

function inferQuestionType(prompt: string, options: string[], answer?: string): QuestionType {
  const normalizedPrompt = prompt.toLowerCase();
  if (!options.length) {
    return "NAT";
  }
  if ((answer && answer.includes(",")) || /select all|one or more|choose all/.test(normalizedPrompt)) {
    return "MSQ";
  }
  return "MCQ";
}

function normalizeAnswerForType(answer: string, type: QuestionType): Question["answer"] | null {
  if (type === "NAT") {
    return /^-?\d+(?:\.\d+)?$/.test(answer) ? answer : null;
  }
  const values = answer.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
  if (!values.length || values.some((item) => !/^[A-H]$/.test(item))) {
    return null;
  }
  return type === "MSQ" ? values : values[0];
}

function inferMarks(prompt: string): number {
  const match = prompt.match(/\b([12])\s*marks?\b/i) || prompt.match(/\[\s*([12])\s*\]/);
  return match ? Number(match[1]) : 2;
}

function inferTopic(subject: string, prompt: string): string {
  const normalized = prompt.toLowerCase();
  const topicRules: Record<string, Array<{ topic: string; pattern: RegExp }>> = {
    "Compiler Design": [
      { topic: "Lexical Analysis", pattern: /lexical|token|dfa|nfa|regular expression/ },
      { topic: "Parsing", pattern: /parser|parse|grammar|ll\(|lr\(|shift-reduce/ },
      { topic: "Code Generation", pattern: /code generation|register|optimization|intermediate code/ }
    ],
    Algorithms: [
      { topic: "Sorting", pattern: /sort|merge|quick|heap/ },
      { topic: "Graphs", pattern: /graph|dijkstra|mst|kruskal|prim|shortest path/ },
      { topic: "Dynamic Programming", pattern: /dynamic programming|dp|optimal substructure/ }
    ],
    "Computer Networks": [
      { topic: "Transport Layer", pattern: /tcp|udp|transport/ },
      { topic: "Routing", pattern: /routing|ospf|lsa|bellman-ford|dijkstra/ },
      { topic: "Subnetting", pattern: /subnet|mask|cidr|address/ }
    ]
  };

  for (const rule of topicRules[subject] ?? []) {
    if (rule.pattern.test(normalized)) {
      return rule.topic;
    }
  }
  return subject;
}

function normalizeText(text: string): string {
  return text.replace(/\r/g, "").replace(/\t/g, " ").replace(/\u0000/g, "");
}

function compactPreview(text: string): string | undefined {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 280 ? `${cleaned.slice(0, 277)}...` : cleaned;
}