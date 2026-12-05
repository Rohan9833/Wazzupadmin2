// models/SessionModel.js
const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema({
  phoneNumber: { type: String, required: true },
  currentQuestionIndex: { type: Number, default: 0 },
  answers: [
    {
      questionId: mongoose.Schema.Types.ObjectId,
      answer: String
    }
  ],
  isComplete: { type: Boolean, default: false },
  finalScore: Number,
  expiredQuestions: []
}, { timestamps: true });

module.exports = mongoose.model("QuestionSession", sessionSchema);

