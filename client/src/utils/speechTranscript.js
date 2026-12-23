/**
 * Merges a finalized SpeechRecognition chunk while preventing duplicate,
 * cumulative-prefix, and overlapping-tail repeats across browser implementations.
 */
export function mergeSpeechChunk(currentAnswer, prevChunk, newChunk) {
  const answer = typeof currentAnswer === "string" ? currentAnswer : "";
  const prev = typeof prevChunk === "string" ? prevChunk.trim() : "";
  const next = typeof newChunk === "string" ? newChunk.trim() : "";

  if (!next) {
    return { answer, lastChunk: prev };
  }

  const trimmedAnswer = answer.trimEnd();
  const answerLower = trimmedAnswer.toLowerCase();
  const nextLower = next.toLowerCase();

  if (trimmedAnswer && answerLower.endsWith(nextLower)) {
    return { answer: trimmedAnswer, lastChunk: next };
  }

  if (prev) {
    const prevLower = prev.toLowerCase();
    const prevWords = prevLower.split(/\s+/);
    const nextWords = nextLower.split(/\s+/);

    const isExactRepeat = prevLower === nextLower;
    const isPrefixExtension = prevLower.length >= 3 && nextLower.startsWith(prevLower);
    const isMultiWordRevision =
      prevWords.length >= 2 &&
      nextWords.length >= 2 &&
      prevWords[0] === nextWords[0] &&
      prevWords[1] === nextWords[1];

    if (isExactRepeat || isPrefixExtension || isMultiWordRevision) {
      if (answerLower.endsWith(prevLower)) {
        const prefix = trimmedAnswer.slice(0, trimmedAnswer.length - prev.length).trimEnd();
        return {
          answer: prefix ? `${prefix} ${next}` : next,
          lastChunk: next,
        };
      }
      if (isExactRepeat) {
        return { answer: trimmedAnswer, lastChunk: prev };
      }
    }
  }

  if (trimmedAnswer) {
    const answerWords = trimmedAnswer.split(/\s+/);
    const nextWordsRaw = next.split(/\s+/);
    const maxOverlap = Math.min(answerWords.length, nextWordsRaw.length, 12);

    for (let k = maxOverlap; k >= 2; k--) {
      const tailSlice = answerWords.slice(-k).join(" ").toLowerCase();
      const headSlice = nextWordsRaw.slice(0, k).join(" ").toLowerCase();
      if (tailSlice === headSlice) {
        const remainder = nextWordsRaw.slice(k).join(" ").trim();
        return {
          answer: remainder ? `${trimmedAnswer} ${remainder}` : trimmedAnswer,
          lastChunk: next,
        };
      }
    }
  }

  return {
    answer: trimmedAnswer ? `${trimmedAnswer} ${next}` : next,
    lastChunk: next,
  };
}

/**
 * Joins text already in the box before recording + finalized speech + current interim text.
 */
export function composeAnswerText(baseText, finalText, interimText = "") {
  const base = typeof baseText === "string" ? baseText.trimEnd() : "";
  const finalPart = typeof finalText === "string" ? finalText.trim() : "";
  const interimPart = typeof interimText === "string" ? interimText.trim() : "";
  return [base, finalPart, interimPart].filter(Boolean).join(" ");
}

/**
 * Creates a single-instance SpeechRecognition controller that keeps base, final, and
 * interim transcripts separate, loops from event.resultIndex, guards duplicate starts,
 * restarts cleanly in onend only while recording, and detaches handlers on dispose.
 */
export function createSpeechController({
  SpeechRecognitionCtor,
  lang = "en-US",
  getInitialBaseText = () => "",
  canAutoRestart = () => true,
  onTranscriptChange = () => {},
}) {
  const state = {
    recognition: null,
    baseText: "",
    finalText: "",
    interimText: "",
    lastFinalIndex: -1,
    lastFinalChunk: "",
    isRecognizing: false,
    shouldBeRecording: false,
    disposed: false,
  };

  function emitDisplay() {
    onTranscriptChange(
      composeAnswerText(state.baseText, state.finalText, state.interimText),
    );
  }

  function commitSessionToBase() {
    state.baseText = composeAnswerText(state.baseText, state.finalText, "");
    state.finalText = "";
    state.interimText = "";
    state.lastFinalIndex = -1;
    return state.baseText;
  }

  function init() {
    if (!SpeechRecognitionCtor || state.recognition || state.disposed) {
      return state.recognition;
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      state.isRecognizing = true;
      state.lastFinalIndex = -1;
    };

    recognition.onresult = (event) => {
      if (state.disposed) return;

      const startIndex =
        typeof event.resultIndex === "number" && event.resultIndex >= 0
          ? event.resultIndex
          : 0;

      const interimParts = [];

      for (let i = startIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result || !result[0]) continue;

        const transcript = String(result[0].transcript || "").trim();
        if (!transcript) continue;

        if (result.isFinal) {
          if (i <= state.lastFinalIndex) continue;
          state.lastFinalIndex = i;

          const merged = mergeSpeechChunk(
            state.finalText,
            state.lastFinalChunk,
            transcript,
          );
          state.finalText = merged.answer;
          state.lastFinalChunk = merged.lastChunk;
        } else {
          interimParts.push(transcript);
        }
      }

      // Replace interim text completely on every event; never append it
      state.interimText = interimParts.join(" ").trim();
      emitDisplay();
    };

    recognition.onerror = () => {
      state.isRecognizing = false;
    };

    recognition.onend = () => {
      state.isRecognizing = false;
      commitSessionToBase();
      emitDisplay();

      if (!state.disposed && state.shouldBeRecording && canAutoRestart()) {
        try {
          state.isRecognizing = true;
          recognition.start();
        } catch {
          state.isRecognizing = false;
        }
      }
    };

    state.recognition = recognition;
    return recognition;
  }

  function start() {
    if (state.disposed) return false;
    const recognition = state.recognition || init();
    if (!recognition) return false;

    state.shouldBeRecording = true;

    // Prevent starting a second session if already recognizing
    if (state.isRecognizing) {
      return false;
    }

    state.baseText = String(getInitialBaseText() || "");
    state.finalText = "";
    state.interimText = "";
    state.lastFinalIndex = -1;

    try {
      state.isRecognizing = true;
      recognition.start();
      return true;
    } catch {
      state.isRecognizing = false;
      return false;
    }
  }

  function stop() {
    state.shouldBeRecording = false;
    if (state.recognition && state.isRecognizing) {
      try {
        state.recognition.stop();
      } catch {
        // ignore stop errors on already-stopped instances
      }
    }
    state.isRecognizing = false;
    const committed = commitSessionToBase();
    emitDisplay();
    return committed;
  }

  function setManualText(nextText) {
    state.baseText = String(nextText || "");
    state.finalText = "";
    state.interimText = "";
    state.lastFinalChunk = "";
    state.lastFinalIndex = -1;
  }

  function resetAll() {
    state.baseText = "";
    state.finalText = "";
    state.interimText = "";
    state.lastFinalChunk = "";
    state.lastFinalIndex = -1;
  }

  function dispose() {
    state.disposed = true;
    state.shouldBeRecording = false;
    state.isRecognizing = false;
    if (state.recognition) {
      state.recognition.onstart = null;
      state.recognition.onresult = null;
      state.recognition.onerror = null;
      state.recognition.onend = null;
      try {
        state.recognition.stop();
      } catch {}
      try {
        state.recognition.abort();
      } catch {}
      state.recognition = null;
    }
  }

  return {
    init,
    start,
    stop,
    setManualText,
    resetAll,
    dispose,
    getState: () => ({ ...state }),
  };
}
