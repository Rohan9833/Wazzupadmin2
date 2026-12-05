const mongoose = require("mongoose");
 
const UserSessionSchema = new mongoose.Schema({
  phone: { type: String, required: true },
  signInAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
  expiresAt: { type: Date, required: true },
});
 
 
 
const UserSessionModel = mongoose.model("UserSession", UserSessionSchema);
 
module.exports = UserSessionModel;
 
 
