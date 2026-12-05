// doctor/analytics — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const MrModel = require("../Models/MrModel");


const getWhatsAppAnalytics = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { page = 1, limit = 100 } = req.query;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: "Admin ID is required"
      });
    }

    // Validate admin exists using AdminId field
    const adminExists = await AdminModel.findOne({ AdminId: adminId });
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found"
      });
    }

    // Convert page and limit to numbers
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    // Get total count for pagination info
    const totalRecords = await Whatsapp.countDocuments({});

    // Fetch WhatsApp data with pagination and ensure we get all nested fields
    const whatsappData = await Whatsapp.find({})
      .lean() // Convert to plain objects for better field access
      .skip(skip)
      .limit(limitNum);

    const analytics = [];

    for (const data of whatsappData) {
      const phoneNumber = data.From;
      const messages = data.Messages || [];

      // Initialize counters
      let sent = 0;        // userType: "Admin"
      let received = 0;    // userType: "User"
      let delivered = 0;   // status: "delivered"
      let service = 0;     // messageCategory: "service"
      let marketing = 0;   // messageCategory: "marketing"
      let utility = 0;     // messageCategory: "utility"
      let freeMessages = 0; // isFreeMessage: true
      let paidMessages = 0; // isFreeMessage: false
      let marketingLite = 0; // messageCategory: "Marketing – lite"
      let authentication = 0; // messageCategory: "Authentication"
      let authenticationInternational = 0; // messageCategory: "Authentication – international"
      
      // New counters for paid messages by category
      let paidMessagesDelivered = 0; // isFreeMessage: false AND status: "delivered"
      let paidMarketing = 0; // messageCategory: "marketing" AND isFreeMessage: false
      let paidMarketingLite = 0; // messageCategory: "Marketing – lite" AND isFreeMessage: false
      let paidUtility = 0; // messageCategory: "utility" AND isFreeMessage: false
      let paidAuthentication = 0; // messageCategory: "Authentication" AND isFreeMessage: false
      let paidAuthenticationInternational = 0; // messageCategory: "Authentication – international" AND isFreeMessage: false

      // Count messages based on criteria
      messages.forEach(message => {
        // Since we used .lean(), message should already be a plain object
        const msgObj = message;

        // Count sent messages (Admin)
        if (msgObj.userType === "Admin") {
          sent++;
        }

        // Count received messages (User)
        if (msgObj.userType === "User") {
          received++;
        }

        // Count delivered messages
        if (msgObj.status === "delivered") {
          delivered++;
        }

        // Count messages by category - more comprehensive checking
        const msgCategory = msgObj.messageCategory || msgObj.msgCategory || msgObj.category;
        if (msgCategory === "service") {
          service++;
        }
        if (msgCategory === "marketing") {
          marketing++;
        }
        if (msgCategory === "utility") {
          utility++;
        }

        // Count specific marketing categories
        if (msgCategory === "Marketing – lite") {
          marketingLite++;
        }
        if (msgCategory === "Authentication") {
          authentication++;
        }
        if (msgCategory === "Authentication – international") {
          authenticationInternational++;
        }

        // Count free and paid messages - check multiple possible field names and values
        const freeMsg = msgObj.isFreeMessage || msgObj.isFree || msgObj.freeMessage;
        const isPaidMessage = (freeMsg === false || freeMsg === "false" || freeMsg === 0 || freeMsg === "0");
        const isDelivered = msgObj.status === "delivered";
        
        if (freeMsg === true || freeMsg === "true" || freeMsg === 1 || freeMsg === "1") {
          freeMessages++;
        } else if (isPaidMessage) {
          paidMessages++;
          
          // Count paid messages that are also delivered
          if (isDelivered) {
            paidMessagesDelivered++;
            
            // Count paid AND delivered messages by category
            if (msgCategory === "marketing") {
              paidMarketing++;
            }
            if (msgCategory === "Marketing – lite") {
              paidMarketingLite++;
            }
            if (msgCategory === "utility") {
              paidUtility++;
            }
            if (msgCategory === "Authentication") {
              paidAuthentication++;
            }
            if (msgCategory === "Authentication – international") {
              paidAuthenticationInternational++;
            }
          }
        }
      });

      analytics.push({
        phoneNumber: phoneNumber,
        totalMessages: messages.length,
        sent: sent,
        received: received,
        delivered: delivered,
        service: service,
        marketing: marketing,
        utility: utility,
        freeMessages: freeMessages,
        paidMessages: paidMessages,
        marketingLite: marketingLite,
        authentication: authentication,
        authenticationInternational: authenticationInternational,
        // New paid message breakdowns
        paidMessagesDelivered: paidMessagesDelivered,
        paidMarketing: paidMarketing,
        paidMarketingLite: paidMarketingLite,
        paidUtility: paidUtility,
        paidAuthentication: paidAuthentication,
        paidAuthenticationInternational: paidAuthenticationInternational
      });
    }

    // Calculate pagination info
    const totalPages = Math.ceil(totalRecords / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    return res.status(200).json({
      success: true,
      message: "WhatsApp analytics fetched successfully",
      data: analytics,
      pagination: {
        currentPage: pageNum,
        totalPages: totalPages,
        totalRecords: totalRecords,
        limit: limitNum,
        hasNextPage: hasNextPage,
        hasPrevPage: hasPrevPage
      },
      currentPageCount: analytics.length
    });

  } catch (error) {
    console.error("Error fetching WhatsApp analytics:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

const getWhatsAppAnalyticsSummary = async (req, res) => {
  try {
	    console.log('HIT whatsapp-analytics-summary', req.params, req.query);
    const { adminId } = req.params;
    const { filterType = 'last_5_months', customMonth, customYear, phoneNumbers, mrIds } = req.query;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: "Admin ID is required"
      });
    }

    // Validate admin exists using AdminId field
    const adminExists = await AdminModel.findOne({ AdminId: adminId }).select('_id');
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found"
      });
    }

    // Parse phone numbers if provided
    let phoneNumbersArray = [];
    if (phoneNumbers) {
      if (typeof phoneNumbers === 'string') {
        // Handle comma-separated string or single phone number
        phoneNumbersArray = phoneNumbers.split(',').map(num => num.trim()).filter(num => num);
      } else if (Array.isArray(phoneNumbers)) {
        // Handle array
        phoneNumbersArray = phoneNumbers.filter(num => num);
      }
    }

    // Parse MR IDs and fetch their phone numbers
    let mrIdsArray = [];
    let mrPhoneNumbers = [];
    if (mrIds) {
      if (typeof mrIds === 'string') {
        // Handle comma-separated string or single MR ID
        mrIdsArray = mrIds.split(',').map(id => id.trim()).filter(id => id);
      } else if (Array.isArray(mrIds)) {
        // Handle array
        mrIdsArray = mrIds.filter(id => id);
      }

      if (mrIdsArray.length > 0) {
        console.log('🔍 Looking up phone numbers for MR IDs:', mrIdsArray);
        
        // Fetch MR records to get their phone numbers
        const mrRecords = await MrModel.find({ MrId: { $in: mrIdsArray } })
          .select('MrId MrName PhoneNo')
          .lean();
        
        console.log(`📋 Found ${mrRecords.length} MR records`);
        
        // Extract phone numbers
        mrPhoneNumbers = mrRecords
          .filter(mr => mr.PhoneNo && mr.PhoneNo.trim() !== '')
          .map(mr => {
            console.log(`✅ MR ${mr.MrId} (${mr.MrName}): ${mr.PhoneNo}`);
            return mr.PhoneNo;
          });
        
        // Merge with directly provided phone numbers
        phoneNumbersArray = [...phoneNumbersArray, ...mrPhoneNumbers];
        
        console.log(`📞 Total phone numbers to search (from MR IDs + direct): ${phoneNumbersArray.length}`);
      }
    }

    // Create variations of each phone number to handle different formats
    let phoneNumberVariations = [];
    if (phoneNumbersArray.length > 0) {
      // Examples: whatsapp:+919664629074, whatsapp:919664629074, +919664629074, 919664629074
      phoneNumbersArray.forEach(num => {
        phoneNumberVariations.push(num); // Original format
        
        // If it has whatsapp: prefix
        if (num.includes('whatsapp:')) {
          const withoutPrefix = num.replace('whatsapp:', '');
          phoneNumberVariations.push(withoutPrefix);
          phoneNumberVariations.push(`whatsapp:+${withoutPrefix}`); // Add + version
          phoneNumberVariations.push(`+${withoutPrefix}`); // Just + version
        } else {
          // Add whatsapp: variations
          phoneNumberVariations.push(`whatsapp:${num}`);
          phoneNumberVariations.push(`whatsapp:+${num}`);
          phoneNumberVariations.push(`+${num}`);
        }
      });
      
      // Remove duplicates
      phoneNumberVariations = [...new Set(phoneNumberVariations)];
      console.log('📞 Phone number variations to search:', phoneNumberVariations);
    }

    // Calculate date ranges based on filter type
    let filterStartDate, filterEndDate;
    const now = new Date();
    
    switch (filterType) {
      case 'today':
        filterStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        break;
        
      case 'yesterday':
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        filterStartDate = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 0, 0, 0);
        filterEndDate = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 23, 59, 59);
        break;
        
      case 'last_15_days':
        filterStartDate = new Date(now);
        filterStartDate.setDate(filterStartDate.getDate() - 15);
        filterStartDate.setHours(0, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        break;
        
      case 'current_month':
        filterStartDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        break;
        
      case 'previous_month':
        const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        filterStartDate = new Date(prevMonth.getFullYear(), prevMonth.getMonth(), 1, 0, 0, 0);
        filterEndDate = new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0, 23, 59, 59);
        break;
        
      case 'custom_month':
        if (!customMonth || !customYear) {
          return res.status(400).json({
            success: false,
            message: "customMonth (1-12) and customYear are required for custom_month filter"
          });
        }
        const month = parseInt(customMonth) - 1; // 0-indexed
        const year = parseInt(customYear);
        filterStartDate = new Date(year, month, 1, 0, 0, 0);
        filterEndDate = new Date(year, month + 1, 0, 23, 59, 59);
        break;
        
      case 'last_5_months':
      default:
        // Default to last 5 months
        filterStartDate = new Date(now.getFullYear(), now.getMonth() - 4, 1, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        break;
    }

    // Calculate monthly breakdown structure based on filter
    const monthsData = [];
    const currentDate = new Date();
    
    if (filterType === 'last_5_months') {
      // Show last 5 months breakdown
      for (let i = 4; i >= 0; i--) {
        const monthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - i, 1);
        monthsData.push({
          month: monthDate.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
          year: monthDate.getFullYear(),
          monthNum: monthDate.getMonth(),
          startDate: new Date(monthDate.getFullYear(), monthDate.getMonth(), 1),
          endDate: new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0, 23, 59, 59)
        });
      }
    } else if (filterType === 'last_15_days') {
      // Show daily breakdown for last 15 days
      for (let i = 14; i >= 0; i--) {
        const dayDate = new Date(now);
        dayDate.setDate(dayDate.getDate() - i);
        monthsData.push({
          month: dayDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          year: dayDate.getFullYear(),
          monthNum: dayDate.getMonth(),
          startDate: new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 0, 0, 0),
          endDate: new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 23, 59, 59)
        });
      }
    } else {
      // For single day or month filters, just show one period
      monthsData.push({
        month: filterStartDate.toLocaleString('en-US', { 
          month: 'short', 
          year: 'numeric',
          ...(filterType === 'today' || filterType === 'yesterday' ? { day: 'numeric' } : {})
        }),
        year: filterStartDate.getFullYear(),
        monthNum: filterStartDate.getMonth(),
        startDate: filterStartDate,
        endDate: filterEndDate
      });
    }

    // Fetch WhatsApp data with optional phone number filtering
    // Filter by both From and To fields to include conversations where the phone number appears
    let query = {};
    if (phoneNumberVariations.length > 0) {
      query.$or = [
        { From: { $in: phoneNumberVariations } },
        { To: { $in: phoneNumberVariations } }
      ];
    }
    
    // console.log('🔍 Query for WhatsApp data with', phoneNumberVariations.length, 'phone variations');
    const whatsappData = await Whatsapp.find(query).lean();
    // console.log(`📊 Found ${whatsappData.length} WhatsApp conversation records`);
    
    // Debug: Log first record's From/To if available
    if (whatsappData.length > 0) {
      // console.log('✅ Sample From:', whatsappData[0].From);
      // console.log('✅ Sample To:', whatsappData[0].To);
    } else if (phoneNumbersArray.length > 0) {
      // If no data found with phone filter, let's check what phone numbers exist in DB
      console.log('⚠️ No records found with provided phone numbers. Checking database...');
      const sampleDocs = await Whatsapp.find({}).limit(5).select('From To').lean();
      console.log('📱 Sample phone numbers in database:', sampleDocs.map(d => ({ From: d.From, To: d.To })));
    }

    // Initialize summary counters
    let totalSent = 0;
    let totalReceived = 0;
    let totalDelivered = 0;
    // let totalFreeMessages = 0;
    // let totalPaidMessages = 0;
    let totalPaidMessagesDelivered = 0;
    let totalFreeMessagesDelivered = 0;
    
    // // Category-wise totals
    // let totalMarketing = 0;
    // let totalMarketingLite = 0;
    // let totalUtility = 0;
    // let totalService = 0;
    // let totalAuthentication = 0;
    // let totalAuthenticationInternational = 0;
    
    // Category-wise delivered totals
    let totalMarketingDelivered = 0;
    let totalMarketingLiteDelivered = 0;
    let totalUtilityDelivered = 0;
    let totalServiceDelivered = 0;
    let totalAuthenticationDelivered = 0;
    let totalAuthenticationInternationalDelivered = 0;
    
    // Paid category-wise delivered totals
    let totalPaidMarketing = 0;
    let totalPaidMarketingLite = 0;
    let totalPaidUtility = 0;
    let totalPaidAuthentication = 0;
    let totalPaidAuthenticationInternational = 0;

    // Initialize month-wise data structure
    const monthlyStats = monthsData.map(m => ({
      month: m.month,
      sent: 0,
      received: 0,
      delivered: 0,
      freeMessages: 0,
      paidMessages: 0,
      freeMessagesDelivered: 0,
      paidMessagesDelivered: 0,
      marketing: 0,
      marketingLite: 0,
      utility: 0,
      service: 0,
      authentication: 0,
      authenticationInternational: 0,
      paidMarketing: 0,
      paidMarketingLite: 0,
      paidUtility: 0,
      paidAuthentication: 0,
      paidAuthenticationInternational: 0
    }));

    // Debug: Track messages outside date range
    let messagesOutsideDateRange = 0;
    let messagesWithNoDate = 0;
    let messagesWithinDateRange = 0;

    // Loop through all WhatsApp data
    for (const data of whatsappData) {
      const messages = data.Messages || [];

      messages.forEach(message => {
        const msgObj = message;
        const msgCategory = msgObj.messageCategory || msgObj.msgCategory || msgObj.category;
        const freeMsg = msgObj.isFreeMessage || msgObj.isFree || msgObj.freeMessage;
        const isPaidMessage = (freeMsg === false || freeMsg === "false" || freeMsg === 0 || freeMsg === "0");
        const isFreeMessage = (freeMsg === true || freeMsg === "true" || freeMsg === 1 || freeMsg === "1");
        const isDelivered = msgObj.status === "delivered";

        // Get message timestamp for filtering and grouping
        let msgDate = null;
        
        if (msgObj.timestamp) {
          // Handle Unix timestamp (could be in seconds or milliseconds)
          const timestamp = typeof msgObj.timestamp === 'string' ? parseInt(msgObj.timestamp) : msgObj.timestamp;
          
          // If timestamp is in seconds (10 digits), convert to milliseconds
          if (timestamp < 10000000000) {
            msgDate = new Date(timestamp * 1000);
          } else {
            // Already in milliseconds
            msgDate = new Date(timestamp);
          }
        } else if (msgObj.createdAt) {
          msgDate = new Date(msgObj.createdAt);
        } else if (msgObj.Timestamp) {
          // Check for capital T Timestamp
          const timestamp = typeof msgObj.Timestamp === 'string' ? parseInt(msgObj.Timestamp) : msgObj.Timestamp;
          if (timestamp < 10000000000) {
            msgDate = new Date(timestamp * 1000);
          } else {
            msgDate = new Date(timestamp);
          }
        }
        
        // Skip messages without valid date
        if (!msgDate || isNaN(msgDate.getTime())) {
          messagesWithNoDate++;
          return;
        }

        // Apply date filter - skip messages outside the filter range
        if (msgDate < filterStartDate || msgDate > filterEndDate) {
          messagesOutsideDateRange++;
          return;
        }

        // Message is within the filter range
        messagesWithinDateRange++;
        
        // Find which month/day period this message belongs to for breakdown
        let monthIndex = -1;
        monthIndex = monthsData.findIndex(m => 
          msgDate >= m.startDate && msgDate <= m.endDate
        );

        // Count sent messages (Admin)
        if (msgObj.userType === "Admin") {
          totalSent++;
          if (monthIndex >= 0) monthlyStats[monthIndex].sent++;
        }

        // Count received messages (User)
        if (msgObj.userType === "User") {
          totalReceived++;
          if (monthIndex >= 0) monthlyStats[monthIndex].received++;
        }

        // Count delivered messages
        if (isDelivered) {
          totalDelivered++;
          if (monthIndex >= 0) monthlyStats[monthIndex].delivered++;
        }

        // Count free and paid messages
        if (isFreeMessage) {
          // totalFreeMessages++;
          if (monthIndex >= 0) monthlyStats[monthIndex].freeMessages++;
          if (isDelivered) {
            totalFreeMessagesDelivered++;
            if (monthIndex >= 0) monthlyStats[monthIndex].freeMessagesDelivered++;
          }
        } else if (isPaidMessage) {
          // totalPaidMessages++;
          if (monthIndex >= 0) monthlyStats[monthIndex].paidMessages++;
          if (isDelivered) {
            totalPaidMessagesDelivered++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidMessagesDelivered++;
          }
        }

        // Count messages by category
        if (msgCategory === "marketing") {
          // totalMarketing++;
          if (monthIndex >= 0) monthlyStats[monthIndex].marketing++;
          if (isDelivered) {
            totalMarketingDelivered++;
          }
          if (isPaidMessage && isDelivered) {
            totalPaidMarketing++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidMarketing++;
          }
        }
        
        if (msgCategory === "Marketing – lite") {
          // totalMarketingLite++;
          if (monthIndex >= 0) monthlyStats[monthIndex].marketingLite++;
          if (isDelivered) {
            totalMarketingLiteDelivered++;
          }
          if (isPaidMessage && isDelivered) {
            totalPaidMarketingLite++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidMarketingLite++;
          }
        }
        
        if (msgCategory === "utility") {
          // totalUtility++;
          if (monthIndex >= 0) monthlyStats[monthIndex].utility++;
          if (isDelivered) {
            totalUtilityDelivered++;
          }
          if (isPaidMessage && isDelivered) {
            totalPaidUtility++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidUtility++;
          }
        }
        
        if (msgCategory === "service") {
          // totalService++;
          if (monthIndex >= 0) monthlyStats[monthIndex].service++;
          if (isDelivered) {
            totalServiceDelivered++;
          }
        }
        
        if (msgCategory === "Authentication") {
          // totalAuthentication++;
          if (monthIndex >= 0) monthlyStats[monthIndex].authentication++;
          if (isDelivered) {
            totalAuthenticationDelivered++;
          }
          if (isPaidMessage && isDelivered) {
            totalPaidAuthentication++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidAuthentication++;
          }
        }
        
        if (msgCategory === "Authentication – international") {
          // totalAuthenticationInternational++;
          if (monthIndex >= 0) monthlyStats[monthIndex].authenticationInternational++;
          if (isDelivered) {
            totalAuthenticationInternationalDelivered++;
          }
          if (isPaidMessage && isDelivered) {
            totalPaidAuthenticationInternational++;
            if (monthIndex >= 0) monthlyStats[monthIndex].paidAuthenticationInternational++;
          }
        }
      });
    }

    return res.status(200).json({
      success: true,
      message: "WhatsApp analytics summary fetched successfully",
      filter: {
        filterType: filterType,
        startDate: filterStartDate,
        endDate: filterEndDate,
        ...(filterType === 'custom_month' && { customMonth, customYear }),
        ...(mrIdsArray.length > 0 && { 
          mrIds: mrIdsArray,
          mrIdsCount: mrIdsArray.length,
          mrPhoneNumbers: mrPhoneNumbers
        }),
        ...(phoneNumbersArray.length > 0 && { 
          totalPhoneNumbers: phoneNumbersArray.length,
          phoneNumberVariations: phoneNumberVariations.length
        })
      },
      data: {
        overall: {
          totalSent: totalSent,
          totalReceived: totalReceived,
          totalDelivered: totalDelivered,
          totalMessages: totalSent + totalReceived
        },
        freeVsPaid: {
          totalFreeMessagesDelivered: totalFreeMessagesDelivered,
          totalPaidMessagesDelivered: totalPaidMessagesDelivered
        },
        categoryDelivered: {
          marketing: totalMarketingDelivered,
          marketingLite: totalMarketingLiteDelivered,
          utility: totalUtilityDelivered,
          service: totalServiceDelivered,
          authentication: totalAuthenticationDelivered,
          authenticationInternational: totalAuthenticationInternationalDelivered
        },
        paidCategoryDelivered: {
          paidMarketing: totalPaidMarketing,
          paidMarketingLite: totalPaidMarketingLite,
          paidUtility: totalPaidUtility,
          paidAuthentication: totalPaidAuthentication,
          paidAuthenticationInternational: totalPaidAuthenticationInternational,
          total: totalPaidMessagesDelivered
        },
        breakdown: monthlyStats,
        debug: {
          filterApplied: filterType,
          dateRangeStart: filterStartDate,
          dateRangeEnd: filterEndDate,
          whatsappRecordsFound: whatsappData.length,
          messagesWithinDateRange: messagesWithinDateRange,
          messagesOutsideDateRange: messagesOutsideDateRange,
          messagesWithNoDate: messagesWithNoDate,
          totalMessagesProcessed: messagesWithinDateRange + messagesOutsideDateRange + messagesWithNoDate
        }
      }
    });

  } catch (error) {
    console.error("Error fetching WhatsApp analytics summary:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

const getAllWhatsAppPhoneNumbers = async (req, res) => {
  try {
    const { adminId } = req.params;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: "Admin ID is required"
      });
    }

    // Validate admin exists
    const adminExists = await AdminModel.findOne({ AdminId: adminId }).select('_id');
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found"
      });
    }

    // Get all MR phone numbers from MrModel
    const mrUsers = await MrModel.find({})
      .select('MrId MrName PhoneNo CompanyName')
      .lean();

    // Filter out MRs without phone numbers and format the response
    const phoneNumbers = mrUsers
      .filter(mr => mr.PhoneNo && mr.PhoneNo.trim() !== '')
      .map(mr => ({
        phoneNumber: mr.PhoneNo,
        mrId: mr.MrId,
        name: mr.MrName,
        companyName: mr.CompanyName
      }));

    return res.status(200).json({
      success: true,
      message: "MR phone numbers fetched successfully",
      data: {
        phoneNumbers: phoneNumbers,
        totalCount: phoneNumbers.length
      }
    });

  } catch (error) {
    console.error("Error fetching MR phone numbers:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

const getDoctorDetailsCount = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { filterType = 'last_5_months', customMonth, customYear, phoneNumbers, mrIds } = req.query;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: "Admin ID is required"
      });
    }

    // Validate admin exists using AdminId field
    const adminExists = await AdminModel.findOne({ AdminId: adminId }).select('_id');
    if (!adminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found"
      });
    }

    // Parse phone numbers if provided
    let phoneNumbersArray = [];
    if (phoneNumbers) {
      if (typeof phoneNumbers === 'string') {
        phoneNumbersArray = phoneNumbers.split(',').map(num => num.trim()).filter(num => num);
      } else if (Array.isArray(phoneNumbers)) {
        phoneNumbersArray = phoneNumbers.filter(num => num);
      }
    }

    // Parse MR IDs and fetch their phone numbers
    let mrIdsArray = [];
    let mrPhoneNumbers = [];
    if (mrIds) {
      if (typeof mrIds === 'string') {
        mrIdsArray = mrIds.split(',').map(id => id.trim()).filter(id => id);
      } else if (Array.isArray(mrIds)) {
        mrIdsArray = mrIds.filter(id => id);
      }

      if (mrIdsArray.length > 0) {
        console.log('🔍 Looking up phone numbers for MR IDs:', mrIdsArray);
        
        const mrRecords = await MrModel.find({ MrId: { $in: mrIdsArray } })
          .select('MrId MrName PhoneNo')
          .lean();
        
        console.log(`📋 Found ${mrRecords.length} MR records`);
        
        mrPhoneNumbers = mrRecords
          .filter(mr => mr.PhoneNo && mr.PhoneNo.trim() !== '')
          .map(mr => {
            console.log(`✅ MR ${mr.MrId} (${mr.MrName}): ${mr.PhoneNo}`);
            return mr.PhoneNo;
          });
        
        phoneNumbersArray = [...phoneNumbersArray, ...mrPhoneNumbers];
        console.log(`📞 Total phone numbers to search: ${phoneNumbersArray.length}`);
      }
    }

    // Create phone number variations for filtering
    let phoneNumberVariations = [];
    if (phoneNumbersArray.length > 0) {
      phoneNumbersArray.forEach(num => {
        phoneNumberVariations.push(num);
        
        if (num.includes('whatsapp:')) {
          const withoutPrefix = num.replace('whatsapp:', '');
          phoneNumberVariations.push(withoutPrefix);
          phoneNumberVariations.push(`whatsapp:+${withoutPrefix}`);
          phoneNumberVariations.push(`+${withoutPrefix}`);
        } else {
          phoneNumberVariations.push(`whatsapp:${num}`);
          phoneNumberVariations.push(`whatsapp:+${num}`);
          phoneNumberVariations.push(`+${num}`);
        }
      });
      
      phoneNumberVariations = [...new Set(phoneNumberVariations)];
      console.log('📞 Phone number variations to search:', phoneNumberVariations);
    }

    // Calculate date ranges based on filter type
    let filterStartDate, filterEndDate;
    const now = new Date();
    
    switch (filterType) {
      case 'today':
        filterStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        break;
        
      case 'yesterday':
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        filterStartDate = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 0, 0, 0);
        filterEndDate = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 23, 59, 59);
        break;
        
      case 'last_15_days':
        filterStartDate = new Date(now);
        filterStartDate.setDate(filterStartDate.getDate() - 15);
        filterStartDate.setHours(0, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        break;
        
      case 'current_month':
        filterStartDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        break;
        
      case 'previous_month':
        const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        filterStartDate = new Date(prevMonth.getFullYear(), prevMonth.getMonth(), 1, 0, 0, 0);
        filterEndDate = new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0, 23, 59, 59);
        break;
        
      case 'custom_month':
        if (!customMonth || !customYear) {
          return res.status(400).json({
            success: false,
            message: "customMonth (1-12) and customYear are required for custom_month filter"
          });
        }
        const month = parseInt(customMonth) - 1;
        const year = parseInt(customYear);
        filterStartDate = new Date(year, month, 1, 0, 0, 0);
        filterEndDate = new Date(year, month + 1, 0, 23, 59, 59);
        break;
        
      case 'last_5_months':
      default:
        filterStartDate = new Date(now.getFullYear(), now.getMonth() - 4, 1, 0, 0, 0);
        filterEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        break;
    }

    // Build MR query based on filters
    let mrQuery = {};
    
    // If MR IDs are provided, filter by them
    if (mrIdsArray.length > 0) {
      mrQuery.MrId = { $in: mrIdsArray };
    }
    
    // If phone numbers are provided, filter by them
    if (phoneNumberVariations.length > 0) {
      mrQuery.PhoneNo = { $in: phoneNumberVariations };
    }

    console.log('🔍 MR Query:', JSON.stringify(mrQuery, null, 2));

    // Get MR records with doctor details
    const mrRecords = await MrModel.find(mrQuery)
      .select('MrId MrName PhoneNo DoctorDetails')
      .lean();

    console.log(`📊 Found ${mrRecords.length} MR records`);

    // Count doctor details
    let totalDoctorDetails = 0;
    let activeDoctorDetails = 0;
    let inactiveDoctorDetails = 0;
    let doctorDetailsBySpeciality = {};
    let doctorDetailsByCity = {};
    let mrDoctorCounts = [];

    mrRecords.forEach(mr => {
      const doctorCount = mr.DoctorDetails ? mr.DoctorDetails.length : 0;
      totalDoctorDetails += doctorCount;
      
      mrDoctorCounts.push({
        mrId: mr.MrId,
        mrName: mr.MrName,
        phoneNo: mr.PhoneNo,
        doctorCount: doctorCount
      });

      if (mr.DoctorDetails && mr.DoctorDetails.length > 0) {
        mr.DoctorDetails.forEach(doctor => {
          // Count active/inactive
          if (doctor.active === true) {
            activeDoctorDetails++;
          } else if (doctor.active === false) {
            inactiveDoctorDetails++;
          }

          // Count by speciality
          if (doctor.doctorSpeciality) {
            const speciality = doctor.doctorSpeciality.replace(/_/g, ' ').split(' ').map(word => 
              word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
            ).join(' ');
            doctorDetailsBySpeciality[speciality] = (doctorDetailsBySpeciality[speciality] || 0) + 1;
          }

          // Count by city
          if (doctor.doctorCity) {
            doctorDetailsByCity[doctor.doctorCity] = (doctorDetailsByCity[doctor.doctorCity] || 0) + 1;
          }
        });
      }
    });

    // Calculate monthly breakdown using submittedAt from DoctorDetails.data array
    const monthlyBreakdown = [];
    const currentDate = new Date();
    
    if (filterType === 'last_5_months') {
      // Show last 5 months breakdown
      for (let i = 4; i >= 0; i--) {
        const monthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - i, 1);
        monthlyBreakdown.push({
          month: monthDate.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
          year: monthDate.getFullYear(),
          monthNum: monthDate.getMonth(),
          startDate: new Date(monthDate.getFullYear(), monthDate.getMonth(), 1),
          endDate: new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0, 23, 59, 59),
          submissionsCount: 0,
          uniqueDoctorsWithSubmissions: new Set()
        });
      }
    } else if (filterType === 'last_15_days') {
      // Show daily breakdown for last 15 days
      for (let i = 14; i >= 0; i--) {
        const dayDate = new Date(now);
        dayDate.setDate(dayDate.getDate() - i);
        monthlyBreakdown.push({
          month: dayDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          year: dayDate.getFullYear(),
          monthNum: dayDate.getMonth(),
          dayNum: dayDate.getDate(),
          startDate: new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 0, 0, 0),
          endDate: new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 23, 59, 59),
          submissionsCount: 0,
          uniqueDoctorsWithSubmissions: new Set()
        });
      }
    } else {
      // For single day or month filters
      monthlyBreakdown.push({
        month: filterStartDate.toLocaleString('en-US', { 
          month: 'short', 
          year: 'numeric',
          ...(filterType === 'today' || filterType === 'yesterday' ? { day: 'numeric' } : {})
        }),
        year: filterStartDate.getFullYear(),
        monthNum: filterStartDate.getMonth(),
        startDate: filterStartDate,
        endDate: filterEndDate,
        submissionsCount: 0,
        uniqueDoctorsWithSubmissions: new Set()
      });
    }

    // Count patient screenings by period using submittedAt from DoctorDetails.data
    let totalPatientsScreened = 0;
    let totalDoctorsWithScreenings = new Set();
    let uniquePatients = new Set();
    let screeningsByType = {};
    
    mrRecords.forEach(mr => {
      if (mr.DoctorDetails && mr.DoctorDetails.length > 0) {
        mr.DoctorDetails.forEach(doctor => {
          if (doctor.data && doctor.data.length > 0) {
            doctor.data.forEach(dataItem => {
              totalPatientsScreened++;
              
              // Track screening type
              if (dataItem.type) {
                screeningsByType[dataItem.type] = (screeningsByType[dataItem.type] || 0) + 1;
              }
              
              // Track unique patients by phone number
              if (dataItem.formData && dataItem.formData.patientPhoneNo) {
                uniquePatients.add(dataItem.formData.patientPhoneNo);
              }
              
              // Get submission date
              let submissionDate = null;
              if (dataItem.submittedAt) {
                submissionDate = new Date(dataItem.submittedAt);
              }
              
              // Find which period this screening belongs to
              if (submissionDate && !isNaN(submissionDate.getTime())) {
                const periodIndex = monthlyBreakdown.findIndex(period => 
                  submissionDate >= period.startDate && submissionDate <= period.endDate
                );
                
                if (periodIndex >= 0) {
                  monthlyBreakdown[periodIndex].submissionsCount++;
                  // Track unique doctors with screenings
                  const doctorKey = `${doctor.doctorName}_${doctor.doctorPhoneNo}`;
                  monthlyBreakdown[periodIndex].uniqueDoctorsWithSubmissions.add(doctorKey);
                  totalDoctorsWithScreenings.add(doctorKey);
                }
              }
            });
          }
        });
      }
    });

    // Clean up the monthly breakdown for response (convert Set to count)
    const cleanedMonthlyBreakdown = monthlyBreakdown.map(period => ({
      month: period.month,
      patientsScreened: period.submissionsCount,
      doctorsWithScreenings: period.uniqueDoctorsWithSubmissions.size
    }));

    return res.status(200).json({
      success: true,
      message: "Doctor details and patient screening data fetched successfully",
      filter: {
        filterType: filterType,
        startDate: filterStartDate,
        endDate: filterEndDate,
        ...(filterType === 'custom_month' && { customMonth, customYear }),
        ...(mrIdsArray.length > 0 && { 
          mrIds: mrIdsArray,
          mrIdsCount: mrIdsArray.length,
          mrPhoneNumbers: mrPhoneNumbers
        }),
        ...(phoneNumbersArray.length > 0 && { 
          totalPhoneNumbers: phoneNumbersArray.length,
          phoneNumberVariations: phoneNumberVariations.length
        })
      },
      data: {
        summary: {
          totalMRs: mrRecords.length,
          totalDoctorDetails: totalDoctorDetails,
          activeDoctorDetails: activeDoctorDetails,
          inactiveDoctorDetails: inactiveDoctorDetails,
          totalPatientsScreened: totalPatientsScreened,
          uniquePatientsScreened: uniquePatients.size,
          doctorsWithScreenings: totalDoctorsWithScreenings.size,
          averageDoctorsPerMR: mrRecords.length > 0 ? (totalDoctorDetails / mrRecords.length).toFixed(2) : 0,
          averageScreeningsPerDoctor: totalDoctorDetails > 0 ? (totalPatientsScreened / totalDoctorDetails).toFixed(2) : 0,
          averageScreeningsPerPatient: uniquePatients.size > 0 ? (totalPatientsScreened / uniquePatients.size).toFixed(2) : 0
        },
        breakdown: {
          bySpeciality: doctorDetailsBySpeciality,
          byCity: doctorDetailsByCity,
          byScreeningType: screeningsByType,
          monthly: cleanedMonthlyBreakdown
        },
        mrDetails: mrDoctorCounts,
        debug: {
          filterApplied: filterType,
          mrQuery: mrQuery,
          mrRecordsFound: mrRecords.length,
          totalPatientsScreenedProcessed: totalPatientsScreened,
          uniquePatientsFound: uniquePatients.size,
          uniqueDoctorsWithScreenings: totalDoctorsWithScreenings.size,
          dateRangeStart: filterStartDate,
          dateRangeEnd: filterEndDate
        }
      }
    });

  } catch (error) {
    console.error("Error fetching doctor details count:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message
    });
  }
};

const getAllPhoneNumbers = async (req, res) => {
  try {
    // Fetch all MR records using .lean() to get plain JavaScript objects
    const mrRecords = await MrModel.find({}).lean();

    console.log(`Total MR Records found: ${mrRecords.length}`);

    // Initialize arrays to store phone numbers
    let doctorPhoneNumbers = [];
    let patientPhoneNumbers = [];
    let mrPhoneNumbers = [];

    // Loop through each MR record
    mrRecords.forEach((mr, mrIndex) => {
      // 1. Get MR Phone Number (outermost PhoneNo) with MR ID
      if (mr.PhoneNo) {
        mrPhoneNumbers.push({
          mrId: mr.MrId,
          mrName: mr.MrName,
          phoneNo: mr.PhoneNo
        });
      }

      // 2. Get Doctor Phone Numbers from DoctorDetails
      if (mr.DoctorDetails && mr.DoctorDetails.length > 0) {
        mr.DoctorDetails.forEach((doctor, doctorIndex) => {
          // Get doctor phone number
          if (doctor.doctorPhoneNo) {
            doctorPhoneNumbers.push(doctor.doctorPhoneNo);
          }

          // 3. Get Patient Phone Numbers from data array inside DoctorDetails
          // console.log(`MR[${mrIndex}] Doctor[${doctorIndex}] has data array:`, doctor.data ? doctor.data.length : 0);
          
          if (doctor.data && Array.isArray(doctor.data) && doctor.data.length > 0) {
            doctor.data.forEach((dataItem, dataIndex) => {
              // console.log(`MR[${mrIndex}] Doctor[${doctorIndex}] Data[${dataIndex}]:`, JSON.stringify(dataItem.formData));
              
              // Patient phone number is at the same level as riskScore and riskCategory
              const phoneNo = dataItem.patientPhoneNo;
              // console.log(`Checking patientPhoneNo at data item level: ${phoneNo}`);
              
              if (phoneNo) {
                // console.log(`✓ Found patient phone number: ${phoneNo}`);
                patientPhoneNumbers.push(phoneNo);
              } else {
                // console.log(`✗ No patientPhoneNo found at data item level`);
                // Also check in formData as fallback
                if (dataItem.formData && dataItem.formData.patientPhoneNo) {
                  const formDataPhone = dataItem.formData.patientPhoneNo;
                  // console.log(`✓ Found patient phone number in formData (fallback): ${formDataPhone}`);
                  patientPhoneNumbers.push(formDataPhone);
                }
              }
            });
          }
        });
      }
    });


    // Return the collected phone numbers
    return res.status(200).json({
      success: true,
      message: "Phone numbers fetched successfully",
      data: {
        doctorPhoneNumbers: doctorPhoneNumbers,
        patientPhoneNumbers: patientPhoneNumbers,
        mrPhoneNumbers: mrPhoneNumbers,
        counts: {
          totalDoctorPhoneNumbers: doctorPhoneNumbers.length,
          totalPatientPhoneNumbers: patientPhoneNumbers.length,
          totalMrPhoneNumbers: mrPhoneNumbers.length
        }
      }
    });

  } catch (error) {
    console.error("Error fetching phone numbers:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: error.message
    });
  }
};

Object.assign(module.exports, {
  getWhatsAppAnalytics,
  getWhatsAppAnalyticsSummary,
  getAllWhatsAppPhoneNumbers,
  getDoctorDetailsCount,
  getAllPhoneNumbers
});
