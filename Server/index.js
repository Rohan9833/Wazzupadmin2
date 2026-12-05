require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser'); // portal auth cookie (chunk 1)
const dotenv = require('dotenv');
const http = require('http');
const colors = require('colors');
const connectDB = require("./config/db");
const { loggerMiddleware } = require("./Bucket/Logger");
const path = require('path');
const socket = require('./WebSocket');
const { connectDatabases } = require('./config/multidb');
// Load environment variables
dotenv.config();

// Connect to database
//connectDB();
connectDatabases();
const app = express();


const server = http.createServer(app);

// WebSocket initialization
const io = socket.init(server); 
require("./cron/sessionCron.js")
/*io.on("connection", (socket) => {
    console.log("User connected ", socket.id);

    socket.on("send_message", (data) => {
        console.log("Message Received ", data);
        io.emit("receive_message", data);
    });
});
*/
// Middleware
app.use(loggerMiddleware); // Place early for complete logging
/*
app.use(cors({
    origin: [
        'https://wazzup.digilateral.com',   // Your frontend domain
        'http://localhost:3000',            // Local development
        'https://dummy.digilateral.com'     // Your backend domain
    ],
    credentials: true
})); */

app.use(cors())
app.use(cookieParser()); // portal auth cookie (chunk 1) — must run before PortalRoute
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
/*app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf.toString();
    },
  })
);
*/
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use("/s3_uploads", express.static(path.join(__dirname, "s3_uploads")));
app.use(express.static(path.join(__dirname, 'public')));

// Serve frontend static files (optional - if hosting frontend from backend)
// const buildPath = path.join(__dirname, '../frontend/dist');
// app.use(express.static(buildPath));

// API Routes
const AdminRoute = require("./routes/AdminRoute");
const PortalRoute = require("./routes/PortalRoute");
//const MrRoute = require("./routes/MrRoute");

// Early logging for Flow endpoints to debug timeout issues
app.use('/api/admin/create-sign-in', (req, res, next) => {
    console.log("⚡ REQUEST ARRIVED at /api/admin/create-sign-in -", new Date().toISOString());
    next();
});


app.use('/api', PortalRoute);
app.use('/api/admin', AdminRoute);

//app.use('/api/mr', MrRoute);
app.set('trust proxy', true);
// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'OK',
        message: 'Wazzup Backend is running',
        timestamp: new Date().toISOString()
    });
});

app.get("/", (req, res) => {
    res.send("Welcome to Wazzup Backend")
});

// Catch-all route for frontend (uncomment if serving frontend from backend)
// app.get('*', (req, res) => {
//     res.sendFile(path.join(buildPath, 'index.html'), (err) => {
//         if (err) {
//             console.error("Error serving index.html:", err);
//             res.status(500).send("Error loading application");
//         }
//     });
// });

// Error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ 
        message: 'Something went wrong!',
        error: process.env.NODE_ENV === 'production' ? {} : err
    });
});

// Handle 404 routes
/*app.use((req, res) => {
    res.status(404).json({ message: 'Route not found' });
});*/

const port = process.env.PORT || 7821;
server.listen(port, () => {
    console.log(`Server is Running on http://localhost:${port}`.bgCyan.black);
});
