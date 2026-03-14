import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { createManyTests, createTest, deleteTest, getSessionUser, getTests, updateTest } from "@/lib/db";
import { deriveQuestionsFromAssets, extractAssetSummary, toStoredAssetSummary } from "@/lib/ingestion";
import { SUBJECT_LIBRARY } from "@/lib/seed";
import type { AdminTestPayload, AdminTestUpdatePayload, UploadedAsset } from "@/lib/types";

const SUBJECT_ALIASES: Record<string, string[]> = {
  "Full Syllabus GATE Mock Test": ["full syllabus gate mock test", "full syllabus gate", "gate mock", "full gate mock", "gate full syllabus"],
  "Compiler Design": ["compiler design", "compiler", "lexical analysis", "parsing", "cd"],
  Algorithms: ["algorithms", "algorithm", "algo"],
  "Data Structures": ["data structures", "data structure", "ds"],
  "Operating Systems": ["operating systems", "operating system", "os"],
  "Computer Networks": ["computer networks", "computer network", "networks", "network", "cn"],
  DBMS: ["dbms", "database", "databases"],
  "Theory of Computation": ["theory of computation", "toc", "automata"],
  "Computer Organization": ["computer organization", "computer organisation", "coa", "architecture"],
  "Discrete Mathematics": ["discrete mathematics", "discrete maths", "dm", "discrete"],
  "General Aptitude": ["general aptitude", "aptitude", "ga"]
};

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tests = await getTests();
  return NextResponse.json({ tests });
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as AdminTestPayload;
  if (!payload.title || !payload.subject || !payload.durationMinutes) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }
  if (!payload.submissionPolicy) {
    return NextResponse.json({ error: "Submission mode is required." }, { status: 400 });
  }

  const payloads = splitBulkPayload(payload);
  const enrichedPayloads: AdminTestPayload[] = [];
  for (const candidate of payloads) {
    enrichedPayloads.push(await buildTestPayload(candidate));
  }

  const createdTests = enrichedPayloads.length === 1
    ? [await createTest(enrichedPayloads[0])]
    : await createManyTests(enrichedPayloads);

  const tests = await getTests();
  return NextResponse.json({ test: createdTests[0], createdTests, tests }, { status: 201 });
}

export async function PUT(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as AdminTestUpdatePayload;
  if (!payload.testId || !payload.questions?.length) {
    return NextResponse.json({ error: "Missing required review fields" }, { status: 400 });
  }

  try {
    const test = await updateTest(payload);
    const tests = await getTests();
    return NextResponse.json({ test, tests });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update test";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const testId = request.nextUrl.searchParams.get("testId");
  if (!testId) {
    return NextResponse.json({ error: "Missing testId" }, { status: 400 });
  }

  try {
    await deleteTest(testId);
    const tests = await getTests();
    return NextResponse.json({ tests });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete test";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

async function buildTestPayload(payload: AdminTestPayload): Promise<AdminTestPayload> {
  const extractedAssetSummary = await extractAssetSummary(payload.assetSummary);
  const autoParsed = payload.questions.length
    ? {
        questions: payload.questions,
        parseSummary: {
          source: "manual" as const,
          parsedQuestionCount: payload.questions.length,
          answerCoverage: 1,
          warnings: []
        }
      }
    : await deriveQuestionsFromAssets(payload.subject, extractedAssetSummary);

  return {
    ...payload,
    assetSummary: toStoredAssetSummary(extractedAssetSummary),
    questions: autoParsed.questions,
    parseSummary: autoParsed.parseSummary
  };
}

function splitBulkPayload(payload: AdminTestPayload): AdminTestPayload[] {
  if (payload.questions.length > 0) {
    return [applyBundleInference(payload, "", 0)];
  }

  const grouped = groupAssetSummaryByBundle(payload.assetSummary);
  if (!grouped.length) {
    return [applyBundleInference(payload, "", 0)];
  }

  return grouped.map((group, index) =>
    applyBundleInference(
      {
        ...payload,
        assetSummary: group.assetSummary,
        questionSourceType: group.assetSummary.folderFiles.length ? "folder" : payload.questionSourceType,
        answerSourceType: inferAnswerSourceType(payload.answerSourceType, group.assetSummary)
      },
      group.bundleName,
      index
    )
  );
}

type BundleGroup = {
  bundleName: string;
  assetSummary: AdminTestPayload["assetSummary"];
};

function groupAssetSummaryByBundle(assetSummary: AdminTestPayload["assetSummary"]): BundleGroup[] {
  const allAssets = [...assetSummary.questionFiles, ...assetSummary.answerFiles, ...assetSummary.folderFiles];
  const assetsWithPaths = allAssets.filter((asset) => asset.relativePath);
  if (!assetsWithPaths.length) {
    return [];
  }

  const bundleDepth = findBundleDepth(assetsWithPaths);
  if (bundleDepth === null) {
    return [];
  }

  const sharedAssets = {
    questionFiles: assetSummary.questionFiles.filter((asset) => !asset.relativePath),
    answerFiles: assetSummary.answerFiles.filter((asset) => !asset.relativePath),
    folderFiles: assetSummary.folderFiles.filter((asset) => !asset.relativePath)
  };

  const groups = new Map<string, AdminTestPayload["assetSummary"]>();

  for (const [bucketName, bucketAssets] of Object.entries(assetSummary) as Array<[keyof AdminTestPayload["assetSummary"], UploadedAsset[]]>) {
    for (const asset of bucketAssets) {
      if (!asset.relativePath) {
        continue;
      }
      const bundleName = getBundleName(asset.relativePath, bundleDepth);
      if (!bundleName) {
        continue;
      }
      const current = groups.get(bundleName) ?? {
        questionFiles: [...sharedAssets.questionFiles],
        answerFiles: [...sharedAssets.answerFiles],
        folderFiles: [...sharedAssets.folderFiles]
      };
      current[bucketName].push(asset);
      groups.set(bundleName, current);
    }
  }

  return Array.from(groups.entries())
    .map(([bundleName, groupedAssets]) => ({ bundleName, assetSummary: groupedAssets }))
    .filter((group) => group.assetSummary.questionFiles.length + group.assetSummary.answerFiles.length + group.assetSummary.folderFiles.length > 0);
}

function findBundleDepth(assets: UploadedAsset[]) {
  const pathSegments = assets.map((asset) => splitPath(asset.relativePath ?? "")).filter((segments) => segments.length > 1);
  if (!pathSegments.length) {
    return null;
  }

  const sharedPrefixLength = getSharedPrefixLength(pathSegments);
  const longestPath = Math.max(...pathSegments.map((segments) => segments.length));
  for (let depth = sharedPrefixLength; depth < longestPath - 1; depth += 1) {
    const bucketNames = new Set(pathSegments.map((segments) => segments[depth]).filter(Boolean));
    if (bucketNames.size > 1) {
      return depth;
    }
  }

  return null;
}

function getBundleName(relativePath: string, depth: number) {
  const segments = splitPath(relativePath);
  return segments[depth] ?? null;
}

function getSharedPrefixLength(segmentsList: string[][]) {
  if (!segmentsList.length) {
    return 0;
  }

  let prefixLength = 0;
  while (true) {
    const reference = segmentsList[0][prefixLength];
    if (!reference) {
      return prefixLength;
    }
    const allMatch = segmentsList.every((segments) => segments[prefixLength] === reference);
    if (!allMatch) {
      return prefixLength;
    }
    prefixLength += 1;
  }
}

function splitPath(value: string) {
  return value.split(/[\\/]+/).filter(Boolean);
}

function applyBundleInference(payload: AdminTestPayload, bundleName: string, index: number): AdminTestPayload {
  const assets = [...payload.assetSummary.questionFiles, ...payload.assetSummary.answerFiles, ...payload.assetSummary.folderFiles];
  const subject = inferSubject(payload.subject, bundleName, assets);
  const title = inferTitle(payload.title, subject, bundleName, assets, index);
  const noteLines = [payload.notes.trim()].filter(Boolean);

  if (bundleName) {
    noteLines.push(`Bulk import bundle: ${toTitleCase(cleanBundleLabel(bundleName))}`);
  }
  if (subject !== payload.subject) {
    noteLines.push(`Auto-detected subject: ${subject}`);
  }

  return { ...payload, title, subject, notes: noteLines.join("\n\n") };
}

function inferSubject(fallbackSubject: string, bundleName: string, assets: UploadedAsset[]) {
  const haystack = [bundleName, ...assets.map((asset) => asset.name), ...assets.map((asset) => asset.relativePath ?? "")].join(" ").toLowerCase();
  for (const subject of SUBJECT_LIBRARY) {
    const aliases = SUBJECT_ALIASES[subject] ?? [subject.toLowerCase()];
    if (aliases.some((alias) => matchesAlias(haystack, alias))) {
      return subject;
    }
  }
  return fallbackSubject;
}

function matchesAlias(haystack: string, alias: string) {
  if (alias.length <= 3) {
    const pattern = new RegExp(`(^|[^a-z])${escapeRegExp(alias)}([^a-z]|$)`, "i");
    return pattern.test(haystack);
  }
  return haystack.includes(alias.toLowerCase());
}

function inferTitle(baseTitle: string, subject: string, bundleName: string, assets: UploadedAsset[], index: number) {
  const cleanedBundle = cleanBundleLabel(bundleName);
  const detectedDescriptor = cleanedBundle || extractDescriptorFromAssets(assets) || `${index + 1}`;
  const normalizedBase = baseTitle.trim();
  if (!normalizedBase) {
    return `${subject} Test ${detectedDescriptor}`.trim();
  }
  if (!bundleName) {
    return normalizedBase;
  }
  const genericBase = normalizedBase.toLowerCase() === subject.toLowerCase() || normalizedBase.toLowerCase().startsWith("bulk ");
  return genericBase ? `${subject} - ${toTitleCase(detectedDescriptor)}` : `${normalizedBase} - ${toTitleCase(detectedDescriptor)}`;
}

function extractDescriptorFromAssets(assets: UploadedAsset[]) {
  for (const asset of assets) {
    const cleaned = cleanBundleLabel(asset.name.replace(/\.[^.]+$/, ""));
    if (cleaned) {
      return cleaned;
    }
  }
  return "";
}

function inferAnswerSourceType(fallback: AdminTestPayload["answerSourceType"], assetSummary: AdminTestPayload["assetSummary"]) {
  const explicitAnswerFiles = assetSummary.answerFiles.length > 0;
  const folderAnswerFiles = assetSummary.folderFiles.some((asset) => asset.detectedRole === "answer-key" || asset.detectedRole === "hint-solution");
  const folderQuestionFiles = assetSummary.folderFiles.some((asset) => asset.detectedRole === "question-paper" || asset.detectedRole === "question-folder");
  if (explicitAnswerFiles) {
    return "separate" as const;
  }
  if (folderAnswerFiles && folderQuestionFiles) {
    return "other_bundle" as const;
  }
  return fallback;
}

function cleanBundleLabel(value: string) {
  return value
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b(question|questions|paper|papers|answer|answers|answerkey|key|keys|hint|hints|solution|solutions|bundle|folder|upload|test series)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toTitleCase(value: string) {
  return value.split(" ").filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
