// marketing/quiz — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const QuestionModel = require("../Models/QuestionsModel");
const Session = require("../Models/QuestionSession");
const socket = require("../WebSocket");
const API_KEY = process.env.API_KEY;
const axios = require("axios");
const m_waSend = require("../lib/waSend");

async function sendQuestion(user, index, messages, statuses) {
  const io = socket.getIo();
  const question = await QuestionModel.findOne().skip(index).limit(1);
  if (!question) {
    return m_waSend.sendWhatsAppText(user, "No more questions.", messages, statuses);
  }

  if (question.Type === "Button") {
    const buttons = question.Options.map((opt) => ({
      type: "reply",
      reply: { id: opt.answer, title: opt.answer },
    }));
    const statusId = await m_waSend.sendWhatsAppButtons(
      user,
      `${question.QuestionName}   ⏱️${question.Timer}s   ${question.Score} Points`,
      buttons,
      messages,
      statuses
    );
    //---------------Save Admin Response start -------------------
    console.log("Statuses_id", statuses?.id);
    let existingDoc = await Whatsapp.findOne({ From: user });
    const timestamp = messages?.timestamp;
    const userType = "Admin";

    let body = "**$$Interactive Button$$**"; // default

    const newMessage = {
      timestamp: timestamp,
      body,
      id: messages.id,
      statusId: statusId || "",
      userType,
      interactiveMsg: {
        type: "button",
        body: {
          text: `${question.QuestionName}   ⏱️${question.Timer}s   ${question.Score} Points`,
        },
        action: { buttons },
      },
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    //---------------Save Admin Response End -------------------
  } else if (question.Type === "List") {
    const rows = question.Options.map((opt) => ({
      id: opt.answer,
      title: opt.answer,
      description: "",
    }));
    const statusId = await m_waSend.sendWhatsAppList(
      user,
      `${question.QuestionName}   ⏱️${question.Timer}s  ${question.Score} Points`,
      rows,
      messages,
      statuses
    );
    //---------------Save Admin Response start -------------------
    let existingDoc = await Whatsapp.findOne({ From: user });
    const timestamp = messages?.timestamp;
    const userType = "Admin";

    let body = "**$$Interactive List$$**"; // default

    const newMessage = {
      timestamp: timestamp,
      body,
      id: messages.id,
      statusId: statusId || "",
      userType,
      interactiveMsg: {
        type: "list",
        body: {
          text: `${question.QuestionName}   ⏱️${question.Timer}s  ${question.Score} Points`,
        },
        action: {
          button: "Select",
          sections: [
            {
              title: "Options",
              rows,
            },
          ],
        },
      },
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    //---------------Save Admin Response End -------------------
  } else if (question.Type === "Subjective") {
    // Normal text — user replies in a separate message
    const statusId = await m_waSend.sendWhatsAppText(
      user,
      `${question.QuestionName}   ⏱️${question.Timer}s ${question.Score} Points\n\nPlease type your answer below:`,
      messages,
      statuses
    );
    //---------------Save Admin Response start -------------------
    let existingDoc = await Whatsapp.findOne({ From: user });
    const timestamp = messages?.timestamp;
    const userType = "Admin";

    const newMessage = {
      timestamp: timestamp,
      body: `${question.QuestionName}   ⏱️${question.Timer}s ${question.Score} Points\n\nPlease type your answer below:`,
      id: messages.id,
      statusId: statusId || "",
      userType,
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    //---------------Save Admin Response End -------------------
  } else {
    const statusId = await m_waSend.sendWhatsAppText(
      user,
      `${question.QuestionName}   ⏱️${question.Timer}s`,
      messages,
      statuses,
      messages,
      statuses
    );
    //---------------Save Admin Response start -------------------
    let existingDoc = await Whatsapp.findOne({ From: user });
    const timestamp = messages?.timestamp;
    const userType = "Admin";

    const newMessage = {
      timestamp: timestamp,
      body: `${question.QuestionName}   ⏱️${question.Timer}s ${question.Score} Points\n\nPlease type your answer below:`,
      id: messages.id,
      statusId: statusId || "",
      userType,
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    //---------------Save Admin Response End -------------------
  }
}

async function main(Score, Type, RefAns, UserAns) {
  try {
    const prompt = `
You are a strict quiz grader. Evaluate the user's answer against the reference answer and assign a score (${Score}–4) based on these rules:

For LIST-BASED questions:
- 4 pts: Exactly 2 correct items from the reference list.  
- 3 pts: 1 fully correct + 1 partially correct (e.g., "stomach pain" instead of "abdominal pain").  
- 2 pts: Only 1 correct item.  
- 1 pt: Related but incorrect (e.g., "headache").  
- 0 pts: Completely wrong/irrelevant.  

For MECHANISM-BASED questions:  
- 4 pts: Complete, exact mechanism.  
- 3 pts: Minor omission (e.g., missing "glucose-dependent").  
- 2 pts: Partial correctness (e.g., only mentions insulin, not glucagon).  
- 1 pt: Vague but related (e.g., "lowers blood sugar").  
- 0 pts: Incorrect/irrelevant.  

Output: ONLY the number (0–4). No explanations.

---
Question Type: ${Type}
Reference Answer: ${RefAns}
User's Answer: ${UserAns}
Score:
    `;

    const requestBody = {
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
    };

    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${API_KEY}`,
      requestBody,
      { headers: { "Content-Type": "application/json" } }
    );

    // Extract score from the response text
    const generatedText =
      response.data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    const score = parseInt(generatedText, 10);

    if (isNaN(score)) {
      throw new Error(`Invalid score returned: ${generatedText}`);
    }

    return score;
  } catch (error) {
    console.error("Error:", error.message);
    console.error("Response Data:", error.response?.data || error);
    return 0; // default to 0 points on error
  }
}

async function finalizeQuestionnaire(session, messages, statuses) {
  let totalScore = 0;
  const breakdown = [];
  const io = socket.getIo();

  // ✅ 1. Handle answered questions
  for (const ans of session.answers || []) {
    const question = await QuestionModel.findById(ans.questionId);
    if (!question) continue;

    let points = 0;

    if (question.Type === "Subjective") {
      points = await main(
        question.Score,
        question.QuestionType,
        question.RefrenceAnswer,
        ans.answer
      );
    } else {
      const correctOption = question.Options.find(
        (opt) => opt.isCorrect === true
      );
      if (correctOption && ans.answer === correctOption.answer) {
        points = question.Score || 1;
      }
    }

    totalScore += points;

    // Extract "1." etc from QuestionName
    const match = question.QuestionName?.match(/^(\d+)\./);
    const questionNumber = match ? match[1] : "";

    breakdown.push({
      questionId: question._id,
      questionNumber,
      questionText: question.QuestionName,
      userAnswer: ans.answer,
      pointsAwarded: points,
      maxPoints: question.Score || 1,
      status: "answered",
    });
  }

  // ✅ 2. Handle expired questions (only IDs, no answers)
  for (const qid of session.expiredQuestions || []) {
    const questionId = qid.$oid || qid; // handle raw ObjectId vs {$oid:""}
    const question = await QuestionModel.findById(questionId);
    if (!question) continue;

    const match = question.QuestionName?.match(/^(\d+)\./);
    const questionNumber = match ? match[1] : "";

    breakdown.push({
      questionId: question._id,
      questionNumber,
      questionText: question.QuestionName,
      userAnswer: null, // no answer
      pointsAwarded: 0, // expired = 0 points
      maxPoints: question.Score || 1,
      status: "expired",
    });
  }

  // ✅ Save to DB
  session.finalScore = totalScore;
  session.breakdown = breakdown;
  await session.save();

  // ✅ Sort breakdown by question number
  breakdown.sort((a, b) => Number(a.questionNumber) - Number(b.questionNumber));

  // ✅ User lookup
  const user = await Whatsapp.findOne({
    From: String(session.phoneNumber).startsWith("91")
      ? session.phoneNumber
      : `91${session.phoneNumber}`,
  });

  const name = user?.profile || "User";

  // ✅ WhatsApp message
  let message = `Hi ${name}, here is your quiz result:\n\n`;
  for (const b of breakdown) {
    message += `${b.questionNumber || "Q"}: ${b.pointsAwarded}/${b.maxPoints}`;
    if (b.status === "expired") message += " (Times Up)";
    message += "\n";
  }
  message += `\nTotal Score: ${totalScore}`;
  message += `\n\n*Get Your WhatsApp Chatbot @ ₹ 6666*`;
  // await sendWhatsAppText(session.phoneNumber, `${message}`);

  const statusId = await m_waSend.sendWhatsAppButtons(
    session.phoneNumber,
    `${message}`,
    [
      {
        type: "reply",
        reply: {
          id: "discuss_chatbot", // unique identifier
          title: "Let's Discuss", // button text (max 20 chars)
        },
      },
    ],
    messages,
    statuses
  );
  //---------------Save Admin Response start -------------------
  let existingDoc = await Whatsapp.findOne({ From: session.phoneNumber });
  const timestamp = messages?.timestamp;
  const userType = "Admin";

  let body = "**$$Interactive Button$$**"; // default

  const newMessage = {
    timestamp: timestamp,
    body,
    id: messages.id,
    statusId: statusId || "",
    userType,
    interactiveMsg: {
      type: "button",
      body: {
        text: message,
      },
      action: {
        buttons: [
          {
            type: "reply",
            reply: {
              id: "discuss_chatbot", // unique identifier
              title: "Let's Discuss", // button text (max 20 chars)
            },
          },
        ],
      },
    },
  };
  if (existingDoc) {
    existingDoc.lastTimeStamp = timestamp;
    existingDoc.Messages.push(newMessage);
    existingDoc.msgCount.push(newMessage);
    const data = await existingDoc.save();
    io.emit("UpdateMsg", data);
    io.emit("StatusChange", data);
  }
  //---------------Save Admin Response End -------------------
}

async function startQuestionTimer(
  sessionId,
  questionIndex,
  from,
  messages,
  statuses
) {
  const io = socket.getIo();
  const question = await QuestionModel.findOne().skip(questionIndex).limit(1);
  if (!question?.Timer) return;

  const totalQuestions = await QuestionModel.countDocuments();

  setTimeout(async () => {
    // Atomic check to prevent double send
    const updatedSession = await Session.findOneAndUpdate(
      {
        _id: sessionId,
        currentQuestionIndex: questionIndex,
        "answers.questionId": { $ne: question._id },
        expiredQuestions: { $ne: question._id },
      },
      {
        $push: { expiredQuestions: question._id },
      },
      { new: true }
    );

    if (!updatedSession) return; // Already answered or expired

    const statusId = await m_waSend.sendWhatsAppText(
      from,
      "⏳ Time's UP. The response will not be considered.",
      messages,
      statuses
    );
    //---------------Save Admin Response start -------------------
    let existingDoc = await Whatsapp.findOne({ From: from });
    const timestamp = messages?.timestamp;
    const userType = "Admin";

    const newMessage = {
      timestamp: timestamp,
      body: "⏳ Time's UP. The response will not be considered.",
      id: messages.id,
      statusId: statusId || "",
      userType,
    };
    if (existingDoc) {
      existingDoc.lastTimeStamp = timestamp;
      existingDoc.Messages.push(newMessage);
      existingDoc.msgCount.push(newMessage);
      const data = await existingDoc.save();
      io.emit("UpdateMsg", data);
      io.emit("StatusChange", data);
    }
    //---------------Save Admin Response End -------------------

    setTimeout(async () => {
      if (updatedSession.currentQuestionIndex < totalQuestions - 1) {
        updatedSession.currentQuestionIndex += 1;
        await updatedSession.save();

        await sendQuestion(
          from,
          updatedSession.currentQuestionIndex,
          messages,
          statuses
        );
        startQuestionTimer(
          sessionId,
          updatedSession.currentQuestionIndex,
          from,
          messages,
          statuses
        );
      } else {
        updatedSession.isComplete = true;
        await updatedSession.save();
        const statusId = await m_waSend.sendWhatsAppText(
          from,
          "Quiz Completed. Thank you",
          messages,
          statuses
        );
        //---------------Save Admin Response start -------------------
        let existingDoc = await Whatsapp.findOne({ From: from });
        const timestamp = messages?.timestamp;
        const userType = "Admin";

        const newMessage = {
          timestamp: timestamp,
          body: "Quiz Completed. Thank you",
          id: messages.id,
          statusId: statusId || "",
          userType,
        };
        if (existingDoc) {
          existingDoc.lastTimeStamp = timestamp;
          existingDoc.Messages.push(newMessage);
          existingDoc.msgCount.push(newMessage);
          const data = await existingDoc.save();
          io.emit("UpdateMsg", data);
          io.emit("StatusChange", data);
        }
        //---------------Save Admin Response End -------------------

        finalizeQuestionnaire(updatedSession, messages, statuses);
      }
    }, 2000);
  }, question.Timer * 1000);
}

const handleAddQuestions = async (req, res) => {
  try {
    const { adminId } = req.params;
    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const {
      QuestionName,
      Options,
      Type,
      Score,
      RefrenceAnswer,
      QuestionType,
      Timer,
    } = req.body;

    await QuestionModel.create({
      QuestionName: QuestionName,
      Options: Options,
      Type: Type,
      Score: Score,
      RefrenceAnswer: RefrenceAnswer,
      QuestionType: QuestionType,
      Timer: Timer,
    });
    return res.status(200).json({
      success: true,
      message: "Question Added Success",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: error.message,
    });
  }
};

const handleGetQuizReports = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { page = 1, limit = 20 } = req.query;
    const skip = (page - 1) * limit;

    // Check admin
    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    // Fetch quiz data
    const QuizData = await Session.find({})
      .skip(skip)
      .limit(Number(limit))
      .lean();

    // Collect all phoneNumbers & questionIds for batch fetching
    const phoneNumbers = QuizData.map((q) => q.phoneNumber);
    const allQuestionIds = QuizData.flatMap(
      (q) => q.answers?.map((a) => a.questionId) || []
    );

    // Fetch all Whatsapp & Questions in one go
    const whatsappMap = await Whatsapp.find({ From: { $in: phoneNumbers } })
      .select("Name From profile -_id")
      .lean()
      .then((data) => {
        const map = {};
        data.forEach((w) => {
          map[w.From] = w;
        });
        return map;
      });

    const questionMap = await QuestionModel.find({
      _id: { $in: allQuestionIds },
    })
      .select("QuestionName")
      .lean()
      .then((data) => {
        const map = {};
        data.forEach((q) => {
          map[q._id.toString()] = q.QuestionName;
        });
        return map;
      });

    // Merge whatsapp data + question names
    const QuizDataWithMerged = QuizData.map((q) => {
      const whatsappInfo = whatsappMap[q.phoneNumber] || {};
      const answersWithNames = (q.answers || []).map((a) => ({
        ...a,
        QuestionName: questionMap[a.questionId] || null,
      }));
      return {
        ...q,
        ...whatsappInfo,
        answers: answersWithNames,
      };
    });

    const totalCount = await Session.countDocuments();

    return res.status(200).json({
      success: true,
      message: "Paginated Data Success",
      QuizData: QuizDataWithMerged,
      totalCount,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: error.message,
    });
  }
};

Object.assign(module.exports, {
  sendQuestion,
  main,
  finalizeQuestionnaire,
  startQuestionTimer,
  handleAddQuestions,
  handleGetQuizReports
});
