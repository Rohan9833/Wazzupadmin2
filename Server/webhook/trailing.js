// webhook/trailing.js — inside-if(messages) tail of webhook.js (phase 2d): template-button
// save, user-input extraction, quiz handling. No behaviour change; top-level returns
// signal the dispatcher (bare return -> 'exit'; res.status().send() -> ctx.respond()).
const QuestionModel = require("../Models/QuestionsModel");
const Session = require("../Models/QuestionSession");
const m_quiz = require("../marketing/quiz");
const m_waSend = require("../lib/waSend");

const handleTrailing = async (ctx) => {
  const { ACTIVE_PHONE_ID, ACTIVE_SYSTEMTOKEN, Whatsapp, io, messages, mode, statuses, value, from , tenant} = ctx;
  let userInput = null;
if (messages?.button?.payload) {
        let existingDoc = await Whatsapp.findOne({ From: messages.from });
        const timestamp = messages?.timestamp;
        const userType = messages?.from === "919820770814" ? "Admin" : "User";
        const newMessage = {
          timestamp: timestamp,
          body: messages?.button?.payload,
          id: messages.id,
          statusId: (statuses && statuses?.id) || "",
          userType,
          ...(messages?.context && {
            interactiveMsg: {
              id: messages?.context?.id,
              reply: messages?.interactive,
            },
          }),
        };
        if (existingDoc) {
          existingDoc.lastTimeStamp = timestamp;
          existingDoc.Messages.push(newMessage);
          existingDoc.msgCount.push(newMessage);
          const data = await existingDoc.save();
          io.emit("UpdateMsg", data);
          io.emit("StatusChange", data);
        }
      }


      // Extract user input from different WhatsApp message types
      
if (messages.type === "interactive") {
        if (messages.interactive?.type === "list_reply") {
          userInput = messages.interactive.list_reply?.title;
        } else if (messages.interactive?.type === "button_reply") {
          userInput = messages.interactive.button_reply?.title;
        }
      }
if (messages?.button?.payload) {
        userInput = messages?.button?.payload;
      }

      console.log("UserInput", userInput);
      console.log("From", from);

      
if (userInput) {
        const from = messages.from;

        //Request Demo
        if (
          messages?.button?.payload === "Request Demo" ||
          messages?.interactive?.button_reply?.title?.trim() ===
            "Request Demo" ||
          messages?.button?.payload === "Let's Discuss" ||
          messages?.interactive?.button_reply?.title?.trim() === "Let's Discuss"
        ) {
          await m_waSend.sendWhatsAppMessage(
            messages,
            value,
            `Our team will reach out to you shortly.`,
            { mode, PHONE_ID: ACTIVE_PHONE_ID, SYSTEMTOKEN: ACTIVE_SYSTEMTOKEN, tenant, flowIds: tenant?.flowIds }
          );
        }

        let bodyText = `
RxPL Subscription Charges are as below:

1 Month   @ ₹ 25,000
3 Months  @ ₹ 50,000
6 Months  @ ₹ 75,000
1 Year    @ ₹ 1,25,000`;

        if (messages?.button?.payload === "Subscription Charges?") {
          const statusId = await m_waSend.sendWhatsAppButtons(
            from,
            bodyText,
            [
              {
                type: "reply",
                reply: {
                  id: "check_subscription", // unique identifier
                  title: "Request Demo", // button text (max 20 chars)
                },
              },
            ],
            messages,
            statuses
          );
          const profile = value?.contacts[0]?.profile?.name;
          const timestamp = messages.timestamp;
          const userType = "Admin";
          let existingDoc = await Whatsapp.findOne({ From: from });

          const newMessage = {
            timestamp: timestamp,
            body: bodyText,
            id: messages.id,
            userType,
            statusId: statusId || "",
          };

          if (existingDoc) {
            existingDoc.lastTimeStamp = timestamp;
            existingDoc.profile = profile;
            existingDoc.Messages.push(newMessage);
            existingDoc.msgCount.push(newMessage);
            const data = await existingDoc.save();
            io.emit("UpdateMsg", data);
            io.emit("StatusChange", data);
          } else {
            // Create new doc
            const data = await Whatsapp.create({
              profile: profile,
              From: from,
              lastTimeStamp: timestamp,
              Messages: [newMessage],
              msgCount: [newMessage],
              To: value?.metadata?.display_phone_number || "",
            });
            //const data = await existingDoc.save();
            io.emit("UpdateMsg", data);
            io.emit("StatusChange", data);
          }
        }

        // Start questionnaire
        if (
          messages?.interactive?.button_reply?.title?.trim() ===
            "Try Semaglutide Quiz" ||
          messages?.button?.payload === "Try Semaglutide Quiz" ||
          messages?.text?.body === "@"
        ) {
          await Session.deleteOne({ phoneNumber: from });
          await Session.create({ phoneNumber: from, currentQuestionIndex: 0 });
          await m_quiz.sendQuestion(
            from,
            0,
            messages,
            (statuses && statuses?.id) || ""
          );
          const session1 = await Session.findOne({
            phoneNumber: from,
            isComplete: false,
          });
          m_quiz.startQuestionTimer(
            session1._id,
            session1.currentQuestionIndex,
            from,
            messages,
            statuses
          );
          return ctx.respond(200, "Questionnaire started");
        }

        // Continue questionnaire
        const session = await Session.findOne({
          phoneNumber: from,
          isComplete: false,
        });
        const totalQuestions = await QuestionModel.countDocuments();

        if (session) {
          const currentQuestion = await QuestionModel.findOne()
            .skip(session.currentQuestionIndex)
            .limit(1);

          if (!currentQuestion) {
            return ctx.respond(404, "Question not found");
          }

          if (userInput) {
            const expired = session.expiredQuestions?.some((id) =>
              id.equals(currentQuestion._id)
            );
            const alreadyAnswered = session.answers?.some((a) =>
              a.questionId.equals(currentQuestion._id)
            );

            if (!expired && !alreadyAnswered) {
              session.answers.push({
                questionId: currentQuestion._id,
                answer: userInput,
              });
              await session.save();

              // Only move on if still on same question
              if (session.currentQuestionIndex < totalQuestions - 1) {
                session.currentQuestionIndex += 1;
                await session.save();

                await m_quiz.sendQuestion(
                  from,
                  session.currentQuestionIndex,
                  messages,
                  statuses
                );
                m_quiz.startQuestionTimer(
                  session._id,
                  session.currentQuestionIndex,
                  from,
                  messages,
                  statuses
                );
              } else {
                session.isComplete = true;
                await session.save();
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
                await m_quiz.finalizeQuestionnaire(session, messages, statuses);
              }
            }
          }

          return ctx.respond(200, "Processed");
        }
      }
};

module.exports = handleTrailing;
