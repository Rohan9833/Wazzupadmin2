const mongoose = require("mongoose");

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URL, {
            // Keep connections alive - prevents cold start delays that cause
            // WhatsApp Flow "Something went wrong" errors (10s timeout)
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 30000,
            maxPoolSize: 20,
            minPoolSize: 5,
            maxIdleTimeMS: 60000,
            heartbeatFrequencyMS: 10000,
        });
        console.log(`MothersDay-SERVER Successfully Connected to Mongodb Atlas Database...`.bgYellow.black);
        
        // Keep the connection warm by pinging every 30 seconds
        // This prevents the first Flow request from timing out due to cold connection
        setInterval(async () => {
            try {
                await mongoose.connection.db.admin().ping();
            } catch (e) {
                console.log("MongoDB ping failed:", e.message);
            }
        }, 30000);
        
    } catch (err) {
        console.log(`Mongo server ${err}`.bgRed.white);
        console.log(`MothersDay-SERVER Failed to connect to Database...`.bgRed.black);
    }
}
module.exports = connectDB;
