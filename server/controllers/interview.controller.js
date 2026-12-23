import fs from "fs"
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { askAi } from "../services/openRouter.service.js";
import User from "../models/user.model.js";
import Interview from "../models/interview.model.js";
import {
  buildNextQuestionMessages,
  buildReportInsights,
  evaluateAnswerWithRetry,
  extractJsonObject,
  getNextDifficulty,
  getQuestionAssertiveness,
  normalizeExpectedKeyPoints,
  sanitizeQuestionForClient,
} from "../utils/interviewEvaluation.js";

export const analyzeResume = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Resume required" });
    }
    const filepath = req.file.path

    const fileBuffer = await fs.promises.readFile(filepath)
    const uint8Array = new Uint8Array(fileBuffer)

    const pdf = await pdfjsLib.getDocument({ data: uint8Array }).promise;

    let resumeText = "";

    // Extract text from all pages
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();

      const pageText = content.items.map(item => item.str).join(" ");
      resumeText += pageText + "\n";
    }


    resumeText = resumeText
      .replace(/\s+/g, " ")
      .trim();

    const messages = [
      {
        role: "system",
        content: `
Extract structured data from resume.

Return strictly JSON:

{
  "role": "string",
  "experience": "string",
  "projects": ["project1", "project2"],
  "skills": ["skill1", "skill2"]
}
`
      },
      {
        role: "user",
        content: resumeText
      }
    ];


    const aiResponse = await askAi(messages, 0.95)

            let parsed;
        try {
            const jsonMatch = aiResponse.match(/\{[\s\S]*?\}/);
            if (jsonMatch) {
                parsed = JSON.parse(jsonMatch[0]);
            } else {
                parsed = JSON.parse(aiResponse.replace(/```json/g, '').replace(/```/g, '').trim());
            }
        } catch (err) {
            console.error("AI Evaluation JSON parse failed, falling back", err);
            parsed = {
                assertiveness: 5,
                communication: 5,
                correctness: 5,
                finalScore: 5,
                feedback: "Received your answer."
            };
        }

    fs.unlinkSync(filepath)


    res.json({
      role: parsed.role,
      experience: parsed.experience,
      projects: parsed.projects,
      skills: parsed.skills,
      resumeText
    });

  } catch (error) {
    console.error(error);

    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    return res.status(500).json({ message: error.message });
  }
};


export const startInterview = async (req, res) => {
  try {
    let { role, experience, mode, resumeText, projects, skills, duration } = req.body

    role = role?.trim();
    experience = experience?.trim();
    mode = mode?.trim();
    duration = duration ? Number(duration) : 15;

    if (!role || !experience || !mode) {
      return res.status(400).json({ message: "Role, Experience and Mode are required." })
    }

    if (!Number.isFinite(duration) || duration < 5 || duration > 60) {
      return res.status(400).json({ message: "Interview duration must be between 5 and 60 minutes." })
    }

    const user = await User.findById(req.userId)

    if (!user) {
      return res.status(404).json({
        message: "User not found."
      });
    }

    const cost = (duration / 15) * 20;

    if (user.credits < cost) {
      return res.status(400).json({
        message: `Not enough credits. Minimum ${cost} required for ${duration} minutes.`
      });
    }

    const projectText = Array.isArray(projects) && projects.length
      ? projects.join(", ")
      : "None";

    const skillsText = Array.isArray(skills) && skills.length
      ? skills.join(", ")
      : "None";

    const safeResume = resumeText?.trim() || "None";

    const userPrompt = `
    Role:${role}
    Experience:${experience}
    InterviewMode:${mode}
    Projects:${projectText}
    Skills:${skillsText},
    Resume:${safeResume}
    `;

    // 1. GENERATE TOPIC MAP
    const topicMapPrompt = [
      {
        role: "system",
        content: "Analyze the candidate's resume and generate an Interview Topic Map. Group the technical skills, projects, and fundamentals into distinct categories (e.g. 'core_cs', 'languages', 'frontend', 'backend', 'databases', 'projects', 'cloud'). Return ONLY valid JSON where keys are category names and values are arrays of strings. Do not include markdown blocks."
      },
      {
        role: "user",
        content: userPrompt
      }
    ];

    const topicMapStr = await askAi(topicMapPrompt);
    let topicMap = {};
    try {
      topicMap = JSON.parse(topicMapStr.replace(/```json/g, '').replace(/```/g, '').trim());
    } catch (e) {
      console.log("Topic map parse failed, using empty");
    }

    // 2. GENERATE FIRST QUESTION + EXPECTED KEY POINTS
    const messages = [
      {
        role: "system",
        content: `
You are a real human interviewer conducting a professional interview.
Speak in simple, natural English as if you are directly talking to the candidate.
Generate exactly 1 interview question (the first question of the interview) and 3 to 5 expected key points for grading.
Strict Rules:
- The question must contain between 15 and 25 words.
- It must be a single complete sentence.
- Do NOT number it.
- Keep language simple and conversational.
- Make the question based on the candidate’s role, experience, interviewMode, projects, skills, and resume details.
- CRITICAL: Do NOT ask the same boilerplate introductory questions every time. Ensure the question is highly unique and randomized based on specific details from the resume or a random slice of the required tech stack.
- Difficulty should be easy/foundational (level 2 out of 5).
- Also generate 3 to 5 concise expectedKeyPoints that a strong answer should cover.

Return ONLY valid JSON (no markdown blocks):
{
  "question": "single complete interview question sentence",
  "expectedKeyPoints": ["key point 1", "key point 2", "key point 3"]
}
`
      },
      {
        role: "user",
        content: userPrompt
      }
    ];

    const aiResponse = await askAi(messages)
    if (!aiResponse || !aiResponse.trim()) {
      return res.status(500).json({
        message: "AI returned empty response."
      });
    }

    const parsedFirst = extractJsonObject(aiResponse);
    const generatedQuestion =
      typeof parsedFirst?.question === "string" && parsedFirst.question.trim()
        ? parsedFirst.question.trim()
        : aiResponse.trim();
    const expectedKeyPoints = normalizeExpectedKeyPoints(parsedFirst?.expectedKeyPoints);

    user.credits -= cost;
    await user.save();

    const interview = await Interview.create({
      userId: user._id,
      version: 2,
      duration: duration,
      startTime: new Date(),
      role,
      experience,
      mode,
      resumeText: safeResume,
      topicMap: topicMap,
      coveredTopics: ["intro"],
      questions: [{
        question: generatedQuestion,
        expectedKeyPoints,
        difficultyLevel: 2,
        type: mode === "Technical" ? "technical" : "behavioral",
        timeLimit: 120, // Optional legacy compatibility
      }]
    })

    res.json({
      interviewId: interview._id,
      creditsLeft: user.credits,
      userName: user.name,
      questions: interview.questions.map(sanitizeQuestionForClient),
      duration: interview.duration,
      startTime: interview.startTime
    });
  } catch (error) {
    return res.status(500).json({message:`failed to create interview ${error}`})
  }
}

export const submitAnswer = async (req, res) => {
  try {
    const { interviewId, questionIndex, answer, timeTaken } = req.body

    const interview = await Interview.findById(interviewId)
    if (!interview || !interview.questions?.[questionIndex]) {
      return res.status(404).json({ message: "Interview question not found." });
    }
    const question = interview.questions[questionIndex]

    let parsed = {
        assertiveness: 0,
        communication: 0,
        correctness: 0,
        finalScore: 0,
        shortFeedback: "",
        strengths: [],
        missingPoints: [],
        sampleAnswer: "",
    };

    let evaluationContext = "";

    // If no answer
    if (!answer || answer.trim() === "") {
      question.score = 0;
      question.assertiveness = 0;
      question.communication = 0;
      question.correctness = 0;
      question.shortFeedback = "You did not submit an answer.";
      question.feedback = question.shortFeedback;
      question.strengths = [];
      question.missingPoints = question.expectedKeyPoints || [];
      question.sampleAnswer = "";
      question.answer = "";
      parsed.shortFeedback = question.shortFeedback;
      evaluationContext = "The candidate provided no answer.";
    }
    // If time exceeded
    else if (timeTaken > question.timeLimit) {
      question.score = 0;
      question.assertiveness = 0;
      question.communication = 0;
      question.correctness = 0;
      question.shortFeedback = "Time limit exceeded. Answer not evaluated.";
      question.feedback = question.shortFeedback;
      question.strengths = [];
      question.missingPoints = question.expectedKeyPoints || [];
      question.sampleAnswer = "";
      question.answer = answer;
      parsed.shortFeedback = question.shortFeedback;
      evaluationContext = "The candidate ran out of time.";
    }
    else {
        parsed = await evaluateAnswerWithRetry({
          askAiFn: askAi,
          question: question.question,
          expectedKeyPoints: question.expectedKeyPoints,
          answer,
        });

        question.answer = answer;
        question.assertiveness = parsed.assertiveness;
        question.communication = parsed.communication;
        question.correctness = parsed.correctness;
        question.score = parsed.finalScore;
        question.shortFeedback = parsed.shortFeedback;
        question.feedback = parsed.shortFeedback;
        question.strengths = parsed.strengths;
        question.missingPoints = parsed.missingPoints;
        question.sampleAnswer = parsed.sampleAnswer;

        evaluationContext = `The candidate scored ${parsed.finalScore}/10.`;
    }

    let nextQuestion = null;
    let isFinished = false;

    if (interview.version === 2) {
      const now = new Date();
      const endTime = new Date(interview.startTime.getTime() + (interview.duration || 15) * 60000);
      
      if (now >= endTime) {
        isFinished = true;
      } else {
        // Adaptive logic using consistent 1-decimal score rounding and full resume/answer context
        const newDifficulty = getNextDifficulty(
          question.difficultyLevel || 2,
          parsed.finalScore,
        );

        let nextType = interview.mode === "HR" ? "behavioral" : "technical";

        const nextQMessages = buildNextQuestionMessages({
          interview,
          lastEvaluation: parsed,
          evaluationContext,
          nextType,
          newDifficulty,
        });

        let nextQResponse = await askAi(nextQMessages, 0.95);
        let parsedNext = extractJsonObject(nextQResponse);
        if (!parsedNext || typeof parsedNext.question !== "string" || !parsedNext.question.trim()) {
            parsedNext = {
                type: "verbal",
                question: nextQResponse.trim(),
                topic: "general",
                whyThisQuestion: "Follow-up exploring your resume background and prior response.",
                expectedKeyPoints: []
            };
        }

        const nextTopic =
          typeof parsedNext.topic === "string" && parsedNext.topic.trim()
            ? parsedNext.topic.trim()
            : "general";

        if (nextTopic && interview.coveredTopics) {
            interview.coveredTopics.push(nextTopic);
        }

        const whyThisQuestion =
          typeof parsedNext.whyThisQuestion === "string" && parsedNext.whyThisQuestion.trim()
            ? parsedNext.whyThisQuestion.trim()
            : "Follow-up based on your resume and previous answer.";

        const newQuestionDoc = {
          question: parsedNext.question.trim(),
          topic: nextTopic,
          whyThisQuestion,
          expectedKeyPoints: normalizeExpectedKeyPoints(parsedNext.expectedKeyPoints),
          type: nextType,
          difficultyLevel: newDifficulty,
          timeLimit: 120,
        };

        interview.questions.push(newQuestionDoc);
        nextQuestion = sanitizeQuestionForClient(
          interview.questions[interview.questions.length - 1]
        );
      }
    }

    await interview.save();

    return res.status(200).json({
        shortFeedback: parsed.shortFeedback,
        feedback: parsed.shortFeedback,
        evaluation: {
          assertiveness: parsed.assertiveness,
          communication: parsed.communication,
          correctness: parsed.correctness,
          finalScore: parsed.finalScore,
          shortFeedback: parsed.shortFeedback,
          strengths: parsed.strengths,
          missingPoints: parsed.missingPoints,
          sampleAnswer: parsed.sampleAnswer,
        },
        nextQuestion: nextQuestion,
        isFinished: isFinished
    })
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      message: error.message || "We could not evaluate your answer right now. Please try submitting again."
    })
  }
}

function formatInterviewReportPayload(interview, finalScoreOverride = null) {
  const answeredQuestions = (interview.questions || []).filter((q) => q.score !== undefined);
  const totalQuestions = answeredQuestions.length;

  let totalAssertiveness = 0;
  let totalCommunication = 0;
  let totalCorrectness = 0;

  answeredQuestions.forEach((q) => {
    totalAssertiveness += getQuestionAssertiveness(q);
    totalCommunication += q.communication || 0;
    totalCorrectness += q.correctness || 0;
  });

  const avgAssertiveness = totalQuestions ? totalAssertiveness / totalQuestions : 0;
  const avgCommunication = totalQuestions ? totalCommunication / totalQuestions : 0;
  const avgCorrectness = totalQuestions ? totalCorrectness / totalQuestions : 0;
  const finalScore =
    finalScoreOverride !== null ? finalScoreOverride : interview.finalScore || 0;

  const computedInsights = buildReportInsights(interview);
  const weakTopics =
    Array.isArray(interview.weakTopics) && interview.weakTopics.length > 0
      ? interview.weakTopics
      : computedInsights.weakTopics;
  const practiceNext =
    Array.isArray(interview.practiceNext) && interview.practiceNext.length > 0
      ? interview.practiceNext
      : computedInsights.practiceNext;

  return {
    finalScore: Number(finalScore.toFixed(1)),
    assertiveness: Number(avgAssertiveness.toFixed(1)),
    communication: Number(avgCommunication.toFixed(1)),
    correctness: Number(avgCorrectness.toFixed(1)),
    weakTopics,
    practiceNext,
    questionWiseScore: (interview.questions || []).map((q) => ({
      question: q.question,
      topic: q.topic || "",
      whyThisQuestion: q.whyThisQuestion || "",
      score: q.score || 0,
      shortFeedback: q.shortFeedback || q.feedback || "",
      feedback: q.shortFeedback || q.feedback || "",
      strengths: q.strengths || [],
      missingPoints: q.missingPoints || [],
      sampleAnswer: q.sampleAnswer || "",
      answer: q.answer || "",
      assertiveness: getQuestionAssertiveness(q),
      communication: q.communication || 0,
      correctness: q.correctness || 0,
      type: q.type || "technical",
      codeSubmission: q.codeSubmission || null,
    })),
  };
}

export const finishInterview = async (req,res) => {
  try {
    const {interviewId} = req.body
    const interview = await Interview.findById(interviewId)
    if(!interview){
      return res.status(400).json({message:"failed to find Interview"})
    }

    const answeredQuestions = interview.questions.filter(q => q.score !== undefined);
    const totalQuestions = answeredQuestions.length;

    let totalScore = 0;
    answeredQuestions.forEach((q) => {
      totalScore += q.score || 0;
    });

    const finalScore = totalQuestions ? totalScore / totalQuestions : 0;
    const insights = buildReportInsights(interview);

    interview.finalScore = finalScore;
    interview.weakTopics = insights.weakTopics;
    interview.practiceNext = insights.practiceNext;
    interview.status = "completed";

    await interview.save();

    return res.status(200).json(formatInterviewReportPayload(interview, finalScore));
  } catch (error) {
    return res.status(500).json({message:`failed to finish Interview ${error}`})
  }
}


export const getMyInterviews = async (req,res) => {
  try {
    const interviews = await Interview.find({userId:req.userId})
    .sort({ createdAt: -1 })
    .select("role experience mode finalScore status createdAt");

    return res.status(200).json(interviews)

  } catch (error) {
     return res.status(500).json({message:`failed to find currentUser Interview ${error}`})
  }
}

export const getInterviewReport = async (req,res) => {
  try {
    const interview = await Interview.findById(req.params.id)

    if (!interview) {
      return res.status(404).json({ message: "Interview not found" });
    }

    return res.json(formatInterviewReportPayload(interview));
  } catch (error) {
    return res.status(500).json({message:`failed to find currentUser Interview report ${error}`})
  }
}
