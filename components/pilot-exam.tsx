"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type ExamConfig = {
  id: string;
  title: string;
  description: string | null;
  total_questions: number;
  duration_minutes: number;
  total_marks: number;
  marks_per_correct: number;
  marks_per_wrong: number;
  marks_per_unattempted: number;
  max_violations: number;
  fullscreen_required: boolean;
  calculator_enabled: boolean;
};

type ExamSession = {
  id: string;
  student_id: string;
  exam_id: string;
  status: "active" | "completed" | "auto_submitted" | "expired";
  violation_count: number;
  max_violations: number;
  started_at: string | null;
  allocated_duration: number | null;
};

type ExamQuestion = {
  id: number;
  displayNumber: number;
  question_text: string;
  question_type: "mcq" | "msq" | "numerical";
  option_a?: string | null;
  option_b?: string | null;
  option_c?: string | null;
  option_d?: string | null;
  marks: number;
  subject?: string | null;
  topic?: string | null;
  image_url?: string | null;
};

type StudentProfile = {
  id: string;
  name: string;
  roll_number: string;
  email: string;
  branch: string;
  section: string;
};

type ResponseState = {
  selected: string | string[] | null;
  markedForReview: boolean;
  visited: boolean;
  firstVisitedAt: string | null;
  timeSpent: number;
  answerChangeCount: number;
};

type SubmissionDetails = {
  studentName: string;
  rollNumber: string;
  email: string;
  submittedAt: string;
  examTitle: string;
};

type ViolationType = "visibility" | "blur" | "fullscreen" | "copy" | "paste" | "contextmenu" | "other";

type ViolationLogResponse = {
  violationCount: number;
  shouldSubmit: boolean;
  maxViolations: number;
};

type Stage = "loading" | "register" | "instructions" | "exam" | "submitted" | "feedback" | "done" | "completed";

type WarningState = {
  active: boolean;
  seconds: number;
};

type FeedbackState = {
  difficulty: number;
  ui: number;
  calculator: number;
  overall: number;
  recommend: number;
  issues: string;
  suggestions: string;
};

type ViolationCallbacks = {
  getQuestionNumber: () => number;
  onAutoSave: () => Promise<void>;
  onAutoSubmit: (reason: string) => Promise<void>;
  onWarning: (seconds: number) => void;
  onWarningTick: (seconds: number) => void;
  onWarningClear: () => void;
  onToast: (message: string) => void;
};

class ViolationManager {
  private violationCount = 0;
  private maxViolations = 1;
  private warningInterval: number | null = null;
  private autoSaveInterval: number | null = null;
  private isInWarningMode = false;
  private isSubmitted = false;
  private readonly callbacks: ViolationCallbacks;

  constructor(callbacks: ViolationCallbacks) {
    this.callbacks = callbacks;
  }

  start() {
    this.bindEvents();
    this.startAutoSave();
  }

  stop() {
    this.unbindEvents();
    this.clearWarningInterval();
    this.clearAutoSave();
  }

  setLimits(count: number, maxViolations: number) {
    this.violationCount = count;
    this.maxViolations = maxViolations;
  }

  async handleViolation(type: ViolationType) {
    if (this.isSubmitted || this.isInWarningMode) {
      return;
    }
    const nextCount = this.violationCount + 1;
    this.violationCount = nextCount;

    if (nextCount > this.maxViolations) {
      await this.autoSubmitExam("auto_violation");
      return;
    }

    this.showResumeCountdown();

    try {
      const response = await fetch("/api/exam/violation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, questionNumber: this.callbacks.getQuestionNumber() })
      });
      const payload = (await response.json()) as ViolationLogResponse;
      if (!response.ok) {
        throw new Error("violation log failed");
      }
      this.violationCount = payload.violationCount;
      this.maxViolations = payload.maxViolations;

      if (payload.shouldSubmit) {
        await this.autoSubmitExam("auto_violation");
      }
    } catch (error) {
      console.error("violation handler error", error);
      await this.autoSubmitExam("auto_violation");
    }
  }

  private showResumeCountdown() {
    if (this.isSubmitted) {
      return;
    }
    this.isInWarningMode = true;
    this.callbacks.onWarning(5);
    this.clearAutoSave();
    let timeLeft = 5;
    this.warningInterval = window.setInterval(() => {
      timeLeft -= 1;
      this.callbacks.onWarningTick(timeLeft);
      if (timeLeft <= 0) {
        this.clearWarningInterval();
        void this.logTimeout();
        void this.autoSubmitExam("timeout_no_resume");
      }
    }, 1000);
  }

  async resumeExam() {
    if (this.isSubmitted) {
      return;
    }
    this.clearWarningInterval();
    this.isInWarningMode = false;
    this.callbacks.onWarningClear();
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Ignore fullscreen errors, continue exam.
    }
    await this.logResume();
    this.startAutoSave();
    this.callbacks.onToast(`Exam resumed. Violation count: ${this.violationCount}/${this.maxViolations}`);
  }

  async autoSubmitExam(reason: string) {
    if (this.isSubmitted) {
      return;
    }
    this.isSubmitted = true;
    this.clearWarningInterval();
    this.clearAutoSave();
    await this.callbacks.onAutoSubmit(reason);
  }

  private bindEvents() {
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("fullscreenchange", this.onFullscreenChange);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("copy", this.onCopy);
    document.addEventListener("cut", this.onCopy);
    document.addEventListener("paste", this.onPaste);
    document.addEventListener("dragstart", this.onDragStart);
  }

  private unbindEvents() {
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("fullscreenchange", this.onFullscreenChange);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("contextmenu", this.onContextMenu);
    document.removeEventListener("copy", this.onCopy);
    document.removeEventListener("cut", this.onCopy);
    document.removeEventListener("paste", this.onPaste);
    document.removeEventListener("dragstart", this.onDragStart);
  }

  private onVisibilityChange = () => {
    if (document.hidden) {
      void this.handleViolation("visibility");
    }
  };

  private onBlur = () => {
    void this.handleViolation("blur");
  };

  private onFullscreenChange = () => {
    if (!document.fullscreenElement) {
      void this.handleViolation("fullscreen");
    }
  };

  private onKeyDown = (event: KeyboardEvent) => {
    const blockedKeys = ["F12", "Escape", "F11"];
    const blockedCombos =
      (event.ctrlKey && ["C", "V", "A", "P", "S", "U", "T", "R"].includes(event.key.toUpperCase())) ||
      (event.ctrlKey && event.shiftKey && ["I", "J", "C"].includes(event.key.toUpperCase()));
    if (blockedKeys.includes(event.key) || blockedCombos) {
      event.preventDefault();
      void this.handleViolation("other");
    }
    if (event.altKey && event.key === "Tab") {
      event.preventDefault();
      void this.handleViolation("other");
    }
  };

  private onContextMenu = (event: Event) => {
    event.preventDefault();
    void this.handleViolation("contextmenu");
  };

  private onCopy = (event: Event) => {
    event.preventDefault();
    void this.handleViolation("copy");
  };

  private onPaste = (event: Event) => {
    event.preventDefault();
    void this.handleViolation("paste");
  };

  private onDragStart = (event: Event) => {
    event.preventDefault();
  };

  private startAutoSave() {
    if (this.autoSaveInterval) {
      return;
    }
    this.autoSaveInterval = window.setInterval(() => {
      void this.callbacks.onAutoSave();
    }, 30000);
  }

  private clearAutoSave() {
    if (this.autoSaveInterval) {
      window.clearInterval(this.autoSaveInterval);
      this.autoSaveInterval = null;
    }
  }

  private clearWarningInterval() {
    if (this.warningInterval) {
      window.clearInterval(this.warningInterval);
      this.warningInterval = null;
    }
  }

  private async logResume() {
    try {
      await fetch("/api/exam/violation/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "resumed_successfully",
          actionTaken: "exam_continued",
          questionNumber: this.callbacks.getQuestionNumber()
        })
      });
    } catch {
      // Ignore logging failures.
    }
  }

  private async logTimeout() {
    try {
      await fetch("/api/exam/violation/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "timeout_expired",
          actionTaken: "auto_submit",
          questionNumber: this.callbacks.getQuestionNumber()
        })
      });
    } catch {
      // Ignore logging failures.
    }
  }
}

class GateCalculator {
  currentValue = "0";
  previousValue = "";
  operation: string | null = null;
  memory = 0;
  angleMode: "DEG" | "RAD" = "DEG";
  lastAnswer = 0;
  waitingForOperand = false;
  private readonly onUpdate: (value: string, mode: "DEG" | "RAD") => void;

  constructor(onUpdate: (value: string, mode: "DEG" | "RAD") => void) {
    this.onUpdate = onUpdate;
    this.emit();
  }

  private emit() {
    this.onUpdate(this.currentValue, this.angleMode);
  }

  private setValue(value: string) {
    this.currentValue = value;
    this.emit();
  }

  private parseCurrent() {
    return parseFloat(this.currentValue);
  }

  inputDigit(digit: string) {
    if (this.waitingForOperand) {
      this.currentValue = digit;
      this.waitingForOperand = false;
    } else {
      this.currentValue = this.currentValue === "0" ? digit : `${this.currentValue}${digit}`;
    }
    this.emit();
  }

  inputDot() {
    if (this.waitingForOperand) {
      this.currentValue = "0.";
      this.waitingForOperand = false;
      this.emit();
      return;
    }
    if (!this.currentValue.includes(".")) {
      this.currentValue = `${this.currentValue}.`;
      this.emit();
    }
  }

  clear() {
    this.currentValue = "0";
    this.previousValue = "";
    this.operation = null;
    this.waitingForOperand = false;
    this.emit();
  }

  deleteLast() {
    if (this.waitingForOperand) {
      return;
    }
    if (this.currentValue.length <= 1) {
      this.currentValue = "0";
    } else {
      this.currentValue = this.currentValue.slice(0, -1);
    }
    this.emit();
  }

  setOperation(op: string) {
    if (this.operation && !this.waitingForOperand) {
      this.calculate();
    }
    this.previousValue = this.currentValue;
    this.operation = op;
    this.waitingForOperand = true;
  }

  calculate() {
    if (!this.operation) {
      return;
    }
    const prev = parseFloat(this.previousValue || "0");
    const current = this.parseCurrent();
    let result = current;
    switch (this.operation) {
      case "+":
        result = prev + current;
        break;
      case "-":
        result = prev - current;
        break;
      case "*":
        result = prev * current;
        break;
      case "/":
        result = prev / current;
        break;
      case "mod":
        result = prev % current;
        break;
      case "pow":
        result = Math.pow(prev, current);
        break;
      default:
        break;
    }
    this.operation = null;
    this.previousValue = "";
    this.waitingForOperand = true;
    this.applyResult(result);
  }

  applyResult(result: number) {
    if (!Number.isFinite(result)) {
      this.setValue("0");
      return;
    }
    if (Math.abs(result) > 1e308 || (Math.abs(result) > 0 && Math.abs(result) < 1e-323)) {
      alert("Result out of supported range (10^-323 to 10^308)");
      this.setValue("0");
      return;
    }
    this.lastAnswer = result;
    this.setValue(String(result));
  }

  applyUnary(fn: (value: number) => number, precision?: number) {
    const value = this.parseCurrent();
    let result = fn(value);
    if (precision) {
      result = parseFloat(result.toPrecision(precision));
    }
    this.applyResult(result);
  }

  applyTrig(fn: (value: number) => number) {
    const value = this.parseCurrent();
    const radians = this.angleMode === "DEG" ? value * (Math.PI / 180) : value;
    this.applyResult(fn(radians));
  }

  applyLog10() {
    this.applyUnary((value) => Math.log10(value), 5);
  }

  applyLn() {
    this.applyUnary((value) => Math.log(value), 5);
  }

  applySqrt() {
    this.applyUnary((value) => Math.sqrt(value));
  }

  applyExp() {
    this.applyUnary((value) => Math.exp(value));
  }

  applySquare() {
    const value = this.parseCurrent();
    this.applyResult(value * value);
  }

  applyFactorial() {
    const value = Math.floor(this.parseCurrent());
    if (value < 0) {
      alert("Factorial not defined for negative numbers");
      return;
    }
    if (value > 170) {
      alert("Factorial result exceeds supported range");
      return;
    }
    let result = 1;
    for (let i = 2; i <= value; i += 1) {
      result *= i;
    }
    const precise = parseFloat(result.toPrecision(14));
    this.applyResult(precise);
  }

  toggleAngleMode() {
    this.angleMode = this.angleMode === "DEG" ? "RAD" : "DEG";
    this.emit();
  }

  applyPi() {
    this.setValue(String(Math.PI));
  }

  applyE() {
    this.setValue(String(Math.E));
  }

  applyAns() {
    this.setValue(String(this.lastAnswer));
  }

  applyMod() {
    const prev = this.previousValue;
    const current = this.currentValue;
    if (prev.replace(/\D/g, "").length >= 15 || current.replace(/\D/g, "").length >= 15) {
      alert("Warning: MOD operation not precise for numbers with 15+ digits");
    }
    this.setOperation("mod");
  }

  memoryClear() {
    this.memory = 0;
  }

  memoryRecall() {
    this.setValue(String(this.memory));
  }

  memoryAdd() {
    this.memory += this.parseCurrent();
  }

  memorySubtract() {
    this.memory -= this.parseCurrent();
  }
}

export function PilotExam({ testId }: { testId: string }) {
  const [stage, setStage] = useState<Stage>("loading");
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [exam, setExam] = useState<ExamConfig | null>(null);
  const [session, setSession] = useState<ExamSession | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [responses, setResponses] = useState<Record<number, ResponseState>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [warning, setWarning] = useState<WarningState>({ active: false, seconds: 5 });
  const [toast, setToast] = useState<string | null>(null);
  const [submissionDetails, setSubmissionDetails] = useState<SubmissionDetails | null>(null);
  const [instructionDelay, setInstructionDelay] = useState(30);
  const [instructionReady, setInstructionReady] = useState(false);
  const [instructionAgreed, setInstructionAgreed] = useState(false);
  const [registerForm, setRegisterForm] = useState({
    fullName: "",
    rollNumber: "",
    email: "",
    branch: "",
    section: ""
  });
  const [feedback, setFeedback] = useState<FeedbackState>({
    difficulty: 0,
    ui: 0,
    calculator: 0,
    overall: 0,
    recommend: 0,
    issues: "",
    suggestions: ""
  });
  const [calculatorDisplay, setCalculatorDisplay] = useState("0");
  const [calculatorMode, setCalculatorMode] = useState<"DEG" | "RAD">("DEG");
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [calculatorInfoOpen, setCalculatorInfoOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const violationRef = useRef<ViolationManager | null>(null);
  const timerRef = useRef<number | null>(null);
  const currentQuestionStartRef = useRef<number | null>(null);
  const calculatorRef = useRef<GateCalculator | null>(null);
  const responsesRef = useRef<Record<number, ResponseState>>({});

  const currentQuestion = questions[currentIndex];
  const currentDisplayNumber = currentQuestion?.displayNumber ?? 1;

  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);

  useEffect(() => {
    let ignore = false;
    async function bootstrap() {
      setStage("loading");
      try {
        const response = await fetch(`/api/exam/session?examId=${encodeURIComponent(testId)}`, {
          credentials: "include"
        });
        const payload = await response.json();
        if (ignore) {
          return;
        }
        if (payload.status === "none") {
          setStage("register");
          return;
        }
        if (payload.status === "completed") {
          setStudent(payload.student);
          setExam(payload.exam);
          setSession(payload.session);
          setStage("completed");
          return;
        }
        if (payload.status === "active") {
          setStudent(payload.student);
          setExam(payload.exam);
          setSession(payload.session);
          if (payload.questions?.length) {
            const hydrated = buildResponseState(payload.questions, payload.responses ?? []);
            setResponses(hydrated.responses);
            setQuestions(payload.questions);
            setCurrentIndex(0);
            setRemainingSeconds(calculateRemainingSeconds(payload.session, payload.exam));
            if (payload.session.started_at) {
              setStage("exam");
            } else {
              setStage("instructions");
            }
          } else {
            setStage("instructions");
          }
          return;
        }
        setStage("register");
      } catch (error) {
        console.error("exam bootstrap failed", error);
        setStage("register");
      }
    }

    void bootstrap();
    return () => {
      ignore = true;
    };
  }, [testId]);

  useEffect(() => {
    if (stage !== "instructions") {
      setInstructionDelay(30);
      setInstructionReady(false);
      return;
    }
    let seconds = 30;
    setInstructionDelay(seconds);
    setInstructionReady(false);
    const interval = window.setInterval(() => {
      seconds -= 1;
      setInstructionDelay(seconds);
      if (seconds <= 0) {
        setInstructionReady(true);
        window.clearInterval(interval);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [stage]);

  useEffect(() => {
    if (stage !== "exam" || !exam) {
      stopTimer();
      return;
    }
    startTimer();
    return () => stopTimer();
  }, [stage, exam?.id]);

  useEffect(() => {
    if (stage !== "exam" || !exam) {
      violationRef.current?.stop();
      return;
    }
    const manager = new ViolationManager({
      getQuestionNumber: () => currentQuestion?.displayNumber ?? 1,
      onAutoSave: async () => {
        await handleAutoSave();
      },
      onAutoSubmit: async (reason) => {
        await handleSubmit(reason);
      },
      onWarning: (seconds) => setWarning({ active: true, seconds }),
      onWarningTick: (seconds) => setWarning({ active: true, seconds }),
      onWarningClear: () => setWarning({ active: false, seconds: 5 }),
      onToast: (message) => {
        setToast(message);
        window.setTimeout(() => setToast(null), 3000);
      }
    });
    manager.setLimits(session?.violation_count ?? 0, session?.max_violations ?? exam.max_violations);
    manager.start();
    violationRef.current = manager;
    return () => {
      manager.stop();
      violationRef.current = null;
    };
  }, [stage, currentQuestion?.displayNumber, exam?.max_violations, session?.violation_count, session?.max_violations]);

  useEffect(() => {
    if (!calculatorRef.current) {
      calculatorRef.current = new GateCalculator((value, mode) => {
        setCalculatorDisplay(value);
        setCalculatorMode(mode);
      });
    }
  }, []);

  useEffect(() => {
    if (stage !== "exam") {
      return;
    }
    const pushState = () => {
      window.history.pushState(null, "", window.location.href);
    };
    const preventBack = () => {
      pushState();
    };
    pushState();
    window.addEventListener("popstate", preventBack);
    return () => window.removeEventListener("popstate", preventBack);
  }, [stage]);

  useEffect(() => {
    if (stage !== "submitted") {
      return;
    }
    const pushState = () => {
      window.history.pushState(null, "", window.location.href);
    };
    const preventBack = () => {
      pushState();
    };
    pushState();
    window.addEventListener("popstate", preventBack);
    return () => window.removeEventListener("popstate", preventBack);
  }, [stage]);


  const updateResponse = useCallback(
    (displayNumber: number, updater: (current: ResponseState) => ResponseState) => {
      setResponses((current) => {
        const existing = current[displayNumber] ?? {
          selected: null,
          markedForReview: false,
          visited: true,
          firstVisitedAt: new Date().toISOString(),
          timeSpent: 0,
          answerChangeCount: 0
        };
        const updated = updater(existing);
        return { ...current, [displayNumber]: updated };
      });
    },
    []
  );

  useEffect(() => {
    if (stage !== "exam" || !currentQuestion) {
      return;
    }
    updateResponse(currentDisplayNumber, (current) => ({
      ...current,
      visited: true,
      firstVisitedAt: current.firstVisitedAt ?? new Date().toISOString()
    }));
  }, [stage, currentQuestion?.displayNumber, updateResponse, currentDisplayNumber, currentQuestion]);

  useEffect(() => {
    if (stage !== "exam") {
      return;
    }
    if (!currentQuestionStartRef.current) {
      currentQuestionStartRef.current = Date.now();
    }
  }, [stage]);

  const handleSelectOption = (displayNumber: number, value: string | string[] | null) => {
    updateResponse(displayNumber, (current) => {
      const nextSelected = value;
      const changeCount = current.selected !== nextSelected ? current.answerChangeCount + 1 : current.answerChangeCount;
      return { ...current, selected: nextSelected, answerChangeCount: changeCount };
    });
  };

  const handleMarkForReview = (displayNumber: number, marked: boolean) => {
    updateResponse(displayNumber, (current) => ({ ...current, markedForReview: marked }));
  };

  const handleClearResponse = () => {
    updateResponse(currentDisplayNumber, (current) => ({
      ...current,
      selected: null,
      answerChangeCount: current.answerChangeCount + (current.selected ? 1 : 0)
    }));
  };

  const updateTimeSpent = useCallback(
    (displayNumber: number) => {
      if (!currentQuestionStartRef.current) {
        currentQuestionStartRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const elapsed = Math.max(0, Math.floor((now - currentQuestionStartRef.current) / 1000));
      if (elapsed > 0) {
        updateResponse(displayNumber, (current) => ({ ...current, timeSpent: current.timeSpent + elapsed }));
      }
      currentQuestionStartRef.current = now;
    },
    [updateResponse]
  );

  const moveToQuestion = (index: number) => {
    if (index < 0 || index >= questions.length) {
      return;
    }
    updateTimeSpent(currentDisplayNumber);
    setCurrentIndex(index);
    updateResponse(questions[index].displayNumber, (current) => ({
      ...current,
      visited: true,
      firstVisitedAt: current.firstVisitedAt ?? new Date().toISOString()
    }));
  };

  const handleSaveAndNext = async (markForReview: boolean) => {
    const existing = responses[currentDisplayNumber] ?? {
      selected: null,
      markedForReview: false,
      visited: true,
      firstVisitedAt: new Date().toISOString(),
      timeSpent: 0,
      answerChangeCount: 0
    };
    const updatedState = { ...existing, markedForReview: markForReview };
    handleMarkForReview(currentDisplayNumber, markForReview);
    void persistResponse(currentDisplayNumber, updatedState);
    moveToQuestion(currentIndex + 1);
  };

  const persistResponse = async (displayNumber: number, override?: ResponseState) => {
    const responseState = override ?? responses[displayNumber];
    if (!responseState) {
      return;
    }
    const payload = {
      displayNumber,
      selectedOption: serializeSelected(responseState.selected),
      markedForReview: responseState.markedForReview,
      timeSpent: responseState.timeSpent,
      firstVisitedAt: responseState.firstVisitedAt,
      answerChangeCount: responseState.answerChangeCount
    };
    try {
      await fetch("/api/exam/response", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      console.error("response save failed", error);
    }
  };

  const handleAutoSave = async () => {
    if (stage !== "exam") {
      return;
    }
    updateTimeSpent(currentDisplayNumber);
    const payload = buildResponsesPayload(responsesRef.current);
    if (!payload.length) {
      return;
    }
    try {
      await fetch("/api/exam/autosave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ responses: payload })
      });
    } catch (error) {
      console.error("autosave failed", error);
    }
  };

  const handleSubmit = async (mode: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    updateTimeSpent(currentDisplayNumber);
    stopTimer();
    violationRef.current?.stop();
    try {
      const payload = buildResponsesPayload(responsesRef.current);
      const response = await fetch("/api/exam/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionMode: mode,
          responses: payload
        })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error ?? "Submission failed.");
      }
      setSubmissionDetails(data.submissionDetails);
      setStage("submitted");
      setStatusMessage(null);
      clearExamStorage();
    } catch (error) {
      console.error("submit failed", error);
      setStatusMessage("Unable to submit the exam. Please notify the proctor.");
      setStage("submitted");
    } finally {
      setBusy(false);
    }
  };

  const startTimer = () => {
    if (!session || !exam) {
      return;
    }
    stopTimer();
    const totalSeconds = exam.duration_minutes * 60;
    const startedAt = session.started_at ? new Date(session.started_at).getTime() : Date.now();
    const endTime = startedAt + totalSeconds * 1000;
    timerRef.current = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining === 0) {
        stopTimer();
        void handleSubmit("auto_time_up");
      }
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleRegister = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/exam/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: testId, ...registerForm })
      });
      const payload = await response.json();
      if (!response.ok) {
        const message =
          payload?.error ??
          payload?.message ??
          "Unable to register. Please verify the exam ID.";
        throw new Error(message);
      }
      if (payload.status === "completed") {
        setStudent(payload.student);
        setExam(payload.exam);
        setStage("completed");
        return;
      }
      setStudent(payload.student);
      setExam(payload.exam);
      setSession(payload.session);
      setStage("instructions");
    } catch (error) {
      console.error("register failed", error);
      setStatusMessage(error instanceof Error ? error.message : "Unable to register.");
    } finally {
      setBusy(false);
    }
  };

  const handleBeginExam = async () => {
    if (!instructionAgreed || !instructionReady) {
      return;
    }
    const confirmed = window.confirm(
      "Once you click OK: Your exam timer starts immediately. You cannot go back to instructions. You cannot pause the exam. Are you ready?"
    );
    if (!confirmed) {
      return;
    }
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen may be blocked; continue anyway.
    }
    setBusy(true);
    try {
      const response = await fetch("/api/exam/start", { method: "POST" });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to start exam.");
      }
      setSession(payload.session);
      setExam(payload.exam);
      setQuestions(payload.questions);
      setResponses(buildResponseState(payload.questions, []).responses);
      setCurrentIndex(0);
      setRemainingSeconds(calculateRemainingSeconds(payload.session, payload.exam));
      setStage("exam");
    } catch (error) {
      console.error("start exam failed", error);
      setStatusMessage(error instanceof Error ? error.message : "Unable to start exam.");
    } finally {
      setBusy(false);
    }
  };

  const handleFeedbackSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!feedback.difficulty || !feedback.ui || !feedback.calculator || !feedback.overall || !feedback.recommend) {
      setStatusMessage("Please rate every field before submitting.");
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/exam/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          difficultyRating: feedback.difficulty,
          uiRating: feedback.ui,
          calculatorRating: feedback.calculator,
          overallRating: feedback.overall,
          wouldRecommend: feedback.recommend,
          issues: feedback.issues,
          suggestions: feedback.suggestions,
          positiveFeedback: ""
        })
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to submit feedback.");
      }
      setStage("done");
      clearExamStorage();
    } catch (error) {
      console.error("feedback failed", error);
      setStatusMessage(error instanceof Error ? error.message : "Unable to submit feedback.");
    } finally {
      setBusy(false);
    }
  };

  const ratingButtons = (value: number, onChange: (rating: number) => void) => (
    <div className="rating-row">
      {[1, 2, 3, 4, 5].map((rating) => (
        <button
          key={rating}
          type="button"
          className={`rating-pill ${value === rating ? "active" : ""}`}
          onClick={() => onChange(rating)}
        >
          {rating}
        </button>
      ))}
    </div>
  );

  const renderRegister = () => (
    <section className="panel exam-gate-panel">
      <div className="panel-heading compact-heading">
        <div>
          <h2>Exam Registration</h2>
          <p>Fill the required fields before accessing the exam. All fields are mandatory.</p>
        </div>
      </div>
      <form className="stack-form" onSubmit={handleRegister}>
        <label>
          Full Name
          <input value={registerForm.fullName} onChange={(event) => setRegisterForm((current) => ({ ...current, fullName: event.target.value }))} required />
        </label>
        <label>
          University Roll Number
          <input value={registerForm.rollNumber} onChange={(event) => setRegisterForm((current) => ({ ...current, rollNumber: event.target.value }))} required />
        </label>
        <label>
          Email Address
          <input type="email" value={registerForm.email} onChange={(event) => setRegisterForm((current) => ({ ...current, email: event.target.value }))} required />
        </label>
        <label>
          Branch / Department
          <input value={registerForm.branch} onChange={(event) => setRegisterForm((current) => ({ ...current, branch: event.target.value }))} required />
        </label>
        <label>
          Section
          <input value={registerForm.section} onChange={(event) => setRegisterForm((current) => ({ ...current, section: event.target.value }))} required />
        </label>
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Registering..." : "Continue to Instructions"}
        </button>
      </form>
    </section>
  );

  const renderCompleted = () => (
    <section className="panel exam-gate-panel">
      <div className="panel-heading compact-heading">
        <div>
          <h2>Exam Already Completed</h2>
          <p>You have already completed this exam. Re-entry is not permitted. Contact the administrator for queries.</p>
        </div>
      </div>
      {student ? (
        <div className="feature-card compact-stack">
          <strong>{student.name}</strong>
          <p>Roll No: {student.roll_number}</p>
          <p>Email: {student.email}</p>
        </div>
      ) : null}
    </section>
  );

  const renderInstructions = () => {
    if (!exam) {
      return null;
    }
    return (
      <section className="panel exam-gate-panel instruction-shell">
        <div className="panel-heading compact-heading">
          <div>
            <h2>GATE-Style Examination Instructions</h2>
            <p>Please read the complete instructions carefully before starting the exam.</p>
          </div>
        </div>
        <div className="instruction-scroll">
          <div className="instruction-section">
            <h3>Section 1 - Examination Details</h3>
            <div className="instruction-cards">
              <div className="instruction-card">
                <strong>Total Questions</strong>
                <span>{exam.total_questions}</span>
              </div>
              <div className="instruction-card">
                <strong>Total Marks</strong>
                <span>{exam.total_marks}</span>
              </div>
              <div className="instruction-card">
                <strong>Duration</strong>
                <span>{exam.duration_minutes} minutes</span>
              </div>
              <div className="instruction-card">
                <strong>Total Sections</strong>
                <span>1</span>
              </div>
            </div>
          </div>

          <div className="instruction-section">
            <h3>Section 2 - Marking Scheme</h3>
            <div className="marking-table">
              <div className="marking-row marking-head">
                <span>Type</span>
                <span>Marks</span>
              </div>
              <div className="marking-row marking-positive">
                <span>MCQ (1 mark) Correct</span>
                <span>+1</span>
              </div>
              <div className="marking-row marking-negative">
                <span>MCQ (1 mark) Wrong</span>
                <span>-1/3</span>
              </div>
              <div className="marking-row marking-positive">
                <span>MCQ (2 marks) Correct</span>
                <span>+2</span>
              </div>
              <div className="marking-row marking-negative">
                <span>MCQ (2 marks) Wrong</span>
                <span>-2/3</span>
              </div>
              <div className="marking-row marking-neutral">
                <span>MSQ / NAT Wrong</span>
                <span>0</span>
              </div>
              <div className="marking-row marking-neutral">
                <span>Unattempted</span>
                <span>0</span>
              </div>
            </div>
          </div>

          <div className="instruction-section">
            <h3>Section 3 - Navigation and Answering</h3>
            <div className="palette-legend">
              <span><span className="legend-square neutral" /> Not Visited</span>
              <span><span className="legend-square green" /> Answered</span>
              <span><span className="legend-square orange" /> Marked for Review</span>
              <span><span className="legend-square red" /> Not Answered</span>
              <span><span className="legend-square purple" /> Answered and Marked</span>
            </div>
            <div className="instruction-grid">
              <div className="instruction-card">
                <strong>SAVE and NEXT</strong>
                <p>Saves the current answer and moves to the next question.</p>
              </div>
              <div className="instruction-card">
                <strong>CLEAR RESPONSE</strong>
                <p>Clears the selected answer for the current question.</p>
              </div>
              <div className="instruction-card">
                <strong>MARK FOR REVIEW and NEXT</strong>
                <p>Flags the question to revisit later and moves forward.</p>
              </div>
              <div className="instruction-card">
                <strong>SUBMIT</strong>
                <p>Submits the exam after confirmation.</p>
              </div>
            </div>
            <ol className="plain-list">
              <li>Click on an option (A, B, C, D) to select your answer.</li>
              <li>Click SAVE and NEXT to confirm the answer.</li>
              <li>You can change answers any time before final submission.</li>
              <li>Use the question palette to jump directly to any question.</li>
            </ol>
          </div>

          <div className="instruction-section">
            <h3>Section 4 - Calculator Usage</h3>
            <p>A scientific calculator is available from the calculator icon in the exam header. Click the icon to open or hide it. Keyboard input is disabled. Use mouse clicks only.</p>
            <div className="instruction-warning">
              <strong>Calculator Limitations</strong>
              <ul className="plain-list">
                <li>Factorial output is precise up to 14 digits.</li>
                <li>Logarithm functions output is precise up to 5 digits.</li>
                <li>Hyperbolic functions output is precise up to 5 digits.</li>
                <li>Modulus is not precise for numbers with 15 or more digits.</li>
                <li>Supported range: 10^-323 to 10^308.</li>
              </ul>
            </div>
            <p>Tips: Use parentheses for complex expressions, toggle DEG or RAD for trigonometry, ANS recalls last result, memory keys MC, MR, M+, M- are available.</p>
          </div>

          <div className="instruction-section">
            <h3>Section 5 - Examination Rules (Do Not)</h3>
            <div className="rules-grid">
              {[
                "Do not minimize the exam window.",
                "Do not switch tabs or applications.",
                "Do not exit fullscreen mode.",
                "Do not use external calculators or resources.",
                "Do not take screenshots.",
                "Do not communicate with others during the exam.",
                "Do not refresh the page. Progress is auto-saved every 30 seconds."
              ].map((rule, index) => (
                <div className="rule-item" key={rule}>
                  <span className="rule-badge">{index + 1}</span>
                  <span>{rule}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="instruction-section">
            <h3>Section 6 - Two-Strike Violation System</h3>
            <div className="violation-flow">
              <div className="flow-step">
                <strong>Step 1 - First Violation Detected</strong>
                <p>If you minimize, switch tabs, or exit fullscreen, a 5 second countdown appears and the exam pauses.</p>
              </div>
              <div className="flow-step">
                <strong>Step 2 - Resume or Timeout</strong>
                <p>Option A: Click RESUME within 5 seconds to continue. Option B: If time expires, the exam is auto-submitted.</p>
              </div>
              <div className="flow-step">
                <strong>Step 3 - Second Violation</strong>
                <p>No warning is provided. The exam is auto-submitted immediately and no re-entry is allowed.</p>
              </div>
            </div>
          </div>

          <div className="instruction-section">
            <h3>Section 7 - Submission Process</h3>
            <p>Manual submission uses the SUBMIT button with confirmation. Automatic submission occurs when time reaches 00:00 or on violation timeout. After submission you cannot re-enter the exam.</p>
          </div>

          <div className="instruction-section">
            <h3>Section 8 - Post Submission</h3>
            <p>Results will not be displayed on screen. The college will publish results separately. A mandatory feedback form appears immediately after submission.</p>
          </div>

          <div className="instruction-section">
            <h3>Section 9 - Technical Support</h3>
            <ul className="plain-list">
              <li>Do not refresh the page. Auto-save runs every 30 seconds.</li>
              <li>Use Chrome, Firefox, or Edge with JavaScript enabled.</li>
              <li>Keep a stable internet connection and adequate screen resolution.</li>
            </ul>
          </div>

          <div className="instruction-section">
            <h3>Section 10 - Final Reminders</h3>
            <div className="reminder-grid">
              {[
                "Close all other apps and tabs.",
                "Ensure device is charged or plugged in.",
                "Keep a stable internet connection.",
                "Keep your student ID ready.",
                "No mobile phones during the exam.",
                "Read questions carefully.",
                "Manage time wisely.",
                "Stay calm and focused."
              ].map((item) => (
                <div className="reminder-item" key={item}>
                  <span className="reminder-check" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="instruction-footer">
          <label className={`instruction-checkbox ${!instructionReady ? "disabled" : ""}`}>
            <input
              type="checkbox"
              checked={instructionAgreed}
              onChange={(event) => setInstructionAgreed(event.target.checked)}
              disabled={!instructionReady}
            />
            I have read and understood all instructions above. I agree to follow all examination rules and regulations.
          </label>
          <div className="instruction-actions">
            {!instructionReady ? <span className="muted">Please read for {instructionDelay} seconds before continuing.</span> : null}
            <button className="primary-button" type="button" disabled={!instructionAgreed || !instructionReady || busy} onClick={handleBeginExam}>
              {busy ? "Starting..." : "I AM READY TO BEGIN"}
            </button>
          </div>
        </div>
      </section>
    );
  };

  const renderExam = () => {
    if (!exam || !student) {
      return null;
    }
    return (
      <section className="exam-gate">
          <div className="exam-topbar">
          <div>
            <strong>Student Name:</strong> {student.name} | <strong>Roll No:</strong> {student.roll_number}
          </div>
          <div className="topbar-actions">
            <div className="timer-chip">
              Time Remaining: {formatDuration(remainingSeconds ?? exam.duration_minutes * 60)}
            </div>
            {exam.calculator_enabled ? (
              <button
                className="calculator-toggle"
                type="button"
                onClick={() => setCalculatorOpen((current) => !current)}
              >
                <span className="calc-icon" aria-hidden="true" />
                <span>{calculatorOpen ? "Hide Calculator" : "Calculator"}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="exam-layout gate-layout">
          <aside className="exam-panel gate-panel">
            <div className="panel-heading compact-heading">
              <div>
                <h3>Question Palette</h3>
                <p>Click a number to jump to a question.</p>
              </div>
            </div>
            <div className="palette-grid">
              {questions.map((question, index) => {
                const state = responses[question.displayNumber];
                const answered = Boolean(state?.selected && serializeSelected(state.selected));
                const visited = Boolean(state?.visited);
                const marked = Boolean(state?.markedForReview);
                const statusClass = answered && marked
                  ? "palette-answered-marked"
                  : answered
                  ? "palette-answered"
                  : marked
                  ? "palette-marked"
                  : visited
                  ? "palette-not-answered"
                  : "palette-not-visited";
                const isCurrent = index === currentIndex ? "current" : "";
                return (
                  <button
                    key={question.id}
                    className={`palette-button ${statusClass} ${isCurrent}`}
                    type="button"
                    onClick={() => moveToQuestion(index)}
                  >
                    {question.displayNumber}
                  </button>
                );
              })}
            </div>
            <div className="legend gate-legend">
              <span><span className="legend-box neutral" /> Not Visited</span>
              <span><span className="legend-box green" /> Answered</span>
              <span><span className="legend-box orange" /> Marked</span>
              <span><span className="legend-box red" /> Not Answered</span>
              <span><span className="legend-box purple" /> Answered and Marked</span>
            </div>
          </aside>

          <main className="exam-panel gate-panel question-panel">
            <div className="panel-heading compact-heading">
              <div>
                <h3>Question {currentQuestion?.displayNumber}</h3>
                <p>{currentQuestion?.subject ?? "General"} {currentQuestion?.topic ? `| ${currentQuestion?.topic}` : ""}</p>
              </div>
              <div className="chip-list">
                <span className="chip">{currentQuestion?.question_type?.toUpperCase()}</span>
                <span className="chip">Marks: {currentQuestion?.marks}</span>
              </div>
            </div>
            {currentQuestion?.image_url ? (
              <div className="question-image">
                <img src={currentQuestion.image_url} alt="Question visual" />
              </div>
            ) : null}
            <div className="question-prompt exam-no-select">{currentQuestion?.question_text}</div>
            <div className="response-form">
              {renderOptions(currentQuestion, responses[currentDisplayNumber]?.selected ?? null, (value) => handleSelectOption(currentDisplayNumber, value))}
            </div>
          </main>
        </div>

        {exam.calculator_enabled && calculatorOpen ? (
          <div className="gate-calculator open">
            <div className="calc-header">
              <span>Scientific Calculator</span>
              <div className="calc-header-actions">
                <button type="button" onClick={() => setCalculatorInfoOpen(true)}>Info</button>
                <button type="button" onClick={() => setCalculatorOpen(false)}>Close</button>
              </div>
            </div>
            <div className="calc-body">
              <input
                className="calc-display"
                value={calculatorDisplay}
                readOnly
                onKeyDown={(event) => event.preventDefault()}
                onKeyPress={(event) => event.preventDefault()}
                onPaste={(event) => event.preventDefault()}
              />
              <div className="calc-grid gate-calc-grid">
                {renderCalcButton("MC", () => calculatorRef.current?.memoryClear())}
                {renderCalcButton("MR", () => calculatorRef.current?.memoryRecall())}
                {renderCalcButton("M+", () => calculatorRef.current?.memoryAdd())}
                {renderCalcButton("M-", () => calculatorRef.current?.memorySubtract())}
                {renderCalcButton("C", () => calculatorRef.current?.clear(), "danger")}
                {renderCalcButton("DEL", () => calculatorRef.current?.deleteLast(), "danger")}

                {renderCalcButton("sin", () => calculatorRef.current?.applyTrig(Math.sin))}
                {renderCalcButton("cos", () => calculatorRef.current?.applyTrig(Math.cos))}
                {renderCalcButton("tan", () => calculatorRef.current?.applyTrig(Math.tan))}
                {renderCalcButton("log", () => calculatorRef.current?.applyLog10())}
                {renderCalcButton("ln", () => calculatorRef.current?.applyLn())}
                {renderCalcButton("√", () => calculatorRef.current?.applySqrt())}

                {renderCalcButton("sinh", () => calculatorRef.current?.applyUnary((value) => Math.sinh(value), 5))}
                {renderCalcButton("cosh", () => calculatorRef.current?.applyUnary((value) => Math.cosh(value), 5))}
                {renderCalcButton("tanh", () => calculatorRef.current?.applyUnary((value) => Math.tanh(value), 5))}
                {renderCalcButton("exp", () => calculatorRef.current?.applyExp())}
                {renderCalcButton("xʸ", () => calculatorRef.current?.setOperation("pow"))}
                {renderCalcButton("x²", () => calculatorRef.current?.applySquare())}

                {renderCalcButton("7", () => calculatorRef.current?.inputDigit("7"))}
                {renderCalcButton("8", () => calculatorRef.current?.inputDigit("8"))}
                {renderCalcButton("9", () => calculatorRef.current?.inputDigit("9"))}
                {renderCalcButton("÷", () => calculatorRef.current?.setOperation("/"))}
                {renderCalcButton("MOD", () => calculatorRef.current?.applyMod())}
                {renderCalcButton("π", () => calculatorRef.current?.applyPi())}

                {renderCalcButton("4", () => calculatorRef.current?.inputDigit("4"))}
                {renderCalcButton("5", () => calculatorRef.current?.inputDigit("5"))}
                {renderCalcButton("6", () => calculatorRef.current?.inputDigit("6"))}
                {renderCalcButton("×", () => calculatorRef.current?.setOperation("*"))}
                {renderCalcButton("(", () => calculatorRef.current?.inputDigit("("))}
                {renderCalcButton(")", () => calculatorRef.current?.inputDigit(")"))}

                {renderCalcButton("1", () => calculatorRef.current?.inputDigit("1"))}
                {renderCalcButton("2", () => calculatorRef.current?.inputDigit("2"))}
                {renderCalcButton("3", () => calculatorRef.current?.inputDigit("3"))}
                {renderCalcButton("−", () => calculatorRef.current?.setOperation("-"))}
                {renderCalcButton("n!", () => calculatorRef.current?.applyFactorial())}
                {renderCalcButton(calculatorMode, () => calculatorRef.current?.toggleAngleMode())}

                {renderCalcButton("0", () => calculatorRef.current?.inputDigit("0"))}
                {renderCalcButton(".", () => calculatorRef.current?.inputDot())}
                {renderCalcButton("=", () => calculatorRef.current?.calculate(), "accent", 2)}
                {renderCalcButton("+", () => calculatorRef.current?.setOperation("+"))}
                {renderCalcButton("ANS", () => calculatorRef.current?.applyAns())}
                {renderCalcButton("e", () => calculatorRef.current?.applyE())}
              </div>
            </div>
          </div>
        ) : null}

        <div className="exam-actions-bar">
          <div className="nav-left">
            <button className="nav-button secondary-button" type="button" onClick={() => moveToQuestion(currentIndex - 1)}>
              Previous
            </button>
          </div>
          <div className="nav-center">
            <button className="nav-button warning-button" type="button" onClick={() => handleSaveAndNext(true)}>
              Mark for Review and Next
            </button>
            <button className="nav-button danger-button" type="button" onClick={handleClearResponse}>
              Clear Response
            </button>
          </div>
          <div className="nav-right">
            <button className="nav-button primary-button" type="button" onClick={() => handleSaveAndNext(false)}>
              Save and Next
            </button>
            <button className="nav-button success-button" type="button" onClick={() => void handleSubmit("manual")}>
              Submit
            </button>
          </div>
        </div>
      </section>
    );
  };

  const renderSubmitted = () => (
    <section className="panel exam-gate-panel">
      <div className="submission-card">
        <div className="submission-check" />
        <h2>Exam Submitted Successfully</h2>
        {submissionDetails ? (
          <div className="submission-details">
            <p><strong>Name:</strong> {submissionDetails.studentName}</p>
            <p><strong>Roll Number:</strong> {submissionDetails.rollNumber}</p>
            <p><strong>Exam:</strong> {submissionDetails.examTitle}</p>
            <p><strong>Submission Time:</strong> {new Date(submissionDetails.submittedAt).toLocaleString("en-IN")}</p>
            <p className="highlight-email"><strong>Email:</strong> {submissionDetails.email}</p>
          </div>
        ) : null}
        <div className="submission-info">
          <p>Results will not be displayed here for security reasons. The college will publish results separately.</p>
          <div className="timeline">
            <div className="timeline-item"><span>Just Now</span><strong>Exam Submitted</strong></div>
            <div className="timeline-item"><span>Next 5 minutes</span><strong>Complete Feedback</strong></div>
            <div className="timeline-item"><span>Next</span><strong>College Result Publication</strong></div>
          </div>
          <p className="warning-text">You cannot re-enter this exam. Your session is permanently closed.</p>
        </div>
        <button className="primary-button" type="button" onClick={() => setStage("feedback")}>
          Continue to Feedback Form
        </button>
      </div>
    </section>
  );

  const renderFeedback = () => (
    <section className="panel exam-gate-panel">
      <div className="panel-heading compact-heading">
        <div>
          <h2>Mandatory Feedback Form</h2>
          <p>Please complete this form before exiting. All ratings are required.</p>
        </div>
      </div>
      <form className="stack-form" onSubmit={handleFeedbackSubmit}>
        <div className="rating-field">
          <strong>Exam difficulty (1-5)</strong>
          {ratingButtons(feedback.difficulty, (value) => setFeedback((current) => ({ ...current, difficulty: value })))}
        </div>
        <div className="rating-field">
          <strong>UI/UX experience (1-5)</strong>
          {ratingButtons(feedback.ui, (value) => setFeedback((current) => ({ ...current, ui: value })))}
        </div>
        <div className="rating-field">
          <strong>Calculator functionality (1-5)</strong>
          {ratingButtons(feedback.calculator, (value) => setFeedback((current) => ({ ...current, calculator: value })))}
        </div>
        <div className="rating-field">
          <strong>Overall experience (1-5)</strong>
          {ratingButtons(feedback.overall, (value) => setFeedback((current) => ({ ...current, overall: value })))}
        </div>
        <div className="rating-field">
          <strong>Would you recommend this exam? (1-5)</strong>
          {ratingButtons(feedback.recommend, (value) => setFeedback((current) => ({ ...current, recommend: value })))}
        </div>
        <label>
          Technical Issues Faced
          <textarea rows={3} value={feedback.issues} onChange={(event) => setFeedback((current) => ({ ...current, issues: event.target.value }))} />
        </label>
        <label>
          Suggestions for Improvement
          <textarea rows={3} value={feedback.suggestions} onChange={(event) => setFeedback((current) => ({ ...current, suggestions: event.target.value }))} />
        </label>
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Submitting..." : "Submit Feedback"}
        </button>
      </form>
    </section>
  );

  const renderDone = () => (
    <section className="panel exam-gate-panel">
      <div className="panel-heading compact-heading">
        <div>
          <h2>Thank You</h2>
          <p>Your feedback has been submitted successfully. You may now close this window.</p>
        </div>
      </div>
    </section>
  );

  const shellClass = `exam-shell gate-shell${stage === "exam" && calculatorOpen ? " calc-open" : ""}`;

  return (
    <div className={shellClass}>
      {toast ? <div className="toast">{toast}</div> : null}
      {statusMessage ? <div className="alert-banner alert-error">{statusMessage}</div> : null}
      {stage === "loading" ? <div className="panel exam-gate-panel">Loading exam session...</div> : null}
      {stage === "register" ? renderRegister() : null}
      {stage === "instructions" ? renderInstructions() : null}
      {stage === "exam" ? renderExam() : null}
      {stage === "submitted" ? renderSubmitted() : null}
      {stage === "feedback" ? renderFeedback() : null}
      {stage === "done" ? renderDone() : null}
      {stage === "completed" ? renderCompleted() : null}

      {warning.active ? (
        <div className="violation-overlay">
          <div className="violation-card">
            <div className="violation-icon">!</div>
            <h2>Security Violation Detected</h2>
            <p>You attempted to leave the exam window. This is your only warning.</p>
            <div className="violation-countdown">{warning.seconds}</div>
            <p>seconds remaining to resume</p>
            <button type="button" className="primary-button" onClick={() => violationRef.current?.resumeExam()}>
              Resume Exam Now
            </button>
            <div className="violation-footer">
              Final warning: any further violation will result in immediate automatic submission.
            </div>
          </div>
        </div>
      ) : null}

      {calculatorInfoOpen ? (
        <div className="modal-overlay">
          <div className="modal-card">
            <h3>Calculator Usage Notes</h3>
            <div className="modal-section">
              <strong>Limitations</strong>
              <ul className="plain-list">
                <li>Keyboard input is disabled. Use mouse clicks only.</li>
                <li>Factorial is precise up to 14 digits.</li>
                <li>Logarithms are precise up to 5 digits.</li>
                <li>Hyperbolic functions are precise up to 5 digits.</li>
                <li>Modulus is not precise for numbers with 15+ digits.</li>
                <li>Supported range: 10^-323 to 10^308.</li>
              </ul>
            </div>
            <div className="modal-section">
              <strong>Tips</strong>
              <ul className="plain-list">
                <li>Use parentheses for complex expressions.</li>
                <li>Toggle DEG or RAD for trigonometry.</li>
                <li>ANS recalls the last result.</li>
                <li>Memory keys: MC, MR, M+, M-.</li>
              </ul>
            </div>
            <button type="button" className="primary-button" onClick={() => setCalculatorInfoOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function buildResponseState(questions: ExamQuestion[], responseRows: Array<{
  question_id: number;
  selected_option: string | null;
  marked_for_review: boolean;
  time_spent: number;
  first_visited_at: string | null;
  answer_change_count: number;
}>) {
  const map = new Map(questions.map((question) => [question.id, question.displayNumber]));
  const responses: Record<number, ResponseState> = {};
  for (const response of responseRows) {
    const displayNumber = map.get(response.question_id);
    if (!displayNumber) {
      continue;
    }
    responses[displayNumber] = {
      selected: parseSelected(response.selected_option),
      markedForReview: response.marked_for_review,
      visited: true,
      firstVisitedAt: response.first_visited_at ?? null,
      timeSpent: response.time_spent ?? 0,
      answerChangeCount: response.answer_change_count ?? 0
    };
  }
  for (const question of questions) {
    if (!responses[question.displayNumber]) {
      responses[question.displayNumber] = {
        selected: null,
        markedForReview: false,
        visited: false,
        firstVisitedAt: null,
        timeSpent: 0,
        answerChangeCount: 0
      };
    }
  }
  return { responses };
}

function serializeSelected(value: string | string[] | null) {
  if (!value) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.join(",");
  }
  return value;
}

function parseSelected(value: string | null) {
  if (!value) {
    return null;
  }
  if (value.includes(",")) {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return value;
}

function buildResponsesPayload(responses: Record<number, ResponseState>) {
  return Object.entries(responses).map(([displayNumber, state]) => ({
    displayNumber: Number(displayNumber),
    selectedOption: serializeSelected(state.selected),
    markedForReview: state.markedForReview,
    timeSpent: state.timeSpent,
    firstVisitedAt: state.firstVisitedAt,
    answerChangeCount: state.answerChangeCount
  }));
}

function calculateRemainingSeconds(session: ExamSession, exam: ExamConfig) {
  const totalSeconds = exam.duration_minutes * 60;
  if (!session.started_at) {
    return totalSeconds;
  }
  const elapsed = Math.max(0, Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000));
  return Math.max(0, totalSeconds - elapsed);
}

function renderOptions(question: ExamQuestion | undefined, selected: string | string[] | null, onChange: (value: string | string[] | null) => void) {
  if (!question) {
    return null;
  }
  if (question.question_type === "numerical") {
    return (
      <label>
        Numeric Answer
        <input
          inputMode="decimal"
          value={typeof selected === "string" ? selected : ""}
          onChange={(event) => onChange(event.target.value || null)}
        />
      </label>
    );
  }

  const options = [
    { key: "A", value: question.option_a },
    { key: "B", value: question.option_b },
    { key: "C", value: question.option_c },
    { key: "D", value: question.option_d }
  ].filter((option) => option.value);

  if (question.question_type === "msq") {
    const selectedArray = Array.isArray(selected) ? selected : selected ? [selected] : [];
    return (
      <>
        {options.map((option) => (
          <label className="option-row" key={`${question.id}-${option.key}`}>
            <input
              type="checkbox"
              checked={selectedArray.includes(option.key)}
              onChange={() => {
                const next = selectedArray.includes(option.key)
                  ? selectedArray.filter((item) => item !== option.key)
                  : [...selectedArray, option.key].sort();
                onChange(next.length ? next : null);
              }}
            />
            <span><strong>{option.key}.</strong> {option.value}</span>
          </label>
        ))}
      </>
    );
  }

  return (
    <>
      {options.map((option) => (
        <label className="option-row" key={`${question.id}-${option.key}`}>
          <input
            type="radio"
            name={`question-${question.id}`}
            checked={selected === option.key}
            onChange={() => onChange(option.key)}
          />
          <span><strong>{option.key}.</strong> {option.value}</span>
        </label>
      ))}
    </>
  );
}

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function clearExamStorage() {
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
  } catch {
    // ignore
  }
}

function renderCalcButton(label: string, onClick: () => void, variant: "default" | "danger" | "accent" = "default", span = 1) {
  return (
    <button
      key={`${label}-${variant}`}
      type="button"
      className={`calc-key ${variant}`}
      style={{ gridColumn: span > 1 ? `span ${span}` : undefined }}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
