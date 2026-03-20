import { AcademicYear, Database, Question, ValidityPlan } from "@/lib/types";

export const YEAR_OPTIONS: AcademicYear[] = ["1st Year", "2nd Year", "3rd Year", "4th Year", "Passout"];

export const SUBJECT_LIBRARY = [
  "Full Syllabus GATE Mock Test",
  "Engineering Mathematics",
  "Discrete Mathematics",
  "General Aptitude",
  "Compiler Design",
  "Algorithms",
  "Data Structures",
  "Operating Systems",
  "Computer Networks",
  "DBMS",
  "Theory of Computation",
  "Computer Organization"
];

export const DEFAULT_VALIDITY_PLANS: ValidityPlan[] = [
  { id: "plan-1m", label: "1 Month", durationMonths: 1, price: 299 },
  { id: "plan-2m", label: "2 Months", durationMonths: 2, price: 499 },
  { id: "plan-3m", label: "3 Months", durationMonths: 3, price: 699 },
  { id: "plan-6m", label: "6 Months", durationMonths: 6, price: 1199 },
  { id: "plan-12m", label: "12 Months", durationMonths: 12, price: 1999 }
];

const TEMPLATE_BANK: Record<string, Question[]> = {
  "Full Syllabus GATE Mock Test": [
    {
      id: "gate-full-q1",
      type: "MCQ",
      prompt: "Which data structure is most suitable for breadth-first traversal of a graph?",
      options: ["Stack", "Queue", "Priority Queue", "Hash table"],
      answer: "B",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Data Structures"
    },
    {
      id: "gate-full-q2",
      type: "MSQ",
      prompt: "Which of the following subjects are standard parts of the GATE CSE syllabus?",
      options: ["Discrete Mathematics", "Compiler Design", "Operating Systems", "Organic Chemistry"],
      answer: ["A", "B", "C"],
      marks: 2,
      negativeMarks: 0,
      topic: "Syllabus Coverage"
    },
    {
      id: "gate-full-q3",
      type: "NAT",
      prompt: "A student answered 52 questions correctly in a full-length mock where each correct answer carried 1 mark. What is the score from correct answers alone?",
      answer: "52",
      marks: 1,
      negativeMarks: 0,
      topic: "General Aptitude"
    }
  ],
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
  Algorithms: [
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
  "Engineering Mathematics": [
    {
      id: "em-q1",
      type: "MCQ",
      prompt: "If A is a 3 x 3 matrix with rank 2, what is the dimension of its null space?",
      options: ["0", "1", "2", "3"],
      answer: "B",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Linear Algebra"
    },
    {
      id: "em-q2",
      type: "MSQ",
      prompt: "Which of the following are valid properties of eigenvalues?",
      options: ["Trace equals sum of eigenvalues", "Determinant equals product of eigenvalues", "Every matrix has distinct eigenvalues", "Upper triangular matrices have diagonal entries as eigenvalues"],
      answer: ["A", "B", "D"],
      marks: 2,
      negativeMarks: 0,
      topic: "Matrices"
    },
    {
      id: "em-q3",
      type: "NAT",
      prompt: "What is the value of the integral of 2x from 0 to 3?",
      answer: "9",
      marks: 1,
      negativeMarks: 0,
      topic: "Calculus"
    }
  ],
  "Discrete Mathematics": [
    {
      id: "dm-q1",
      type: "MCQ",
      prompt: "How many subsets does a set with 5 elements have?",
      options: ["5", "10", "25", "32"],
      answer: "D",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Sets"
    },
    {
      id: "dm-q2",
      type: "MSQ",
      prompt: "Which of the following are equivalence relation properties?",
      options: ["Reflexive", "Symmetric", "Transitive", "Injective"],
      answer: ["A", "B", "C"],
      marks: 2,
      negativeMarks: 0,
      topic: "Relations"
    },
    {
      id: "dm-q3",
      type: "NAT",
      prompt: "In a complete graph with 6 vertices, how many edges are present?",
      answer: "15",
      marks: 1,
      negativeMarks: 0,
      topic: "Graph Theory"
    }
  ],
  "General Aptitude": [
    {
      id: "ga-q1",
      type: "MCQ",
      prompt: "Choose the correct synonym of the word 'brief'.",
      options: ["Lengthy", "Concise", "Indirect", "Distant"],
      answer: "B",
      marks: 1,
      negativeMarks: 0.33,
      topic: "Verbal Ability"
    },
    {
      id: "ga-q2",
      type: "MSQ",
      prompt: "Which of the following are prime numbers?",
      options: ["2", "3", "4", "5"],
      answer: ["A", "B", "D"],
      marks: 1,
      negativeMarks: 0,
      topic: "Numerical Ability"
    },
    {
      id: "ga-q3",
      type: "NAT",
      prompt: "If a train travels 240 km in 4 hours, what is its average speed in km/h?",
      answer: "60",
      marks: 1,
      negativeMarks: 0,
      topic: "Quantitative Aptitude"
    }
  ]
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function cloneTemplateQuestions(subject: string): Question[] {
  const selected = TEMPLATE_BANK[subject] ?? TEMPLATE_BANK["Compiler Design"];
  return clone(selected).map((question, index) => ({
    ...question,
    id: `${subject.toLowerCase().replace(/\s+/g, "-")}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`
  }));
}

export const seedDatabase: Database = {
  subjects: SUBJECT_LIBRARY,
  tests: [],
  attempts: [],
  examRegistrations: [],
  examSessions: [],
  examViolations: [],
  examFeedback: [],
  liveExamSessions: [],
  feedbackEntries: [],
  users: [],
  sessions: [],
  testSeries: [],
  coupons: [],
  purchases: [],
  enrollments: [],
  referralLedger: [],
  contributorListings: []
};
