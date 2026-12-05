// doctor/demoVideo — split from AdminController (phase 2, no behaviour change)
const VideoAccess = require("../Models/VideoAccess.js");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");


const getRealClientIP = (req) => {
  // Check proxy headers in order of preference
  const forwardedFor = req.headers['x-forwarded-for'];
  const realIP = req.headers['x-real-ip'];
  const cfConnectingIP = req.headers['cf-connecting-ip']; // Cloudflare
  const originalIP = req.headers['x-original-forwarded-for'];
  
  // x-forwarded-for can contain multiple IPs (client, proxy1, proxy2)
  // The first one is usually the real client IP
  if (forwardedFor) {
    const ips = forwardedFor.split(',').map(ip => ip.trim());
    console.log('🔍 X-Forwarded-For IPs:', ips);
    return normalizeIP(ips[0]); // First IP is usually the client
  }
  
  // Check other proxy headers
  if (realIP) {
    console.log('🔍 X-Real-IP:', realIP);
    return normalizeIP(realIP);
  }
  
  if (cfConnectingIP) {
    console.log('🔍 CF-Connecting-IP:', cfConnectingIP);
    return normalizeIP(cfConnectingIP);
  }
  
  if (originalIP) {
    console.log('🔍 X-Original-Forwarded-For:', originalIP);
    return normalizeIP(originalIP);
  }
  
  // Fallback to req.ip or connection IP
  const fallbackIP = req.ip || req.connection.remoteAddress || 'unknown';
  console.log('🔍 Fallback IP:', fallbackIP);
  return normalizeIP(fallbackIP);
};

const normalizeIP = (ip) => {
  if (!ip || ip === 'unknown') return 'unknown';
  
  // Convert IPv4-mapped IPv6 addresses to IPv4
  if (ip.startsWith('::ffff:')) {
    return ip.substring(7);
  }
  
  // Convert IPv6 localhost to IPv4 localhost  
  if (ip === '::1') {
    return '127.0.0.1';
  }
  
  return ip;
};

const generateDemoVideoLink = async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    const clientIP = getRealClientIP(req);

    console.log(`🌐 Real Client IP: ${clientIP}`);

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Phone number is required'
      });
    }

    // Generate unique tokens
    const uniqueToken = crypto.randomBytes(32).toString('hex');
    const deviceSessionToken = crypto.randomBytes(32).toString('hex'); // Session token

    // Check if user already has an active video access
    const existingAccess = await VideoAccess.findOne({
      phoneNumber: phoneNumber,
      isActive: true,
      expiresAt: { $gt: new Date() }
    });

    if (existingAccess) {
      // Return existing link with session token
      const videoUrl = `https://febutazchampions.digilateral.com/api/admin/demo/${existingAccess.uniqueToken}?session=${existingAccess.deviceSessionToken}`;
      
      return res.json({
        success: true,
        message: 'Demo video link generated',
        videoUrl: videoUrl,
        remainingViews: existingAccess.maxViews - existingAccess.viewCount,
        expiresAt: existingAccess.expiresAt
      });
    }

    const expiresAt = new Date(Date.now() + 24*60*60*1000);
    // Create new video access record
    const videoAccess = new VideoAccess({
      phoneNumber: phoneNumber,
      ipAddress: clientIP,
      uniqueToken: uniqueToken,
      deviceSessionToken: deviceSessionToken,
      viewCount: 0,
      maxViews: 5,
      isActive: true,
      firstAccessTime: null // Will be set on first video access
    });

    await videoAccess.save();
    
        const savedRecord = await VideoAccess.findOne({ uniqueToken: uniqueToken });
    console.log(`🔍 Verification - Record saved successfully:`, !!savedRecord);
    if (savedRecord) {
      console.log(`   Saved uniqueToken: ${savedRecord.uniqueToken}`);
      console.log(`   Saved deviceSessionToken: ${savedRecord.deviceSessionToken}`);
      console.log(`   Saved isActive: ${savedRecord.isActive}`);
      console.log(`   Saved expiresAt: ${savedRecord.expiresAt}`);
    }
	

    // Generate secure video URL with session token
    const videoUrl = `https://febutazchampions.digilateral.com/api/admin/demo/${uniqueToken}?session=${deviceSessionToken}`;

    console.log(`✅ Demo video link generated for ${phoneNumber}: ${videoUrl}`);

    res.json({
      success: true,
      message: 'Demo video link generated successfully',
      videoUrl: videoUrl,
      remainingViews: 5,
      expiresAt: videoAccess.expiresAt
    });

  } catch (error) {
    console.error('❌ Error generating demo video link:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to generate video link',
      error: error.message
    });
  }
};

const serveDemoVideo = async (req, res) => {
  try {
    const { token } = req.params;
    const sessionToken = req.query.session;
    const clientIP = getRealClientIP(req);
    const userAgent = req.get('User-Agent') || 'unknown';

    console.log(`🔍 Video stream request - Token: ${token}, Session: ${sessionToken}, IP: ${clientIP}`);

    if (!sessionToken) {
      return res.status(403).send('Unauthorized: Missing session token');
    }

    // Find video access record with BOTH token and session
    const videoAccess = await VideoAccess.findOne({
      uniqueToken: token,
      deviceSessionToken: sessionToken, // Must match session token
      isActive: true,
      expiresAt: { $gt: new Date() }
    });

    if (!videoAccess) {
      console.log(`❌ Access denied - Invalid token or session`);
      return res.status(403).send(`
        <html>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h2>🚫 Access Denied</h2>
            <p>This video can only be viewed from the original device that generated the link.</p>
            <p style="font-size: 12px; color: #999; margin-top: 20px;">
              Security: Session validation failed
            </p>
          </body>
        </html>
      `);
    }

    // Check view limit
    if (videoAccess.viewCount >= videoAccess.maxViews) {
      return res.status(403).send(`
        <html>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h2>⏰ View Limit Exceeded</h2>
            <p>You have reached the maximum number of views for this video.</p>
          </body>
        </html>
      `);
    }

    const videoPath = path.join(__dirname, '../uploads/demo-video.mp4');

    if (!fs.existsSync(videoPath)) {
      return res.status(404).send('Video file not found');
    }

    // Set first access time if this is the first view
    if (!videoAccess.firstAccessTime) {
      videoAccess.firstAccessTime = new Date();
    }

    // Increment view count
    videoAccess.viewCount += 1;
    videoAccess.viewHistory.push({
      viewedAt: new Date(),
      ipAddress: clientIP,
      userAgent: userAgent
    });

    await videoAccess.save();

    console.log(`✅ Video served: ${videoAccess.phoneNumber} (View ${videoAccess.viewCount}/${videoAccess.maxViews})`);
    console.log(`   IP: ${clientIP}`);

    // Stream video with range support
    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = (end - start) + 1;
      const file = fs.createReadStream(videoPath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Content-Type-Options': 'nosniff'
      };
      res.writeHead(206, head);
      file.pipe(res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Content-Type-Options': 'nosniff'
      };
      res.writeHead(200, head);
      fs.createReadStream(videoPath).pipe(res);
    }

  } catch (error) {
    console.error('❌ Error serving demo video:', error);
    res.status(500).send('Server error');
  }
};

const serveDemoVideoPage = async (req, res) => {
  
    try {
    const { token } = req.params;
    const sessionToken = req.query.session;

    console.log(`🔍 Page access - Token: ${token}, Session: ${sessionToken}`);

    if (!sessionToken) {
      console.log(`❌ Missing session token`);
      return res.status(403).send(`
        <html>
          <head><title>Invalid Link</title></head>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h2>❌ Invalid Link</h2>
            <p>This link is incomplete or corrupted.</p>
          </body>
        </html>
      `);
    }

    console.log(`🔍 Searching for video access with:`);
    console.log(`   uniqueToken: ${token}`);
    console.log(`   deviceSessionToken: ${sessionToken}`);
    console.log(`   isActive: true`);
    console.log(`   expiresAt: > ${new Date()}`);

    // 🔥 ADD DETAILED DATABASE SEARCH
    const videoAccess = await VideoAccess.findOne({
      uniqueToken: token,
      deviceSessionToken: sessionToken,
      isActive: true,
      expiresAt: { $gt: new Date() }
    });

    console.log(`🔍 Database search result:`, videoAccess ? 'FOUND' : 'NOT FOUND');
    
    if (videoAccess) {
      console.log(`✅ Found video access record:`);
      console.log(`   phoneNumber: ${videoAccess.phoneNumber}`);
      console.log(`   uniqueToken: ${videoAccess.uniqueToken}`);
      console.log(`   deviceSessionToken: ${videoAccess.deviceSessionToken}`);
      console.log(`   isActive: ${videoAccess.isActive}`);
      console.log(`   expiresAt: ${videoAccess.expiresAt}`);
      console.log(`   viewCount: ${videoAccess.viewCount}/${videoAccess.maxViews}`);
    } else {
      console.log(`❌ No matching record found. Checking all records for this token...`);
      
      // 🔥 DEBUG: Find any record with this token (ignore other conditions)
      const anyRecord = await VideoAccess.findOne({ uniqueToken: token });
      
      if (anyRecord) {
        console.log(`🔍 Found record with token but other conditions failed:`);
        console.log(`   uniqueToken: ${anyRecord.uniqueToken}`);
        console.log(`   deviceSessionToken: ${anyRecord.deviceSessionToken} (expected: ${sessionToken})`);
        console.log(`   isActive: ${anyRecord.isActive} (expected: true)`);
        console.log(`   expiresAt: ${anyRecord.expiresAt} (current: ${new Date()})`);
        console.log(`   Token match: ${anyRecord.uniqueToken === token}`);
        console.log(`   Session match: ${anyRecord.deviceSessionToken === sessionToken}`);
        console.log(`   Active: ${anyRecord.isActive === true}`);
        console.log(`   Not expired: ${anyRecord.expiresAt > new Date()}`);
      } else {
        console.log(`❌ No record found with this token at all`);
        
        // 🔥 DEBUG: Count total records
        const totalRecords = await VideoAccess.countDocuments();
        console.log(`📊 Total VideoAccess records in database: ${totalRecords}`);
        
        // Show recent records
        const recentRecords = await VideoAccess.find().sort({ createdAt: -1 }).limit(3);
        console.log(`🔍 Recent records:`, recentRecords.map(r => ({
          phone: r.phoneNumber,
          token: r.uniqueToken.substring(0, 10) + '...',
          session: r.deviceSessionToken?.substring(0, 10) + '...',
          active: r.isActive,
          expires: r.expiresAt
        })));
      }
    }

    if (!videoAccess) {
      return res.status(403).send(`
        <html>
          <head><title>Access Denied</title></head>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h2>🚫 Access Denied</h2>
            <p>This video link is invalid, expired, or can only be viewed from the original device.</p>
            <p style="font-size: 12px; color: #999; margin-top: 20px;">
              Debug: Record not found in database
            </p>
          </body>
        </html>
      `);
    }

    // Rest of your existing code...
    if (videoAccess.viewCount >= videoAccess.maxViews) {
      return res.status(403).send(`
        <html>
          <head><title>View Limit Reached</title></head>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h2>⏰ View Limit Reached</h2>
            <p>You have reached the maximum number of views (${videoAccess.maxViews}) for this video.</p>
          </body>
        </html>
      `);
    }

    const remainingViews = videoAccess.maxViews - videoAccess.viewCount;
    const videoStreamUrl = `/api/admin/demo/${token}/stream?session=${sessionToken}`;



   const htmlPage = `
<!DOCTYPE html>
<html>
<head>
  <title>Demo Video</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: Arial, sans-serif;
      background: #f5f5f5;
      padding: 20px;
    }
    .container {
      max-width: 800px;
      margin: 0 auto;
      background: white;
      padding: 20px;
      border-radius: 10px;
    }
    .header {
      text-align: center;
      margin-bottom: 20px;
    }
    .header h2 {
      color: #333;
      font-size: 24px;
    }
    video {
      width: 100%;
      max-width: 100%;
      border-radius: 8px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h2>Demo Video</h2>
    </div>
    
    <video controls preload="metadata" controlsList="nodownload"
           disablePictureInPicture oncontextmenu="return false;" id="demoVideo">
      <source src="${videoStreamUrl}" type="video/mp4">
      Your browser does not support the video tag.
    </video>
  </div>

  <script>
    // Security measures
    document.addEventListener('contextmenu', e => e.preventDefault());

    document.addEventListener('keydown', e => {
      if (e.key === 'F12' ||
          (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'J')) ||
          (e.ctrlKey && e.key === 'u')) {
        e.preventDefault();
        return false;
      }
    });

    // Prevent video download attempts
    const video = document.getElementById('demoVideo');
    video.addEventListener('contextmenu', e => e.preventDefault());

    // Block screenshot attempts
    document.addEventListener('keyup', e => {
      if (e.key === 'PrintScreen') {
        navigator.clipboard.writeText('');
        alert('Screenshots are disabled for this content');
      }
    });
  </script>
</body>
</html>`;
   res.send(htmlPage);

  } catch (error) {
    console.error('❌ Error serving video page:', error);
    res.status(500).send('Server error');
  }
};

const papdemo = async(req, res) =>{

    const digilateralsPhone = '919820770814'; // Replace with actual number
    const prefilledMessage = '#wazzuppapaug';
    
    // Create WhatsApp link
    const waLink = `https://wa.me/${digilateralsPhone}?text=${encodeURIComponent(prefilledMessage)}`;
    
    // Redirect to WhatsApp
    res.redirect(waLink);

}

Object.assign(module.exports, {
  getRealClientIP,
  normalizeIP,
  generateDemoVideoLink,
  serveDemoVideo,
  serveDemoVideoPage,
  papdemo
});
