import React from "react";
import maleVideo from "../assets/videos/male-ai.mp4";
import femaleVideo from "../assets/videos/female-ai.mp4";
import Timer from "./Timer";
import { motion } from "motion/react";
import { FaMicrophone, FaMicrophoneSlash } from "react-icons/fa";
import { useState } from "react";
import { useRef } from "react";
import { useEffect } from "react";
import axios from "axios";
import { ServerUrl } from "../App";
import { BsArrowRight } from "react-icons/bs";
import { createSpeechController } from "../utils/speechTranscript";

function Step2Interview({ interviewData, onFinish }) {
  const { interviewId, questions, userName, duration, startTime } =
    interviewData;
  const [isIntroPhase, setIsIntroPhase] = useState(true);

  const [isMicOn, setIsMicOn] = useState(true);
  const isMicOnRef = useRef(true);
  const speechControllerRef = useRef(null);
  const [isAIPlaying, setIsAIPlaying] = useState(false);
  const isAIPlayingRef = useRef(false);

  const [localQuestions, setLocalQuestions] = useState(questions || []);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFinishedState, setIsFinishedState] = useState(false);
  const currentQuestion = localQuestions[currentIndex];

  const [answer, setAnswer] = useState("");
  const answerRef = useRef("");
  const [feedback, setFeedback] = useState("");
  const [evalError, setEvalError] = useState("");
  let initialTimeLeft = 900;
  if (duration && startTime) {
    const end = new Date(startTime).getTime() + duration * 60000;
    const now = new Date().getTime();
    initialTimeLeft = Math.max(0, Math.floor((end - now) / 1000));
  }
  const [timeLeft, setTimeLeft] = useState(initialTimeLeft);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voiceGender, setVoiceGender] = useState("female");
  const [subtitle, setSubtitle] = useState("");

  const videoRef = useRef(null);

  useEffect(() => {
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;

      // Try known female voices first
      const femaleVoice = voices.find(
        (v) =>
          v.name.toLowerCase().includes("zira") ||
          v.name.toLowerCase().includes("samantha") ||
          v.name.toLowerCase().includes("female"),
      );

      if (femaleVoice) {
        setSelectedVoice(femaleVoice);
        setVoiceGender("female");
        return;
      }

      // Try known male voices
      const maleVoice = voices.find(
        (v) =>
          v.name.toLowerCase().includes("david") ||
          v.name.toLowerCase().includes("mark") ||
          v.name.toLowerCase().includes("male"),
      );

      if (maleVoice) {
        setSelectedVoice(maleVoice);
        setVoiceGender("male");
        return;
      }

      // Fallback: first voice (assume female)
      setSelectedVoice(voices[0]);
      setVoiceGender("female");
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }, []);

  const videoSource = voiceGender === "male" ? maleVideo : femaleVideo;

  /* ---------------- SPEAK FUNCTION ---------------- */
  const speakText = (text) => {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || !selectedVoice || !text) {
        resolve();
        return;
      }

      window.speechSynthesis.cancel();

      const humanText = text.replace(/,/g, ", ... ").replace(/\./g, ". ... ");
      const utterance = new SpeechSynthesisUtterance(humanText);
      utterance.voice = selectedVoice;
      utterance.rate = 0.92;
      utterance.pitch = 1.05;
      utterance.volume = 1;

      let isResolved = false;
      const finish = () => {
        if (isResolved) return;
        isResolved = true;
        videoRef.current?.pause();
        if (videoRef.current) videoRef.current.currentTime = 0;
        setIsAIPlaying(false);
        isAIPlayingRef.current = false;
        if (isMicOnRef.current) startMic();
        setTimeout(() => {
          setSubtitle("");
          resolve();
        }, 300);
      };

      utterance.onstart = () => {
        setIsAIPlaying(true);
        isAIPlayingRef.current = true;
        stopMic();
        videoRef.current?.play();
      };

      utterance.onend = finish;
      utterance.onerror = finish;

      setSubtitle(text);
      window.speechSynthesis.speak(utterance);

      // Safety timeout: forcefully resolve after (text length * 100ms) + 3000ms
      setTimeout(finish, text.length * 100 + 3000);
    });
  };

  useEffect(() => {
    if (!selectedVoice) {
      return;
    }
    const runIntro = async () => {
      if (isIntroPhase) {
        await speakText(
          `Hi ${userName}, it's great to meet you today. I hope you're feeling confident and ready.`,
        );

        await speakText(
          "I'll ask you a few questions. Just answer naturally, and take your time. Let's begin.",
        );

        setIsIntroPhase(false);
      } else if (currentQuestion) {
        await new Promise((r) => setTimeout(r, 800));

        // If last question (hard level)
        if (currentIndex === questions.length - 1) {
          await speakText("Alright, this one might be a bit more challenging.");
        }

        await speakText(currentQuestion.question);

        if (isMicOn) {
          startMic();
        }
      }
    };

    runIntro();
  }, [selectedVoice, isIntroPhase, currentIndex]);

  useEffect(() => {
    if (isIntroPhase) return;
    if (!currentQuestion) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isIntroPhase, currentIndex]);

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const controller = createSpeechController({
      SpeechRecognitionCtor: SpeechRecognition,
      lang: "en-US",
      getInitialBaseText: () => answerRef.current,
      canAutoRestart: () => isMicOnRef.current && !isAIPlayingRef.current,
      onTranscriptChange: (nextDisplay) => {
        answerRef.current = nextDisplay;
        setAnswer(nextDisplay);
      },
    });

    controller.init();
    speechControllerRef.current = controller;

    return () => {
      controller.dispose();
      if (speechControllerRef.current === controller) {
        speechControllerRef.current = null;
      }
    };
  }, [currentIndex]);

  const startMic = () => {
    if (speechControllerRef.current && !isAIPlayingRef.current) {
      speechControllerRef.current.start();
    }
  };

  const stopMic = () => {
    if (speechControllerRef.current) {
      return speechControllerRef.current.stop();
    }
    return answerRef.current;
  };
  const toggleMic = () => {
    const nextMic = !isMicOn;
    isMicOnRef.current = nextMic;
    setIsMicOn(nextMic);
    if (!nextMic) {
      stopMic();
    } else {
      startMic();
    }
  };

  const submitAnswer = async () => {
    if (isSubmitting) return;
    const finalAnswer = stopMic();
    setEvalError("");
    setIsSubmitting(true);

    try {
      const result = await axios.post(
        ServerUrl + "/api/interview/submit-answer",
        {
          interviewId,
          questionIndex: currentIndex,
          answer: finalAnswer,
          timeTaken: currentQuestion.timeLimit - timeLeft,
        },
        { withCredentials: true },
      );

      if (result.data.nextQuestion) {
        setLocalQuestions((prev) => [...prev, result.data.nextQuestion]);
      }
      if (result.data.isFinished) {
        setIsFinishedState(true);
      }
      const shortMsg = result.data.shortFeedback || result.data.feedback || "";
      setFeedback(shortMsg);
      speakText(shortMsg);
      setIsSubmitting(false);
    } catch (error) {
      console.log(error);
      setIsSubmitting(false);
      const friendlyMsg =
        error.response?.data?.message ||
        "An error occurred while evaluating your answer. Please try submitting again.";
      setEvalError(friendlyMsg);
      speakText(friendlyMsg);
    }
  };

  const handleNext = async () => {
    stopMic();
    speechControllerRef.current?.resetAll();
    answerRef.current = "";
    setAnswer("");
    setFeedback("");
    setEvalError("");

    if (currentIndex + 1 >= localQuestions.length || isFinishedState) {
      finishInterview();
      return;
    }

    speakText("Alright, let's move to the next question.");

    setCurrentIndex(currentIndex + 1);
    setTimeout(() => {
      if (isMicOn) startMic();
    }, 500);
  };

  const finishInterview = async () => {
    stopMic();
    setIsMicOn(false);
    try {
      const result = await axios.post(
        ServerUrl + "/api/interview/finish",
        { interviewId },
        { withCredentials: true },
      );

      console.log(result.data);
      onFinish(result.data);
    } catch (error) {
      console.log(error);
    }
  };

  useEffect(() => {
    if (isIntroPhase) return;
    if (!currentQuestion) return;

    if (timeLeft === 0 && !isSubmitting && !feedback) {
      submitAnswer();
    }
  }, [timeLeft]);

  useEffect(() => {
    return () => {
      speechControllerRef.current?.dispose();
      window.speechSynthesis.cancel();
    };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-indigo-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-7xl min-h-[80vh] bg-white rounded-3xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden">
        {/* Top Header / Timer Area */}
        <div className="w-full bg-white border-b border-gray-200 p-4 flex justify-between items-center px-8">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-bold text-emerald-600">
              AI Smart Interview
            </h2>
          </div>
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500">
                Question {currentIndex + 1} of {localQuestions.length}
              </span>
            </div>
            <div className="flex items-center gap-2 font-bold">
              <Timer
                timeLeft={timeLeft}
                totalTime={
                  duration ? duration * 60 : currentQuestion?.timeLimit || 60
                }
              />
            </div>
            {isAIPlaying && (
              <span className="text-sm font-semibold text-emerald-600">
                AI Speaking
              </span>
            )}
            <button
              onClick={finishInterview}
              className="bg-red-500 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-red-600 transition"
            >
              End Interview
            </button>
          </div>
        </div>

        {/* STANDARD CONVERSATIONAL LAYOUT */}
        <div className="flex-1 flex flex-col lg:flex-row w-full">
          {/* Left Video */}
          <div className="w-full lg:w-[35%] bg-white flex flex-col items-center p-6 space-y-6 border-r border-gray-200 justify-center">
            <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-xl">
              <video
                src={videoSource}
                key={videoSource}
                ref={videoRef}
                muted
                playsInline
                preload="auto"
                className="w-full h-auto object-cover"
              />
            </div>
            {subtitle && (
              <div className="w-full max-w-md bg-gray-50 border border-gray-200 rounded-xl p-4 shadow-sm">
                <p className="text-gray-700 text-sm sm:text-base font-medium text-center leading-relaxed">
                  {subtitle}
                </p>
              </div>
            )}
          </div>

          {/* Right Q&A */}
          <div className="flex-1 flex flex-col p-4 sm:p-6 md:p-8 relative justify-center">
            {!isIntroPhase && (
              <div className="relative mb-6 bg-gray-50 p-6 rounded-2xl border border-gray-200 shadow-sm">
                <p className="text-sm text-gray-400 mb-2">
                  Question {currentIndex + 1}
                </p>
                <div className="text-lg font-semibold text-gray-800 leading-relaxed">
                  {currentQuestion?.question}
                </div>
                {currentQuestion?.whyThisQuestion && (
                  <p
                    className="mt-2 text-xs sm:text-sm text-emerald-700 truncate"
                    title={currentQuestion.whyThisQuestion}
                  >
                    <span className="font-semibold">Why this question:</span>{" "}
                    {currentQuestion.whyThisQuestion}
                  </p>
                )}
              </div>
            )}

            <textarea
              placeholder="Type your answer here or speak..."
              onChange={(e) => {
                const nextVal = e.target.value;
                answerRef.current = nextVal;
                speechControllerRef.current?.setManualText(nextVal);
                setAnswer(nextVal);
              }}
              value={answer}
              className="flex-1 min-h-[150px] bg-gray-100 p-6 rounded-2xl resize-none outline-none border border-gray-200 focus:ring-2 focus:ring-emerald-500 transition text-gray-800"
            />

            {evalError && !feedback && (
              <div className="mt-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium">
                {evalError}
              </div>
            )}

            {!feedback ? (
              <div className="flex items-center gap-4 mt-6">
                <motion.button
                  onClick={toggleMic}
                  whileTap={{ scale: 0.9 }}
                  className="w-14 h-14 flex items-center justify-center rounded-full bg-black text-white shadow-lg"
                >
                  {isMicOn ? (
                    <FaMicrophone size={20} />
                  ) : (
                    <FaMicrophoneSlash size={20} />
                  )}
                </motion.button>

                <motion.button
                  onClick={submitAnswer}
                  disabled={isSubmitting}
                  whileTap={{ scale: 0.95 }}
                  className="flex-1 bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-4 rounded-2xl shadow-lg hover:opacity-90 transition font-semibold disabled:bg-gray-500"
                >
                  {isSubmitting ? "Submitting..." : "Submit Answer"}
                </motion.button>
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="mt-6 bg-emerald-50 border border-emerald-200 p-5 rounded-2xl shadow-sm"
              >
                <p className="text-emerald-700 font-medium mb-4">
                  {feedback}
                </p>
                <button
                  onClick={handleNext}
                  className="w-full bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3 rounded-xl shadow-md hover:opacity-90 transition flex items-center justify-center gap-2"
                >
                  Next Question <BsArrowRight size={18} />
                </button>
              </motion.div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default Step2Interview;
