import test from "node:test";
import assert from "node:assert/strict";
import {
  getNextDifficulty,
  buildNextQuestionMessages,
  buildReportInsights,
  sanitizeQuestionForClient,
} from "../utils/interviewEvaluation.js";

test("getNextDifficulty handles decimal scores consistently within 1-5", () => {
  assert.equal(getNextDifficulty(2, 8.0), 3);
  assert.equal(getNextDifficulty(2, 7.95), 3); // rounds to 8.0
  assert.equal(getNextDifficulty(2, 7.94), 2); // rounds to 7.9 -> unchanged
  assert.equal(getNextDifficulty(5, 9.5), 5); // capped at 5

  assert.equal(getNextDifficulty(3, 4.0), 2);
  assert.equal(getNextDifficulty(3, 4.04), 2); // rounds to 4.0
  assert.equal(getNextDifficulty(3, 4.06), 3); // rounds to 4.1 -> unchanged
  assert.equal(getNextDifficulty(1, 1.5), 1); // floored at 1
});

test("buildNextQuestionMessages includes resume, history, weak/strength points, and anti-repeat instructions", () => {
  const msgs = buildNextQuestionMessages({
    interview: {
      role: "Backend Engineer",
      experience: "2 years",
      resumeText: "Built Node.js REST APIs with MongoDB indexing and Redis caching.",
      topicMap: { backend: ["Node.js", "Express"], databases: ["MongoDB", "Redis"] },
      coveredTopics: ["intro", "Node.js"],
      questions: [
        {
          question: "How does the Node.js event loop handle async I/O?",
          topic: "Node.js",
          score: 3.5,
        },
      ],
    },
    lastEvaluation: {
      missingPoints: ["libuv thread pool offloading", "callback queue phases"],
      strengths: ["Mentioned single-threaded execution"],
    },
    evaluationContext: "The candidate scored 3.5/10.",
    nextType: "technical",
    newDifficulty: 1,
    randomSeed: 0.42,
  });

  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /Redis caching/);
  assert.match(msgs[0].content, /How does the Node\.js event loop handle async I\/O\?/);
  assert.match(msgs[0].content, /libuv thread pool offloading/);
  assert.match(msgs[0].content, /Mentioned single-threaded execution/);
  assert.match(msgs[0].content, /whyThisQuestion/);
  assert.match(msgs[0].content, /expectedKeyPoints/);
});

test("sanitizeQuestionForClient keeps whyThisQuestion while removing expectedKeyPoints", () => {
  const clean = sanitizeQuestionForClient({
    question: "How would you design a cache invalidation strategy in Redis?",
    topic: "Redis",
    whyThisQuestion: "Exploring your Redis experience from your resume after async I/O.",
    expectedKeyPoints: ["TTL expiration", "Write-through vs write-behind", "Eviction policy"],
    difficultyLevel: 3,
    timeLimit: 120,
  });

  assert.equal(
    clean.whyThisQuestion,
    "Exploring your Redis experience from your resume after async I/O.",
  );
  assert.equal("expectedKeyPoints" in clean, false);
});

test("buildReportInsights extracts weakTopics and actionable practiceNext", () => {
  const insights = buildReportInsights({
    topicMap: {
      databases: ["MongoDB", "Redis"],
      backend: ["Node.js", "REST APIs"],
    },
    coveredTopics: ["intro", "Node.js"],
    questions: [
      {
        question: "Explain MongoDB indexing trade-offs.",
        topic: "MongoDB",
        score: 3.2,
        correctness: 2,
        communication: 6,
        assertiveness: 7,
        missingPoints: ["B-tree index write overhead", "Compound index key order"],
      },
      {
        question: "How do Express middlewares chain requests?",
        topic: "Express",
        score: 8.8,
        correctness: 9,
        communication: 9,
        assertiveness: 8,
        missingPoints: [],
      },
    ],
  });

  assert.ok(insights.weakTopics.includes("MongoDB"));
  assert.equal(insights.weakTopics.includes("Express"), false);
  assert.ok(
    insights.practiceNext.some((p) => p.includes("B-tree index write overhead")),
  );
  assert.ok(
    insights.practiceNext.some((p) => p.includes("Redis")),
  );
});
