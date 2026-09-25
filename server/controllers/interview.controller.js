import fs from "fs"
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { askAi } from "../services/openRouter.service.js";
import User from "../models/user.model.js";
import Interview from "../models/interview.model.js";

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
                confidence: 5,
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

    // 2. GENERATE FIRST QUESTION
    const messages = [
      {
        role: "system",
        content: `
You are a real human interviewer conducting a professional interview.
Speak in simple, natural English as if you are directly talking to the candidate.
Generate exactly 1 interview question. This is the first question of the interview.
Strict Rules:
- The question must contain between 15 and 25 words.
- It must be a single complete sentence.
- Do NOT number it.
- Keep language simple and conversational.
- Make the question based on the candidate’s role, experience, interviewMode, projects, skills, and resume details.\n- CRITICAL: Do NOT ask the same boilerplate introductory questions every time. Ensure the question is highly unique and randomized based on specific details from the resume or a random slice of the required tech stack.
- Difficulty should be easy/foundational (level 2 out of 5).
`
      }
      ,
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
    const generatedQuestion = aiResponse.trim();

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
        difficultyLevel: 2,
        type: mode === "Technical" ? "technical" : "behavioral",
        timeLimit: 120, // Optional legacy compatibility
      }]
    })

    res.json({
      interviewId: interview._id,
      creditsLeft: user.credits,
      userName: user.name,
      questions: interview.questions,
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
    const question = interview.questions[questionIndex]

    let parsed = {
        confidence: 0,
        communication: 0,
        correctness: 0,
        finalScore: 0,
        feedback: ""
    };

    let evaluationContext = "";

    // If no answer
    if (!answer || answer.trim() === "") {
      question.score = 0;
      question.feedback = "You did not submit an answer.";
      question.answer = "";
      parsed.feedback = question.feedback;
      evaluationContext = "The candidate provided no answer.";
    }
    // If time exceeded
    else if (timeTaken > question.timeLimit) {
      question.score = 0;
      question.feedback = "Time limit exceeded. Answer not evaluated.";
      question.answer = answer;
      parsed.feedback = question.feedback;
      evaluationContext = "The candidate ran out of time.";
    }
    else {
        let aiEvaluationPrompt = `Question: ${question.question}\nAnswer: ${answer}`;
        
        // If it was a coding question, we receive code and output instead of just a verbal answer
        if (question.type === "coding") {
            const codeOutput = req.body.codeOutput || "";
            aiEvaluationPrompt = `Coding Problem: ${question.codingDetails?.problemStatement}\n\nCandidate Code:\n${answer}\n\nExecution Output:\n${codeOutput}`;
        }

        const messages = [
          {
            role: "system",
            content: `
You are a professional human interviewer evaluating a candidate's answer in a real interview.
Evaluate naturally and fairly.
Score the answer in these areas (0 to 10):
1. Confidence/Quality – For coding, is the code clean and well-structured? For speaking, does it sound confident?
2. Communication/Approach – For coding, did they use a good algorithm? For speaking, is it clear?
3. Correctness – Is the answer/code accurate and working?

Calculate:
finalScore = average of confidence, communication, and correctness.

Return ONLY valid JSON:
{
  "confidence": number,
  "communication": number,
  "correctness": number,
  "finalScore": number,
  "feedback": "short human feedback (10-15 words)"
}
`
          }
          ,
          {
            role: "user",
            content: aiEvaluationPrompt
          }
        ];

        const aiResponse = await askAi(messages)
        parsed = JSON.parse(aiResponse.replace(/```json/g, '').replace(/```/g, '').trim());

        question.answer = answer;
        question.confidence = parsed.confidence;
        question.communication = parsed.communication;
        question.correctness = parsed.correctness;
        question.score = parsed.finalScore;
        question.feedback = parsed.feedback;
        
        if (question.type === "coding") {
            question.codeSubmission = {
                code: answer,
                language: req.body.language || "java",
                testResults: req.body.codeOutput
            };
        }
        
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
        // Adaptive logic to generate next question based on Full Resume Topic Map
        let newDifficulty = question.difficultyLevel || 2;
        if (parsed.finalScore >= 8) newDifficulty = Math.min(5, newDifficulty + 1);
        else if (parsed.finalScore <= 4) newDifficulty = Math.max(1, newDifficulty - 1);

        const qCount = interview.questions.length;
        let nextType = "technical";
        
        if (interview.mode === "Technical" && (qCount + 1) % 3 === 0) {
            nextType = "coding";
        } else if (interview.mode === "HR") {
            nextType = "behavioral";
        } else {
            nextType = "technical";
        }

        // Build interview history summary
        const historyStr = interview.questions.map((q, i) => `Q${i+1}: ${q.question} (Score: ${q.score}/10)`).join("\n");
        const coveredStr = interview.coveredTopics ? interview.coveredTopics.join(", ") : "none";

        const nextQMessages = [
          {
            role: "system",
            content: `
You are an expert technical interviewer conducting an interview based on the candidate's full resume.
You have an internal Topic Map of the candidate's skills:
${JSON.stringify(interview.topicMap)}

Topics covered so far: ${coveredStr}.
Previous questions asked:
${historyStr}

Your goal: Broadly cover the candidate's resume. Do NOT endlessly follow up on a single topic. If the previous question's topic is sufficiently explored, move to a completely different uncovered topic from the Topic Map. 
Occasionally, if the candidate gave an interesting answer, you can ask a short follow-up, but limit it to 1 follow-up max.
CRITICAL INSTRUCTION: You MUST ensure high variety and randomness in your questions. Do NOT repeat standard questions. Pick obscure or unique angles for technical questions to avoid repetition across interviews.

Next question requirements:
- Type: ${nextType}
- Difficulty: ${newDifficulty} out of 5
- Length: 15-25 words, single sentence. Do NOT number it.

${nextType === "coding" ? "Generate a coding algorithm question. DO NOT JUST ASK FOR VERBAL EXPLANATION. IT MUST BE A CODING PROBLEM that requires writing code. Return a JSON object with: { 'type': 'coding', 'question': 'the short verbal transition', 'codingDetails': { 'problemStatement': 'Detailed problem statement with constraints and examples', 'starterCode': 'MUST contain import java.util.*; public class Main and public static void main(String[] args) with 3 System.out.println test cases testing the logic' } }" : "Generate a standard verbal question. Return a JSON object with: { 'type': 'verbal', 'question': 'The question text', 'topic': 'The specific topic this covers from the Topic Map' }"}

Return ONLY valid JSON matching the requested schema. No markdown blocks.
`
          },
          {
             role: "user",
             content: `Candidate Role: ${interview.role}, Experience: ${interview.experience}. ${evaluationContext} Generate the next question. [Seed: ${Math.random()}]`
          }
        ];
        
        let nextQResponse = await askAi(nextQMessages, 0.95);
        let parsedNext = {};
        try {
            parsedNext = JSON.parse(nextQResponse.replace(/```json/g, '').replace(/```/g, '').trim());
        } catch(e) {
            parsedNext = {
                type: "verbal",
                question: nextQResponse.trim(),
                topic: "general"
            };
        }
        
        if (parsedNext.topic && interview.coveredTopics) {
            interview.coveredTopics.push(parsedNext.topic);
        }

        nextQuestion = {
          question: parsedNext.question,
          type: nextType,
          difficultyLevel: newDifficulty,
          timeLimit: nextType === "coding" ? 600 : 120, // 10 minutes for coding, 2 mins for verbal
        };
        
        if (nextType === "coding" && parsedNext.codingDetails) {
            nextQuestion.codingDetails = parsedNext.codingDetails;
        }

        interview.questions.push(nextQuestion);
      }
    }

    await interview.save();

    return res.status(200).json({
        feedback :parsed.feedback,
        nextQuestion: nextQuestion,
        isFinished: isFinished
    })
  } catch (error) {
    return res.status(500).json({message:`failed to submit answer ${error}`})
  }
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
    let totalConfidence = 0;
    let totalCommunication = 0;
    let totalCorrectness = 0;

    answeredQuestions.forEach((q) => {
      totalScore += q.score || 0;
      totalConfidence += q.confidence || 0;
      totalCommunication += q.communication || 0;
      totalCorrectness += q.correctness || 0;
    });

    const finalScore = totalQuestions
      ? totalScore / totalQuestions
      : 0;

    const avgConfidence = totalQuestions
      ? totalConfidence / totalQuestions
      : 0;

    const avgCommunication = totalQuestions
      ? totalCommunication / totalQuestions
      : 0;

    const avgCorrectness = totalQuestions
      ? totalCorrectness / totalQuestions
      : 0;

    interview.finalScore = finalScore;
    interview.status = "completed";

    await interview.save();

    return res.status(200).json({
       finalScore: Number(finalScore.toFixed(1)),
      confidence: Number(avgConfidence.toFixed(1)),
      communication: Number(avgCommunication.toFixed(1)),
      correctness: Number(avgCorrectness.toFixed(1)),
      questionWiseScore: interview.questions.map((q) => ({
        question: q.question,
        score: q.score || 0,
        feedback: q.feedback || "",
        answer: q.answer || "",
        confidence: q.confidence || 0,
        communication: q.communication || 0,
        correctness: q.correctness || 0,
        type: q.type || "technical",
        codeSubmission: q.codeSubmission || null,
      })),
    })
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


        const answeredQuestions = interview.questions.filter(q => q.score !== undefined);
    const totalQuestions = answeredQuestions.length;

    let totalConfidence = 0;
    let totalCommunication = 0;
    let totalCorrectness = 0;

    answeredQuestions.forEach((q) => {
      totalConfidence += q.confidence || 0;
      totalCommunication += q.communication || 0;
      totalCorrectness += q.correctness || 0;
    });
    const avgConfidence = totalQuestions
      ? totalConfidence / totalQuestions
      : 0;

    const avgCommunication = totalQuestions
      ? totalCommunication / totalQuestions
      : 0;

    const avgCorrectness = totalQuestions
      ? totalCorrectness / totalQuestions
      : 0;

       return res.json({
      finalScore: interview.finalScore,
      confidence: Number(avgConfidence.toFixed(1)),
      communication: Number(avgCommunication.toFixed(1)),
      correctness: Number(avgCorrectness.toFixed(1)),
      questionWiseScore: interview.questions
    });

  } catch (error) {
    return res.status(500).json({message:`failed to find currentUser Interview report ${error}`})
  }
}




