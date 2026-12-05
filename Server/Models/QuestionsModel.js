const mongoose = require("mongoose");

const QuestionModel = new mongoose.Schema({
  QuestionName: String,
  Options: [
    {
      answer: {
        type: String,
        required: true,
      },
      isCorrect: {
        type: Boolean,
        default: false,
      },
    },
  ],
  SubjectiveAns: String,
  Type: String,
  QuizEnd: String,
  RefrenceAnswer: String,
  QuestionType: String,
  Score: Number,
  Timer: Number
},{timestamps: true});

const Questions = mongoose.model("Question",QuestionModel);

module.exports = Questions
