const mongoose = require("mongoose");

const ReplyMessage = new mongoose.Schema({
    ReplyMessages:[]
},{timestamps: true});

const ReplyModel = mongoose.model("ReplyMessage",ReplyMessage)

module.exports = ReplyModel
