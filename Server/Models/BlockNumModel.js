const mongoose = require("mongoose");

const BlockSchema = new mongoose.Schema({
    BlockNumber:[{
        MobileNo: String,
        isBlock: Boolean
    }]
})

const BlockModel = mongoose.model("BlockNo",BlockSchema);
module.exports = BlockModel;

