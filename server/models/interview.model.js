import mongoose from "mongoose";

const questionsSchema = new mongoose.Schema({
  question: String,
  type: { type: String, enum: ["behavioral", "technical", "coding"], default: "technical" },
  difficultyLevel: { type: Number, min: 1, max: 5, default: 2 },
  difficulty: String, // legacy
  timeLimit: Number, // legacy or for per-question time limits
  answer: String,
  feedback: String,
  score: { type: Number, default: 0 },
  confidence: { type: Number, default: 0 },
  communication: { type: Number, default: 0 },
  correctness: { type: Number, default: 0 },
  codeSubmission: {
    code: String,
    language: String,
    testResults: mongoose.Schema.Types.Mixed
  }
})

const interviewSchema = new mongoose.Schema({
    userId:{
        type:mongoose.Schema.Types.ObjectId,
        ref:"User",
        required:true
    },
    version: { type: Number, default: 1 }, // version 1 is legacy 5-question flow, version 2 is adaptive time-based
    duration: { type: Number }, // in minutes
    startTime: { type: Date },
    role:{
        type:String,
        required:true
    },
    experience:{
        type:String,
        required:true
    },
    mode:{
        type:String,
        enum:["HR" ,"Technical"],
        required:true
    },
    resumeText:{
     type:String
    },
    topicMap: { type: mongoose.Schema.Types.Mixed },
    coveredTopics: [{ type: String }],
    questions:[questionsSchema],

    finalScore: { type: Number, default: 0 },

    status: {
      type: String,
      enum: ["Incompleted", "completed"],
      default: "Incompleted",
    }
},{timestamps:true})

const Interview = mongoose.model("Interview" , interviewSchema)


export default Interview