const mongoose = require('mongoose');


const TemplateSchema = new mongoose.Schema({
    TemplateName: String,
    languageCode: String,
    MediaUrl: String,
    DOC: {
    type: String,
    default: () => new Date().toString()
  },
})

const TemplateModel = mongoose.model("Template",TemplateSchema);

module.exports = TemplateModel;