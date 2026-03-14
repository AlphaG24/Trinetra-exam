const STORAGE_KEY = "trinetra-exam-platform-v1";
const DEFAULT_ADMIN_PIN = "TRI123";

const SUBJECT_LIBRARY = [
  "Compiler Design",
  "Algorithms",
  "Data Structures",
  "Operating Systems",
  "Computer Networks",
  "DBMS",
  "Theory of Computation",
  "Computer Organization",
  "Discrete Mathematics",
  "General Aptitude"
];

const SUBJECT_TEMPLATES = {
  "Compiler Design": [
    {
      id: "cd-q1",
      type: "MCQ",
      prompt: "Which phase of the compiler groups characters into lexemes and tokens?",
      options: ["Syntax analysis", "Lexical analysis", "Code optimization", "Register allocation"],
      answer: "B",
      marks: 2,
      negativeMarks: 0.67,
      topic: "Lexical Analysis"
    },
    {
      id: "cd-q2",
      type: "MSQ",
      prompt: "Which of the following are valid tasks of the parser?",
      options: ["Checking grammar derivation", "Building parse trees", "Generating target code directly", "Detecting syntax errors"],
      answer: ["A", "B", "D"],
      marks: 2,
      negativeMarks: 0,
      topic: "Parsing"
    },
    {
      id: "cd-q3",
      type: "NAT",
      prompt: "If a DFA has 8 states, how many bits are required to encode a state identifier in binary?",
      answer: "3",
      marks: 1,
      negativeMarks: 0,
      topic: "Finite Automata"
    }
  ],
  "Algorithms": [
    {
      id: "algo-q1",
      type: "MCQ",
      prompt: "What is the worst-case time complexity of merge sort?",
      options: ["O(n)", "O(n log n)", "O(log n)", "O(n^2)"],
      answer: "B",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Sorting"
    },
    {
      id: "algo-q2",
      type: "MSQ",
      prompt: "Which algorithms use greedy choice at each step?",
      options: ["Dijkstra's algorithm", "Kruskal's algorithm", "Floyd-Warshall", "Prim's algorithm"],
      answer: ["A", "B", "D"],
      marks: 2,
      negativeMarks: 0,
      topic: "Greedy Algorithms"
    },
    {
      id: "algo-q3",
      type: "NAT",
      prompt: "For a complete binary tree with 31 nodes, what is the height if the root is at level 0?",
      answer: "4",
      marks: 2,
      negativeMarks: 0,
      topic: "Trees"
    }
  ],
  "Computer Networks": [
    {
      id: "cn-q1",
      type: "MCQ",
      prompt: "Which protocol is connection-oriented at the transport layer?",
      options: ["UDP", "IP", "TCP", "ARP"],
      answer: "C",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Transport Layer"
    },
    {
      id: "cn-q2",
      type: "MSQ",
      prompt: "Which of the following are link-state routing protocols or concepts?",
      options: ["OSPF", "Bellman-Ford", "LSA flooding", "Dijkstra's shortest path"],
      answer: ["A", "C", "D"],
      marks: 2,
      negativeMarks: 0,
      topic: "Routing"
    },
    {
      id: "cn-q3",
      type: "NAT",
      prompt: "A subnet mask /27 gives how many usable host addresses in one subnet?",
      answer: "30",
      marks: 2,
      negativeMarks: 0,
      topic: "Subnetting"
    }
  ]
};

const SAMPLE_TESTS = [
  {
    id: "test-cd-01",
    title: "Compiler Design Mock 01",
    subject: "Compiler Design",
    durationMinutes: 60,
    questionSourceType: "pdf_png",
    answerSourceType: "separate",
    notes: "Seeded demo paper for lexical analysis and parser topics.",
    createdAt: "2026-03-06T10:00:00.000Z",
    assetSummary: {
      questionFiles: [{ name: "compiler_design_mock_01_questions.pdf", detectedRole: "question-paper" }],
      answerFiles: [{ name: "compiler_design_mock_01_answer_key.pdf", detectedRole: "answer-key" }],
      folderFiles: []
    },
    questions: cloneTemplateQuestions("Compiler Design")
  },
  {
    id: "test-algo-01",
    title: "Algorithms Mock 01",
    subject: "Algorithms",
    durationMinutes: 45,
    questionSourceType: "manual",
    answerSourceType: "embedded",
    notes: "Seeded demo paper for algorithmic thinking practice.",
    createdAt: "2026-03-06T10:15:00.000Z",
    assetSummary: {
      questionFiles: [{ name: "manual-entry", detectedRole: "manual-entry" }],
      answerFiles: [{ name: "embedded-answer-set", detectedRole: "embedded-answer" }],
      folderFiles: []
    },
    questions: cloneTemplateQuestions("Algorithms")
  },
  {
    id: "test-cn-01",
    title: "Computer Networks Mock 01",
    subject: "Computer Networks",
    durationMinutes: 40,
    questionSourceType: "folder",
    answerSourceType: "other_bundle",
    notes: "Seeded demo paper with routing, subnetting, and transport layer questions.",
    createdAt: "2026-03-06T10:30:00.000Z",
    assetSummary: {
      questionFiles: [{ name: "cn_full_folder", detectedRole: "question-folder" }],
      answerFiles: [{ name: "cn_solutions_bundle.png", detectedRole: "hint-solution" }],
      folderFiles: [{ name: "cn_question_folder", detectedRole: "question-paper" }]
    },
    questions: cloneTemplateQuestions("Computer Networks")
  }
];

let db = loadDatabase();
let uiState = {
  currentView: "landing",
  studentProfile: null,
  adminAuthenticated: false,
  activeAttempt: null,
  lastResult: null,
  adminDraftQuestions: [],
  pendingAssets: {
    questionFiles: [],
    answerFiles: [],
    folderFiles: []
  }
};
let timerHandle = null;

document.addEventListener("DOMContentLoaded", () => {
  bindStaticEvents();
  renderAll();
});

function cloneTemplateQuestions(subject) {
  return deepClone(SUBJECT_TEMPLATES[subject] || SUBJECT_TEMPLATES["Compiler Design"]).map((question, index) => ({
    ...question,
    id: `${subject.toLowerCase().replace(/\s+/g, "-")}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`
  }));
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadDatabase() {
  const fallback = {
    adminPin: DEFAULT_ADMIN_PIN,
    subjects: [...SUBJECT_LIBRARY],
    tests: SAMPLE_TESTS,
    attempts: []
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw);
    return {
      adminPin: parsed.adminPin || DEFAULT_ADMIN_PIN,
      subjects: Array.isArray(parsed.subjects) && parsed.subjects.length ? parsed.subjects : [...SUBJECT_LIBRARY],
      tests: Array.isArray(parsed.tests) && parsed.tests.length ? parsed.tests : SAMPLE_TESTS,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : []
    };
  } catch (error) {
    console.error("Failed to load database", error);
    return fallback;
  }
}

function persistDatabase() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function bindStaticEvents() {
  document.querySelectorAll("[data-view-target]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.viewTarget));
  });

  document.getElementById("studentAccessForm").addEventListener("submit", handleStudentPortalSubmit);
  document.getElementById("studentSearch").addEventListener("input", renderStudentTests);
  document.getElementById("studentSubject").addEventListener("change", () => {
    const subject = document.getElementById("studentSubject").value;
    if (uiState.studentProfile) {
      uiState.studentProfile.subject = subject;
    }
    renderStudentTests();
    renderAttemptHistory();
  });

  document.getElementById("adminLoginForm").addEventListener("submit", handleAdminLogin);
  document.getElementById("questionAssets").addEventListener("change", (event) => handleAssetSelection("questionFiles", event.target.files));
  document.getElementById("answerAssets").addEventListener("change", (event) => handleAssetSelection("answerFiles", event.target.files));
  document.getElementById("folderAssets").addEventListener("change", (event) => handleAssetSelection("folderFiles", event.target.files));
  document.getElementById("addManualQuestion").addEventListener("click", addManualQuestion);
  document.getElementById("adminUploadForm").addEventListener("submit", createTestFromAdminPanel);

  document.getElementById("previousQuestion").addEventListener("click", () => moveQuestion(-1));
  document.getElementById("saveNext").addEventListener("click", () => {
    storeCurrentResponse({ markForReview: false });
    moveQuestion(1);
  });
  document.getElementById("markReview").addEventListener("click", () => {
    storeCurrentResponse({ markForReview: true });
    moveQuestion(1);
  });
  document.getElementById("clearResponse").addEventListener("click", clearCurrentResponse);
  document.getElementById("submitExam").addEventListener("click", () => finalizeExam("manual"));

  document.querySelectorAll(".calc-btn[data-calc]").forEach((button) => {
    button.addEventListener("click", () => appendCalculatorInput(button.dataset.calc));
  });
  document.getElementById("calcClear").addEventListener("click", clearCalculator);
  document.getElementById("calcBackspace").addEventListener("click", backspaceCalculator);
  document.getElementById("calcEquals").addEventListener("click", evaluateCalculator);
}

function renderAll() {
  renderOverview();
  renderSubjectSelects();
  renderStudentTests();
  renderAttemptHistory();
  renderAdminDashboard();
  renderExam();
  renderResults();
  updateActiveView();
}

function setView(view) {
  if (view === "admin" && !uiState.adminAuthenticated) {
    uiState.currentView = "admin";
  } else if (view === "exam" && uiState.activeAttempt) {
    uiState.currentView = "exam";
  } else if (view === "result" && uiState.lastResult) {
    uiState.currentView = "result";
  } else if (["landing", "student", "admin"].includes(view)) {
    uiState.currentView = view;
  }
  updateActiveView();
}

function updateActiveView() {
  const viewMap = {
    landing: "landingView",
    student: "studentView",
    admin: "adminView",
    exam: "examView",
    result: "resultView"
  };

  Object.values(viewMap).forEach((id) => document.getElementById(id).classList.remove("active"));
  document.getElementById(viewMap[uiState.currentView] || viewMap.landing).classList.add("active");
}

function renderOverview() {
  document.getElementById("heroSubjectCount").textContent = db.subjects.length;
  document.getElementById("heroTestCount").textContent = db.tests.length;
  document.getElementById("subjectChips").innerHTML = db.subjects
    .map((subject) => `<span class="chip">${escapeHtml(subject)}</span>`)
    .join("");
}

function renderSubjectSelects() {
  const studentSelect = document.getElementById("studentSubject");
  const adminSelect = document.getElementById("adminSubject");
  const options = ['<option value="">Select subject</option>']
    .concat(db.subjects.map((subject) => `<option value="${escapeAttribute(subject)}">${escapeHtml(subject)}</option>`))
    .join("");

  studentSelect.innerHTML = options;
  adminSelect.innerHTML = options;

  if (uiState.studentProfile?.subject) {
    studentSelect.value = uiState.studentProfile.subject;
  }
}

function handleStudentPortalSubmit(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  uiState.studentProfile = {
    name: String(formData.get("studentName") || "").trim(),
    year: String(formData.get("studentYear") || "").trim(),
    subject: String(formData.get("studentSubject") || "").trim()
  };
  renderStudentTests();
  renderAttemptHistory();
}

function renderStudentTests() {
  const container = document.getElementById("studentTests");
  const subject = uiState.studentProfile?.subject || document.getElementById("studentSubject").value;
  const search = document.getElementById("studentSearch").value.trim().toLowerCase();

  if (!subject) {
    container.innerHTML = '<div class="list-item"><strong>Select a subject to view tests.</strong></div>';
    return;
  }

  const tests = db.tests.filter((test) => {
    const haystack = [test.title, test.subject, test.notes, ...(test.questions || []).map((question) => question.topic)].join(" ").toLowerCase();
    return test.subject === subject && (!search || haystack.includes(search));
  });

  if (!tests.length) {
    container.innerHTML = '<div class="list-item"><strong>No tests found for this subject.</strong><p>Upload more tests from the admin dashboard or refine the search.</p></div>';
    return;
  }

  container.innerHTML = tests.map((test) => `
    <div class="list-item">
      <div class="list-item-header">
        <div>
          <strong>${escapeHtml(test.title)}</strong>
          <p>${escapeHtml(test.subject)} � ${test.durationMinutes} minutes � ${test.questions.length} questions � ${getTotalMarks(test)} marks</p>
        </div>
        <div class="list-item-actions">
          <button class="primary-button" type="button" onclick="startAttempt('${test.id}')">Start Test</button>
        </div>
      </div>
      <p>${escapeHtml(test.notes || "No notes added by admin.")}</p>
      <div class="badge-row">
        <span class="chip">Question source: ${formatSourceLabel(test.questionSourceType)}</span>
        <span class="chip">Answers: ${formatSourceLabel(test.answerSourceType)}</span>
      </div>
    </div>
  `).join("");
}
function renderAttemptHistory() {
  const container = document.getElementById("studentAttempts");
  if (!uiState.studentProfile?.name || !uiState.studentProfile?.year) {
    container.innerHTML = '<div class="list-item"><strong>No student profile active yet.</strong><p>Enter name and year to track attempts.</p></div>';
    return;
  }

  const attempts = db.attempts
    .filter((attempt) =>
      attempt.studentName === uiState.studentProfile.name &&
      attempt.year === uiState.studentProfile.year &&
      (!uiState.studentProfile.subject || attempt.subject === uiState.studentProfile.subject)
    )
    .sort((left, right) => new Date(right.completedAt) - new Date(left.completedAt));

  if (!attempts.length) {
    container.innerHTML = '<div class="list-item"><strong>No attempts recorded.</strong><p>Once a test is submitted, scores and analytics appear here.</p></div>';
    return;
  }

  container.innerHTML = attempts.map((attempt) => `
    <div class="list-item">
      <div class="list-item-header">
        <div>
          <strong>${escapeHtml(attempt.testTitle)}</strong>
          <p>${escapeHtml(attempt.subject)} � ${escapeHtml(attempt.year)} � ${formatDateTime(attempt.completedAt)}</p>
        </div>
        <div class="badge-row">
          <span class="chip">Score: ${formatNumber(attempt.score)}</span>
          <span class="chip">Correct: ${attempt.correctCount}</span>
          <span class="chip">Wrong: ${attempt.wrongCount}</span>
        </div>
      </div>
    </div>
  `).join("");
}

function handleAdminLogin(event) {
  event.preventDefault();
  const pin = String(new FormData(event.currentTarget).get("adminPin") || "").trim();
  if (pin !== db.adminPin) {
    window.alert("Invalid admin PIN. Use TRI123 for the demo model.");
    return;
  }
  uiState.adminAuthenticated = true;
  renderAdminDashboard();
}

function handleAssetSelection(bucket, fileList) {
  uiState.pendingAssets[bucket] = Array.from(fileList || []).map((file) => ({
    name: file.name,
    size: file.size,
    type: file.type || "unknown",
    detectedRole: detectAssetRole(file.name),
    relativePath: file.webkitRelativePath || ""
  }));
  renderIngestionSummary();
}

function detectAssetRole(fileName) {
  const name = String(fileName || "").toLowerCase();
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

function addManualQuestion() {
  const prompt = document.getElementById("questionPrompt").value.trim();
  const topic = document.getElementById("questionTopic").value.trim();
  const type = document.getElementById("questionType").value;
  const marks = Number(document.getElementById("questionMarks").value || 0);
  const negativeMarks = Number(document.getElementById("questionNegative").value || 0);
  const optionsInput = document.getElementById("questionOptions").value.trim();
  const answerInput = document.getElementById("questionAnswer").value.trim();

  if (!prompt || !topic || !answerInput || !marks) {
    window.alert("Question text, topic, marks, and answer are required.");
    return;
  }

  const question = {
    id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    prompt,
    marks,
    negativeMarks: type === "MCQ" ? negativeMarks : 0,
    topic
  };

  if (type === "MCQ" || type === "MSQ") {
    const options = optionsInput.split("\n").map((line) => line.trim()).filter(Boolean);
    if (!options.length) {
      window.alert("MCQ and MSQ questions need options.");
      return;
    }
    question.options = options;
    question.answer = type === "MSQ"
      ? answerInput.split(",").map((value) => value.trim().toUpperCase()).filter(Boolean)
      : answerInput.trim().toUpperCase();
  } else {
    question.answer = answerInput;
  }

  uiState.adminDraftQuestions.push(question);
  clearManualQuestionForm();
  renderManualQuestions();
}

function clearManualQuestionForm() {
  document.getElementById("questionPrompt").value = "";
  document.getElementById("questionTopic").value = "";
  document.getElementById("questionOptions").value = "";
  document.getElementById("questionAnswer").value = "";
  document.getElementById("questionType").value = "MCQ";
  document.getElementById("questionMarks").value = "2";
  document.getElementById("questionNegative").value = "0.67";
}

function renderManualQuestions() {
  const container = document.getElementById("manualQuestionList");
  if (!uiState.adminDraftQuestions.length) {
    container.innerHTML = '<div class="list-item"><strong>No manual questions added yet.</strong><p>Add typed questions here if you do not want to rely on uploaded assets.</p></div>';
    return;
  }

  container.innerHTML = uiState.adminDraftQuestions.map((question, index) => `
    <div class="list-item">
      <div class="list-item-header">
        <strong>Q${index + 1} � ${escapeHtml(question.type)} � ${escapeHtml(question.topic)}</strong>
        <button class="ghost-button" type="button" onclick="removeManualQuestion('${question.id}')">Remove</button>
      </div>
      <p>${escapeHtml(question.prompt)}</p>
    </div>
  `).join("");
}

function removeManualQuestion(questionId) {
  uiState.adminDraftQuestions = uiState.adminDraftQuestions.filter((question) => question.id !== questionId);
  renderManualQuestions();
}

function createTestFromAdminPanel(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const subject = String(formData.get("adminSubject") || "").trim();
  const title = String(formData.get("testTitle") || "").trim();
  const durationMinutes = Number(formData.get("testDuration") || 0);

  if (!subject || !title || !durationMinutes) {
    window.alert("Test title, subject, and duration are required.");
    return;
  }

  const questions = uiState.adminDraftQuestions.length
    ? deepClone(uiState.adminDraftQuestions)
    : cloneTemplateQuestions(subject);

  const newTest = {
    id: `test-${Date.now()}`,
    title,
    subject,
    durationMinutes,
    questionSourceType: String(formData.get("questionSourceType") || "pdf_png"),
    answerSourceType: String(formData.get("answerSourceType") || "separate"),
    notes: String(formData.get("adminNotes") || "").trim() ||
      "Created in the browser model. For production, uploaded PDFs and PNGs should be parsed by OCR and validation services.",
    createdAt: new Date().toISOString(),
    assetSummary: deepClone(uiState.pendingAssets),
    questions
  };

  db.tests.unshift(newTest);
  if (!db.subjects.includes(subject)) {
    db.subjects.push(subject);
  }
  persistDatabase();

  uiState.pendingAssets = { questionFiles: [], answerFiles: [], folderFiles: [] };
  uiState.adminDraftQuestions = [];
  event.currentTarget.reset();
  document.getElementById("questionAssets").value = "";
  document.getElementById("answerAssets").value = "";
  document.getElementById("folderAssets").value = "";

  renderAll();
  window.alert("Test created. It is now visible to students under the selected subject.");
}

function renderAdminDashboard() {
  document.getElementById("adminLoginPanel").classList.toggle("hidden", uiState.adminAuthenticated);
  document.getElementById("adminDashboard").classList.toggle("hidden", !uiState.adminAuthenticated);
  renderManualQuestions();
  renderIngestionSummary();

  const container = document.getElementById("adminManagedTests");
  container.innerHTML = db.tests.map((test) => `
    <div class="list-item">
      <div class="list-item-header">
        <div>
          <strong>${escapeHtml(test.title)}</strong>
          <p>${escapeHtml(test.subject)} � ${test.durationMinutes} minutes � ${test.questions.length} questions</p>
        </div>
        <div class="badge-row">
          <span class="chip">${formatSourceLabel(test.questionSourceType)}</span>
          <span class="chip">${formatSourceLabel(test.answerSourceType)}</span>
        </div>
      </div>
      <p>${escapeHtml(test.notes || "")}</p>
    </div>
  `).join("");
}

function renderIngestionSummary() {
  const container = document.getElementById("ingestionSummary");
  const groups = [
    { label: "Question Assets", items: uiState.pendingAssets.questionFiles },
    { label: "Answer / Hint Assets", items: uiState.pendingAssets.answerFiles },
    { label: "Folder Upload", items: uiState.pendingAssets.folderFiles }
  ];

  const hasAssets = groups.some((group) => group.items.length);
  if (!hasAssets) {
    container.innerHTML = '<div class="list-item"><strong>No assets selected yet.</strong><p>The demo model stores file metadata and auto-detects likely answer keys, hints, and question papers.</p></div>';
    return;
  }

  container.innerHTML = groups.map((group) => `
    <div class="list-item">
      <strong>${group.label}</strong>
      ${group.items.length ? group.items.map((item) => `
        <div class="feature-card">
          <strong>${escapeHtml(item.name)}</strong>
          <p>Detected role: ${escapeHtml(item.detectedRole)}${item.relativePath ? ` � ${escapeHtml(item.relativePath)}` : ""}</p>
        </div>
      `).join("") : "<p>No files in this bucket.</p>"}
    </div>
  `).join("");
}
function startAttempt(testId) {
  if (!uiState.studentProfile?.name || !uiState.studentProfile?.year || !uiState.studentProfile?.subject) {
    window.alert("Enter student name, year, and subject first.");
    setView("student");
    return;
  }

  const test = db.tests.find((item) => item.id === testId);
  if (!test) {
    return;
  }

  stopTimer();
  uiState.activeAttempt = {
    testId: test.id,
    studentName: uiState.studentProfile.name,
    year: uiState.studentProfile.year,
    subject: test.subject,
    currentQuestionIndex: 0,
    startedAt: new Date().toISOString(),
    remainingSeconds: test.durationMinutes * 60,
    answers: {},
    questionState: Object.fromEntries(test.questions.map((question) => [question.id, { visited: false, markedForReview: false }]))
  };

  markQuestionVisited(test.questions[0].id);
  uiState.lastResult = null;
  uiState.currentView = "exam";
  renderExam();
  updateActiveView();
  startTimer();
}

function renderExam() {
  if (!uiState.activeAttempt) {
    return;
  }

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  if (!test) {
    return;
  }

  const index = uiState.activeAttempt.currentQuestionIndex;
  const question = test.questions[index];
  if (!question) {
    return;
  }

  document.getElementById("examTitle").textContent = test.title;
  document.getElementById("examMeta").textContent = `${test.subject} � ${test.questions.length} questions � ${getTotalMarks(test)} marks`;
  document.getElementById("timerText").textContent = formatDuration(uiState.activeAttempt.remainingSeconds);
  document.getElementById("questionCounter").textContent = `Question ${index + 1} of ${test.questions.length}`;
  document.getElementById("questionTypeBadge").textContent = question.type;
  document.getElementById("questionTopicBadge").textContent = question.topic;
  document.getElementById("questionMarksBadge").textContent = `${question.marks} marks${question.negativeMarks ? ` | -${question.negativeMarks}` : ""}`;
  document.getElementById("questionPromptView").textContent = question.prompt;

  renderQuestionResponse(question);
  renderPalette(test);
}

function renderQuestionResponse(question) {
  const form = document.getElementById("questionResponseForm");
  const savedResponse = uiState.activeAttempt.answers[question.id];

  if (question.type === "MCQ") {
    form.innerHTML = question.options.map((option, index) => {
      const optionLabel = String.fromCharCode(65 + index);
      const checked = savedResponse === optionLabel ? "checked" : "";
      return `
        <label class="option-row">
          <input type="radio" name="responseOption" value="${optionLabel}" ${checked}>
          <span><strong>${optionLabel}.</strong> ${escapeHtml(option)}</span>
        </label>
      `;
    }).join("");
    return;
  }

  if (question.type === "MSQ") {
    form.innerHTML = question.options.map((option, index) => {
      const optionLabel = String.fromCharCode(65 + index);
      const checked = Array.isArray(savedResponse) && savedResponse.includes(optionLabel) ? "checked" : "";
      return `
        <label class="option-row">
          <input type="checkbox" name="responseOption" value="${optionLabel}" ${checked}>
          <span><strong>${optionLabel}.</strong> ${escapeHtml(option)}</span>
        </label>
      `;
    }).join("");
    return;
  }

  const value = typeof savedResponse === "string" ? savedResponse : "";
  form.innerHTML = `
    <label>
      Numeric Answer
      <input id="natInput" type="text" inputmode="decimal" placeholder="Enter numeric answer" value="${escapeAttribute(value)}">
    </label>
  `;
}

function renderPalette(test) {
  document.getElementById("questionPalette").innerHTML = test.questions.map((question, index) => {
    const status = getQuestionPaletteStatus(question.id, index);
    return `<button class="palette-button ${status.className}" type="button" onclick="jumpToQuestion(${index})">${index + 1}</button>`;
  }).join("");
}

function getQuestionPaletteStatus(questionId, index) {
  const state = uiState.activeAttempt.questionState[questionId] || { visited: false, markedForReview: false };
  const answered = isAnswered(uiState.activeAttempt.answers[questionId]);
  let className = "";

  if (state.markedForReview && answered) {
    className = "review-answered";
  } else if (state.markedForReview) {
    className = "review";
  } else if (answered) {
    className = "answered";
  } else if (state.visited) {
    className = "seen";
  }

  if (index === uiState.activeAttempt.currentQuestionIndex) {
    className = `${className} current`.trim();
  }

  return { className };
}

function moveQuestion(delta) {
  if (!uiState.activeAttempt) {
    return;
  }

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  const nextIndex = Math.max(0, Math.min(test.questions.length - 1, uiState.activeAttempt.currentQuestionIndex + delta));
  uiState.activeAttempt.currentQuestionIndex = nextIndex;
  markQuestionVisited(test.questions[nextIndex].id);
  renderExam();
}

function jumpToQuestion(index) {
  if (!uiState.activeAttempt) {
    return;
  }

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  uiState.activeAttempt.currentQuestionIndex = Math.max(0, Math.min(test.questions.length - 1, index));
  markQuestionVisited(test.questions[uiState.activeAttempt.currentQuestionIndex].id);
  renderExam();
}

function markQuestionVisited(questionId) {
  if (uiState.activeAttempt?.questionState[questionId]) {
    uiState.activeAttempt.questionState[questionId].visited = true;
  }
}

function storeCurrentResponse({ markForReview }) {
  if (!uiState.activeAttempt) {
    return;
  }

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  const question = test.questions[uiState.activeAttempt.currentQuestionIndex];
  const response = readCurrentResponse(question);

  if (isAnswered(response)) {
    uiState.activeAttempt.answers[question.id] = response;
  } else {
    delete uiState.activeAttempt.answers[question.id];
  }

  uiState.activeAttempt.questionState[question.id].markedForReview = Boolean(markForReview);
  renderExam();
}

function clearCurrentResponse() {
  if (!uiState.activeAttempt) {
    return;
  }

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  const question = test.questions[uiState.activeAttempt.currentQuestionIndex];
  delete uiState.activeAttempt.answers[question.id];
  uiState.activeAttempt.questionState[question.id].markedForReview = false;
  renderExam();
}

function readCurrentResponse(question) {
  if (question.type === "MCQ") {
    const selected = document.querySelector('input[name="responseOption"]:checked');
    return selected ? selected.value : null;
  }

  if (question.type === "MSQ") {
    return Array.from(document.querySelectorAll('input[name="responseOption"]:checked'))
      .map((input) => input.value)
      .sort();
  }

  const natInput = document.getElementById("natInput");
  return natInput ? natInput.value.trim() : "";
}

function startTimer() {
  stopTimer();
  timerHandle = window.setInterval(() => {
    if (!uiState.activeAttempt) {
      stopTimer();
      return;
    }

    uiState.activeAttempt.remainingSeconds -= 1;
    if (uiState.activeAttempt.remainingSeconds <= 0) {
      uiState.activeAttempt.remainingSeconds = 0;
      renderExam();
      finalizeExam("auto");
      return;
    }
    document.getElementById("timerText").textContent = formatDuration(uiState.activeAttempt.remainingSeconds);
  }, 1000);
}

function stopTimer() {
  if (timerHandle) {
    window.clearInterval(timerHandle);
    timerHandle = null;
  }
}

function finalizeExam(mode) {
  if (!uiState.activeAttempt) {
    return;
  }

  const currentQuestionId = getCurrentQuestionId();
  const existingState = currentQuestionId ? uiState.activeAttempt.questionState[currentQuestionId] : null;
  storeCurrentResponse({ markForReview: existingState?.markedForReview || false });
  stopTimer();

  const test = db.tests.find((item) => item.id === uiState.activeAttempt.testId);
  const evaluation = evaluateAttempt(test, uiState.activeAttempt);
  const record = {
    ...evaluation,
    attemptId: `attempt-${Date.now()}`,
    submissionMode: mode,
    completedAt: new Date().toISOString()
  };

  db.attempts.unshift(record);
  persistDatabase();

  uiState.lastResult = record;
  uiState.activeAttempt = null;
  uiState.currentView = "result";
  renderAttemptHistory();
  renderResults();
  updateActiveView();
}
function evaluateAttempt(test, attempt) {
  let score = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  const topicMap = {};

  const questionBreakdown = test.questions.map((question, index) => {
    const response = attempt.answers[question.id];
    const answered = isAnswered(response);
    let status = "skipped";
    let delta = 0;

    if (!answered) {
      skippedCount += 1;
    } else if (isCorrect(question, response)) {
      status = "correct";
      delta = question.marks;
      score += delta;
      correctCount += 1;
    } else {
      status = "wrong";
      delta = question.negativeMarks ? -question.negativeMarks : 0;
      score += delta;
      wrongCount += 1;
    }

    if (!topicMap[question.topic]) {
      topicMap[question.topic] = { wrong: 0, total: 0 };
    }
    topicMap[question.topic].total += 1;
    if (status === "wrong") {
      topicMap[question.topic].wrong += 1;
    }

    return {
      questionId: question.id,
      questionNumber: index + 1,
      prompt: question.prompt,
      topic: question.topic,
      type: question.type,
      correctAnswer: question.answer,
      response,
      status,
      marksAwarded: delta
    };
  });

  return {
    testId: test.id,
    testTitle: test.title,
    studentName: attempt.studentName,
    year: attempt.year,
    subject: attempt.subject,
    score: roundToTwo(score),
    totalMarks: getTotalMarks(test),
    correctCount,
    wrongCount,
    skippedCount,
    startedAt: attempt.startedAt,
    aiAnalysis: buildAiAnalysis(topicMap, questionBreakdown),
    questionBreakdown
  };
}

function buildAiAnalysis(topicMap, questionBreakdown) {
  const entries = Object.entries(topicMap)
    .map(([topic, data]) => ({ topic, wrong: data.wrong, total: data.total }))
    .sort((left, right) => right.wrong - left.wrong);

  if (!entries.some((entry) => entry.wrong > 0)) {
    return [{
      topic: "Strong Attempt",
      summary: "No incorrect answers were detected. Focus on maintaining speed and accuracy on repeat attempts.",
      recommendation: "Practice with more mixed-difficulty mocks to keep performance stable."
    }];
  }

  return entries
    .filter((entry) => entry.wrong > 0)
    .map((entry) => {
      const wrongQuestions = questionBreakdown
        .filter((question) => question.topic === entry.topic && question.status === "wrong")
        .map((question) => `Q${question.questionNumber}`)
        .join(", ");
      return {
        topic: entry.topic,
        summary: `${entry.topic} has ${entry.wrong} incorrect response(s). ${wrongQuestions} were answered incorrectly.`,
        recommendation: `Revise ${entry.topic} theory, solve previous-year questions, and retake a focused quiz before the next mock.`
      };
    });
}

function renderResults() {
  if (!uiState.lastResult) {
    return;
  }

  const result = uiState.lastResult;
  document.getElementById("resultMeta").textContent =
    `${result.studentName} � ${result.subject} � ${result.year} � ${formatDateTime(result.completedAt)} � ${result.submissionMode.toUpperCase()} submission`;

  document.getElementById("resultStats").innerHTML = `
    <div class="mini-stat"><strong>${formatNumber(result.score)} / ${result.totalMarks}</strong><span>Score</span></div>
    <div class="mini-stat"><strong>${result.correctCount}</strong><span>Correct</span></div>
    <div class="mini-stat"><strong>${result.wrongCount}</strong><span>Wrong</span></div>
    <div class="mini-stat"><strong>${result.skippedCount}</strong><span>Skipped</span></div>
  `;

  document.getElementById("aiAnalysis").innerHTML = result.aiAnalysis.map((entry) => `
    <div class="analysis-card">
      <strong>${escapeHtml(entry.topic)}</strong>
      <p>${escapeHtml(entry.summary)}</p>
      <p>${escapeHtml(entry.recommendation)}</p>
    </div>
  `).join("");

  document.getElementById("questionReviewList").innerHTML = result.questionBreakdown.map((item) => `
    <div class="review-card">
      <strong>Q${item.questionNumber} � ${escapeHtml(item.topic)} � ${escapeHtml(item.type)}</strong>
      <p>${escapeHtml(item.prompt)}</p>
      <p class="review-status status-${item.status}">
        ${item.status.toUpperCase()} � Marks ${item.marksAwarded >= 0 ? "+" : ""}${formatNumber(item.marksAwarded)}
      </p>
      <p>Your response: ${formatResponse(item.response)}</p>
      <p>Correct answer: ${formatResponse(item.correctAnswer)}</p>
    </div>
  `).join("");
}

function isAnswered(response) {
  if (Array.isArray(response)) {
    return response.length > 0;
  }
  return response !== null && response !== undefined && String(response).trim() !== "";
}

function isCorrect(question, response) {
  if (question.type === "MSQ") {
    const left = [...(question.answer || [])].sort().join(",");
    const right = [...(response || [])].sort().join(",");
    return left === right;
  }

  if (question.type === "NAT") {
    return String(question.answer).trim() === String(response).trim();
  }

  return String(question.answer).trim().toUpperCase() === String(response).trim().toUpperCase();
}

function getCurrentQuestionId() {
  const test = db.tests.find((item) => item.id === uiState.activeAttempt?.testId);
  return test ? test.questions[uiState.activeAttempt.currentQuestionIndex]?.id || null : null;
}

function appendCalculatorInput(value) {
  const display = document.getElementById("calculatorDisplay");
  display.value = display.value === "0" ? value : `${display.value}${value}`;
}

function clearCalculator() {
  document.getElementById("calculatorDisplay").value = "0";
}

function backspaceCalculator() {
  const display = document.getElementById("calculatorDisplay");
  display.value = display.value.length <= 1 ? "0" : display.value.slice(0, -1);
}

function evaluateCalculator() {
  const display = document.getElementById("calculatorDisplay");
  try {
    const expression = display.value
      .replace(/\^/g, "**")
      .replace(/\bpi\b/gi, "Math.PI")
      .replace(/\bsin\(/g, "Math.sin(")
      .replace(/\bcos\(/g, "Math.cos(")
      .replace(/\btan\(/g, "Math.tan(")
      .replace(/\bsqrt\(/g, "Math.sqrt(")
      .replace(/\blog\(/g, "Math.log10(")
      .replace(/\bln\(/g, "Math.log(");
    const result = Function(`"use strict"; return (${expression});`)();
    display.value = Number.isFinite(result) ? String(roundToTwo(result)) : "Error";
  } catch (error) {
    display.value = "Error";
  }
}

function getTotalMarks(test) {
  return roundToTwo(test.questions.reduce((sum, question) => sum + Number(question.marks || 0), 0));
}

function formatDuration(totalSeconds) {
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

function formatSourceLabel(value) {
  const map = {
    pdf_png: "PDF / PNG",
    folder: "Full Folder",
    manual: "Manual Entry",
    separate: "Separate File",
    embedded: "Embedded Answer",
    other_bundle: "Other PDF / PNG Bundle"
  };
  return map[value] || value;
}

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatResponse(value) {
  if (Array.isArray(value)) {
    return escapeHtml(value.join(", "));
  }
  if (value === undefined || value === null || value === "") {
    return "Not answered";
  }
  return escapeHtml(String(value));
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function formatNumber(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) ? numeric.toFixed(0) : numeric.toFixed(2);
}

function roundToTwo(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

window.startAttempt = startAttempt;
window.jumpToQuestion = jumpToQuestion;
window.removeManualQuestion = removeManualQuestion;
