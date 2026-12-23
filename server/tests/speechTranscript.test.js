import test from "node:test";
import assert from "node:assert/strict";
import {
  createSpeechController,
  mergeSpeechChunk,
} from "../../client/src/utils/speechTranscript.js";

function makeMockSpeechRecognitionClass() {
  const instances = [];

  class MockSpeechRecognition {
    constructor() {
      this.lang = "";
      this.continuous = false;
      this.interimResults = false;
      this.startCalls = 0;
      this.stopCalls = 0;
      this.abortCalls = 0;
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      instances.push(this);
    }

    start() {
      this.startCalls++;
      if (this.onstart) this.onstart();
    }

    stop() {
      this.stopCalls++;
    }

    abort() {
      this.abortCalls++;
    }

    emitResult(resultIndex, results) {
      if (this.onresult) {
        this.onresult({ resultIndex, results });
      }
    }

    emitEnd() {
      if (this.onend) this.onend();
    }
  }

  return { MockSpeechRecognition, instances };
}

test("createSpeechController handles several interim events followed by final without duplicating phrases", () => {
  const { MockSpeechRecognition, instances } = makeMockSpeechRecognitionClass();
  let currentAnswer = "Intro:";

  const controller = createSpeechController({
    SpeechRecognitionCtor: MockSpeechRecognition,
    getInitialBaseText: () => currentAnswer,
    onTranscriptChange: (next) => {
      currentAnswer = next;
    },
  });

  controller.start();
  assert.equal(instances.length, 1);
  const rec = instances[0];

  // Clicking mic / calling start twice must NOT start a second session
  const secondStart = controller.start();
  assert.equal(secondStart, false);
  assert.equal(rec.startCalls, 1);

  // Phrase 1: several interim updates -> interim is replaced, never appended
  rec.emitResult(0, [{ isFinal: false, 0: { transcript: "The" } }]);
  assert.equal(currentAnswer, "Intro: The");

  rec.emitResult(0, [{ isFinal: false, 0: { transcript: "The chall" } }]);
  assert.equal(currentAnswer, "Intro: The chall");

  rec.emitResult(0, [{ isFinal: false, 0: { transcript: "The challenges" } }]);
  assert.equal(currentAnswer, "Intro: The challenges");

  // Phrase 1 finalized
  rec.emitResult(0, [{ isFinal: true, 0: { transcript: "The challenges" } }]);
  assert.equal(currentAnswer, "Intro: The challenges");

  // Phrase 2 starts at resultIndex 1 with interim updates
  rec.emitResult(1, [
    { isFinal: true, 0: { transcript: "The challenges" } },
    { isFinal: false, 0: { transcript: "I fac" } },
  ]);
  assert.equal(currentAnswer, "Intro: The challenges I fac");

  rec.emitResult(1, [
    { isFinal: true, 0: { transcript: "The challenges" } },
    { isFinal: true, 0: { transcript: "I faced during the interview" } },
  ]);
  assert.equal(currentAnswer, "Intro: The challenges I faced during the interview");

  // Simulate onend auto-restart while user is still recording: earlier text preserved and not duplicated
  rec.emitEnd();
  assert.equal(rec.startCalls, 2);
  assert.equal(currentAnswer, "Intro: The challenges I faced during the interview");

  // New phrase after restart
  rec.emitResult(0, [{ isFinal: false, 0: { transcript: "were" } }]);
  assert.equal(currentAnswer, "Intro: The challenges I faced during the interview were");

  rec.emitResult(0, [{ isFinal: true, 0: { transcript: "were scaling issues" } }]);
  const submitted = controller.stop();
  assert.equal(
    submitted,
    "Intro: The challenges I faced during the interview were scaling issues",
  );

  // After stop(), onend must NOT restart recognition
  rec.emitEnd();
  assert.equal(rec.startCalls, 2);

  // Dispose stops, aborts, and removes all handlers
  controller.dispose();
  assert.equal(rec.abortCalls, 1);
  assert.equal(rec.onstart, null);
  assert.equal(rec.onresult, null);
  assert.equal(rec.onend, null);
});

test("mergeSpeechChunk deduplicates incremental prefixes and Android SpeechRecognition revisions", () => {
  const chunks = [
    "I approach",
    "I approach",
    "I approach friend",
    "I approach front end",
    "Meas",
    "Measur",
    "Measuring",
    "Measuring op",
    "Measuring opt",
    "Measuring optimizing",
    "Measuring optimizing load times",
    "And cumulative layouts to check vitals",
    "And cumulative layers to check vitals",
  ];

  let answer = "";
  let prevChunk = "";
  for (const chunk of chunks) {
    const res = mergeSpeechChunk(answer, prevChunk, chunk);
    answer = res.answer;
    prevChunk = res.lastChunk;
  }

  assert.equal(
    answer,
    "I approach front end Measuring optimizing load times And cumulative layers to check vitals",
  );
});

test("mergeSpeechChunk preserves distinct sentences", () => {
  let state = mergeSpeechChunk("", "", "First I profile the app.");
  state = mergeSpeechChunk(state.answer, state.lastChunk, "Then I apply lazy loading.");
  assert.equal(state.answer, "First I profile the app. Then I apply lazy loading.");
});

test("mergeSpeechChunk deduplicates overlapping tail words after mic restart", () => {
  const prevAnswer = "I optimize initial loading by reducing JavaScript bundle size";
  const res = mergeSpeechChunk(
    prevAnswer,
    "",
    "JavaScript bundle size and compressing images with WebP",
  );
  assert.equal(
    res.answer,
    "I optimize initial loading by reducing JavaScript bundle size and compressing images with WebP",
  );
});
