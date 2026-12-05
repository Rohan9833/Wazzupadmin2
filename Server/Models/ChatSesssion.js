const mongoose = require('mongoose');

const chatSessionSchema = new mongoose.Schema({
  phoneNumber: { type: String, required: true, unique: true },
  currentNodeId: { type: String, required: true },
  flowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Flow' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ChatSession', chatSessionSchema);
