// marketing/contacts — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const TemplateModel = require("../Models/TemplateModel");
const fs = require("fs");
const systemToken = process.env.SYSTEMTOKEN;
const WABA_ID = process.env.WABA_ID;
const axios = require("axios");
const xlsx = require("xlsx");
const CampaignModel = require("../Models/CampaignModel");

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Campaign + status filtering. Campaign name and status must match on the
// SAME CampaignDetails entry ($elemMatch) — separate conditions on the array
// would wrongly match a contact whose campaign is in one entry and whose
// status is in a different campaign's entry.
const applyCampaignStatusFilter = (query, campaignName, status, excludeCampaign) => {
  const names = String(campaignName || "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  const statusValue = String(status || "").trim();

  if (!names.length && !statusValue) return;

  const campaignCondition = names.length
    ? { $in: names.map((n) => new RegExp(`^${escapeRegExp(n)}$`, "i")) }
    : null;

  const isExclude =
    excludeCampaign === true || String(excludeCampaign) === "true";
  const statusCondition = statusValue
    ? new RegExp(`^${escapeRegExp(statusValue)}// marketing/contacts — split from AdminController (phase 2, no behaviour change)
const AdminModel = require("../Models/AdminModel");
const Whatsapp = require("../Models/whatsappDataModel");
const TemplateModel = require("../Models/TemplateModel");
const fs = require("fs");
const systemToken = process.env.SYSTEMTOKEN;
const WABA_ID = process.env.WABA_ID;
const axios = require("axios");
const xlsx = require("xlsx");
const CampaignModel = require("../Models/CampaignModel");

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Campaign + status filtering. Campaign name and status must match on the
// SAME CampaignDetails entry ($elemMatch) — separate conditions on the array
// would wrongly match a contact whose campaign is in one entry and whose
// status is in a different campaign's entry.
const applyCampaignStatusFilter = (query, campaignName, status, excludeCampaign) => {
  const names = String(campaignName || "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  const statusValue = String(status || "").trim();

  if (!names.length && !statusValue) return;

  const campaignCondition = names.length
    ? { $in: names.map((n) => new RegExp(`^${escapeRegExp(n)}$`, "i")) }
    : null;

, "i")
    : null;

  if (isExclude && campaignCondition) {
    // Exclude selected campaigns, while still applying status to the
    // remaining campaign entries. These must be separate array conditions.
    query.$and = [
      ...(query.$and || []),
      {
        CampaignDetails: {
          $not: { $elemMatch: { campaignName: campaignCondition } },
        },
      },
      ...(statusCondition
        ? [{ CampaignDetails: { $elemMatch: { status: statusCondition } } }]
        : []),
    ];
    return;
  }

  const elem = {};
  if (campaignCondition) elem.campaignName = campaignCondition;
  if (statusCondition) elem.status = statusCondition;
  query.CampaignDetails = { $elemMatch: elem };
};


const handleGetAllUserContacts = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      search,
      selectedName,
      selectedProfileName,
      selectedCompanyName,
      selectedDesignation,
      selectedCompanyEmail,
      selectedPersonalEmail,
      selectedTag,
      groupName,
      campaignName,
      status,
      excludeCampaign,
    } = req.query;

    const skip = (page - 1) * limit;
    const query = {};
    const orConditions = [];

    // Search keyword in multiple fields (only if search term provided)
    if (search) {
      const searchRegex = new RegExp(search, "i");
      orConditions.push(
        { profile: searchRegex },
        { From: searchRegex },
        { Name: searchRegex },
        { CompanyName: searchRegex },
        { Designation: searchRegex },
        { PersonalEmail: searchRegex },
        { CompanyEmail: searchRegex },
        { tags: { $elemMatch: { $regex: searchRegex } } },
        { GroupName: { $elemMatch: { $regex: searchRegex } } }
      );
    }

    // Individual filters (added as AND conditions)
    if (groupName) {
      query.GroupName = { $elemMatch: { $regex: new RegExp(groupName, "i") } };
    }
    if (selectedName) {
      query.Name = new RegExp(selectedName, "i");
    }
    if (selectedProfileName) {
      query.profile = new RegExp(selectedProfileName, "i");
    }

    // ✅ UPDATED: Handle multiple company names
    if (selectedCompanyName) {
      const companies = selectedCompanyName
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (companies.length > 0) {
        query.CompanyName = { $in: companies };
      }
    }

    // ✅ UPDATED: Handle multiple designations
    if (selectedDesignation) {
      const designations = selectedDesignation
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
      if (designations.length > 0) {
        query.Designation = { $in: designations };
      }
    }

    if (selectedCompanyEmail) {
      query.CompanyEmail = new RegExp(selectedCompanyEmail, "i");
    }
    if (selectedPersonalEmail) {
      query.PersonalEmail = new RegExp(selectedPersonalEmail, "i");
    }
    if (selectedTag) {
      query.tags = { $elemMatch: { $regex: new RegExp(selectedTag, "i") } };
    }
    applyCampaignStatusFilter(query, campaignName, status, excludeCampaign);

    // Attach OR filters if present
    if (orConditions.length > 0) {
      query.$or = orConditions;
    }

    // Use Promise.all for parallel execution of count and data fetch
    const [totalCount, data] = await Promise.all([
      Whatsapp.countDocuments(query),
      Whatsapp.find(query)
        .select(
          "From _id profile tags Name CompanyName Designation PersonalEmail CompanyEmail CampaignDetails GroupName createdAt updatedAt"
        )
        .skip(skip)
        .limit(Number(limit))
        .lean(), // Use lean for faster queries
    ]);

    return res.status(200).json({
      success: true,
      data,
      totalCount,
      message: "Paginated Numbers Fetch Success",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const handleGetAllContactsWithoutPagination = async (req, res) => {
  try {
    const {
      search,
      selectedName,
      selectedProfileName,
      selectedCompanyName,
      selectedDesignation,
      selectedCompanyEmail,
      selectedPersonalEmail,
      selectedTag,
      groupName,
      campaignName, // ✅ Added missing parameter
      status,
      excludeCampaign,
    } = req.query;

    const query = {};
    const orConditions = [];

    if (search) {
      const searchRegex = new RegExp(search, "i");
      orConditions.push(
        { profile: searchRegex },
        { From: searchRegex },
        { Name: searchRegex },
        { CompanyName: searchRegex },
        { Designation: searchRegex },
        { PersonalEmail: searchRegex },
        { CompanyEmail: searchRegex },
        { tags: { $elemMatch: { $regex: searchRegex } } },
        { GroupName: { $elemMatch: { $regex: searchRegex } } }
      );
    }

    // Individual filters (added as AND conditions)
    if (groupName) {
      query.GroupName = { $elemMatch: { $regex: new RegExp(groupName, "i") } };
    }
    if (selectedName) {
      query.Name = new RegExp(selectedName, "i");
    }
    if (selectedProfileName) {
      query.profile = new RegExp(selectedProfileName, "i");
    }

    // ✅ UPDATED: Handle multiple company names (same as paginated version)
    if (selectedCompanyName) {
      const companies = selectedCompanyName
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (companies.length > 0) {
        query.CompanyName = { $in: companies };
      }
    }

    // ✅ UPDATED: Handle multiple designations (same as paginated version)
    if (selectedDesignation) {
      const designations = selectedDesignation
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
      if (designations.length > 0) {
        query.Designation = { $in: designations };
      }
    }

    if (selectedCompanyEmail) {
      query.CompanyEmail = new RegExp(selectedCompanyEmail, "i");
    }
    if (selectedPersonalEmail) {
      query.PersonalEmail = new RegExp(selectedPersonalEmail, "i");
    }
    if (selectedTag) {
      query.tags = { $elemMatch: { $regex: new RegExp(selectedTag, "i") } };
    }

    applyCampaignStatusFilter(query, campaignName, status, excludeCampaign);

    // Attach OR filters if present
    if (orConditions.length > 0) {
      query.$or = orConditions;
    }

    const totalCount = await Whatsapp.countDocuments(query);

    const data = await Whatsapp.find(query)
      .select(
        "From _id profile tags Name CompanyName Designation PersonalEmail CompanyEmail CampaignDetails GroupName createdAt updatedAt"
      ) // ✅ Added CampaignDetails
      .lean(); // ✅ Added lean for performance

    return res.status(200).json({
      success: true,
      data,
      totalCount,
      message: "All Contacts Fetched",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const handleGetAllContactNumbers = async (req, res) => {
  try {
    const {
      search,
      selectedName,
      selectedProfileName,
      selectedCompanyName,
      selectedDesignation,
      selectedCompanyEmail,
      selectedPersonalEmail,
      selectedTag,
      groupName,
      campaignName, // ✅ Added missing parameter
      status,
      excludeCampaign,
    } = req.query;

    const query = {};
    const orConditions = [];

    if (search) {
      const searchRegex = new RegExp(search, "i");
      orConditions.push(
        { profile: searchRegex },
        { From: searchRegex },
        { Name: searchRegex },
        { CompanyName: searchRegex },
        { Designation: searchRegex },
        { PersonalEmail: searchRegex },
        { CompanyEmail: searchRegex },
        { tags: { $elemMatch: { $regex: searchRegex } } },
        { GroupName: { $elemMatch: { $regex: searchRegex } } }
      );
    }

    // Individual filters (added as AND conditions)
    if (groupName) {
      query.GroupName = { $elemMatch: { $regex: new RegExp(groupName, "i") } };
    }
    if (selectedName) {
      query.Name = new RegExp(selectedName, "i");
    }
    if (selectedProfileName) {
      query.profile = new RegExp(selectedProfileName, "i");
    }

    // ✅ UPDATED: Handle multiple company names (same as paginated version)
    if (selectedCompanyName) {
      const companies = selectedCompanyName
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (companies.length > 0) {
        query.CompanyName = { $in: companies };
      }
    }

    // ✅ UPDATED: Handle multiple designations (same as paginated version)
    if (selectedDesignation) {
      const designations = selectedDesignation
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
      if (designations.length > 0) {
        query.Designation = { $in: designations };
      }
    }

    if (selectedCompanyEmail) {
      query.CompanyEmail = new RegExp(selectedCompanyEmail, "i");
    }
    if (selectedPersonalEmail) {
      query.PersonalEmail = new RegExp(selectedPersonalEmail, "i");
    }
    if (selectedTag) {
      query.tags = { $elemMatch: { $regex: new RegExp(selectedTag, "i") } };
    }

    applyCampaignStatusFilter(query, campaignName, status, excludeCampaign);

    // Attach OR filters if present
    if (orConditions.length > 0) {
      query.$or = orConditions;
    }

    // Numbers only: Select All needs just the phone numbers, so project
    // only "From" instead of shipping full contact records (incl. the
    // heavy CampaignDetails arrays) for thousands of contacts.
    const docs = await Whatsapp.find(query).select("From").lean();
    const data = [...new Set(docs.map((d) => d.From).filter(Boolean))];

    return res.status(200).json({
      success: true,
      data,
      totalCount: data.length,
      message: "All Contact Numbers Fetched",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const handleAddContactListByAdmin = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    if (!req.file.path) {
      return res.status(400).json({
        error: "Excel sheet missing",
      });
    }
    // EXCEL SHEET Upload file....
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const sheetData = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

    // Check if the Excel sheet is empty
    if (!sheetData || sheetData.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Data Missing",
      });
    }

    const errorMessages = [];

    for (let i = 0; i < sheetData.length; i++) {
      const row = sheetData[i];
      const rowNumber = i + 2; // Assuming headers are on row 1
      console.log("SheetDataExcel :", row);

      const requiredFields = ["Name", "MobileNo"];
      const missingFields = requiredFields.filter(
        (field) => !row[field] || String(row[field]).trim() === ""
      );

      if (missingFields.length > 0) {
        errorMessages.push(
          `Row ${rowNumber}: Missing fields - ${missingFields.join(", ")}`
        );
        continue; // Skip rest of the row
      }

      // Check the MR exists or not
      let existingUser = await Whatsapp.findOne({
        From: String(row.MobileNo).startsWith("91")
          ? row.MobileNo
          : `91${row.MobileNo}`,
      });

      const tagsArray = Array.isArray(row.Tags)
        ? row.Tags
        : typeof row.Tags === "string" && row.Tags.trim()
        ? row.Tags.split(",")
            .map((tag) => tag.trim())
            .filter((tag) => tag)
        : [];

      if (existingUser) {
        /*const combinedTags = [
          ...new Set([...(existingUser.tags || []), ...tagsArray]),
        ];*/
        const oldTags = Array.isArray(existingUser.tags)
          ? existingUser.tags
          : [];
        const newTags = tagsArray.filter(
          (tag) => !oldTags.includes(tag) // only keep tags not already present
        );
        existingUser.Name = row.Name;
        existingUser.tags = [...oldTags, ...newTags];
        existingUser.adminReadLast = true;
        existingUser.CompanyName = row.CompanyName;
        existingUser.Designation = row.Designation;
        existingUser.PersonalEmail = row.PersonalEmail;
        existingUser.CompanyEmail = row.CompanyEmail;
        await existingUser.save();
      } else {
        // MR doesn't exist, create new MR
        existingUser = new Whatsapp({
          From: String(row.MobileNo).startsWith("91")
            ? row.MobileNo
            : `91${row.MobileNo}`,
          To: "919820770814",
          Name: row.Name,
          tags: tagsArray,
          adminReadLast: true,
          CompanyName: row.CompanyName,
          Designation: row.Designation,
          PersonalEmail: row.PersonalEmail,
          CompanyEmail: row.CompanyEmail,
        });
        await existingUser.save();
      }
    }

    if (errorMessages.length > 0) {
      console.log("Check", errorMessages);
      return res.status(400).json({
        success: false,
        errorType: "validation",
        error: errorMessages,
      });
    }
    fs.unlink(req.file.path, (err) => {
      if (err) console.error("Error deleting uploaded file:", err);
    });
    res
      .status(200)
      .json({ message: "Data uploaded successfully", success: true });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

const handleUpdateUserDetails = async (req, res) => {
  try {
    const { adminId, userId } = req.params;

    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const checkUserPresent = await Whatsapp.findById(userId);
    if (!checkUserPresent) {
      return res.status(404).json({
        success: false,
        message: "User Not Present",
      });
    }

    // Merge new tags into existing tags
    const updatedTags = [...new Set([...(req.body.Tags || [])])]; // avoids duplicates

    const groupName = Array.isArray(req.body.GroupName)
      ? req.body.GroupName.filter((g) => g && g.trim() !== "") // keep only non-empty strings
      : req.body.GroupName && req.body.GroupName.trim() !== ""
      ? [req.body.GroupName]
      : [];

    await Whatsapp.findByIdAndUpdate(userId, {
      Name: req.body.Name,
      From: req.body.MobileNo,
      tags: updatedTags,
      CompanyName: req.body.CompanyName,
      Designation: req.body.Designation,
      PersonalEmail: req.body.PersonalEmail,
      CompanyEmail: req.body.CompanyEmail,
      GroupName: groupName,
    });

    return res.status(200).json({
      success: true,
      message: "User Update Success",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

const handleCreateNewContact = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const checkContactExists = await Whatsapp.findOne({
      From: String(req.body.MobileNo).startsWith("91")
        ? req.body.MobileNo
        : `91${req.body.MobileNo}`,
    });

    if (checkContactExists) {
      return res.status(404).json({
        status: false,
        success: "Contact Details Already Exists",
      });
    }

    if (!req.body.MobileNo) {
      return res.status(404).json({
        status: false,
        success: "Enter Contact No",
      });
    }

    const tagsArray = Array.isArray(req.body.Tags)
      ? req.body.Tags
      : String(req.body.Tags)
          .split(",")
          .map((tag) => tag.trim())
          .filter((tag) => tag);

    const groupName = Array.isArray(req.body.GroupName)
      ? req.body.GroupName.filter((g) => g && g.trim() !== "") // remove null/undefined/""
      : req.body.GroupName && req.body.GroupName.trim() !== ""
      ? [req.body.GroupName]
      : []; // empty array if nothing valid

    await Whatsapp.create({
      From: String(req.body.MobileNo).startsWith("91")
        ? req.body.MobileNo
        : `91${req.body.MobileNo}`,
      To: "919820770814",
      Name: req.body.Name,
      tags: tagsArray,
      adminReadLast: true,
      CompanyName: req.body.CompanyName,
      Designation: req.body.Designation,
      PersonalEmail: req.body.PersonalEmail,
      CompanyEmail: req.body.CompanyEmail,
      GroupName: groupName,
    });

    return res.status(200).json({
      success: false,
      message: "New User Created Success",
    });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

const handleDeleteParticularContactDetails = async (req, res) => {
  try {
    const { adminId, userId } = req.params;
    const AdminExists = await AdminModel.findById(adminId);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    const deleteUser = await Whatsapp.findByIdAndDelete(userId);
    return res.status(200).json({
      success: true,
      message: "User Deleted Success",
    });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

const handleAddGroupContactListByAdmin = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const GroupName = req.body.GroupName;
    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }
    if (!req.file.path) {
      return res.status(400).json({
        error: "Excel sheet missing",
      });
    }
    // EXCEL SHEET Upload file....
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const sheetData = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

    // Check if the Excel sheet is empty
    if (!sheetData || sheetData.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Data Missing",
      });
    }

    const errorMessages = [];

    for (let i = 0; i < sheetData.length; i++) {
      const row = sheetData[i];
      const rowNumber = i + 2; // Assuming headers are on row 1
      console.log("SheetDataExcel :", row);

      const requiredFields = ["MobileNo"];
      const missingFields = requiredFields.filter(
        (field) => !row[field] || String(row[field]).trim() === ""
      );

      if (missingFields.length > 0) {
        errorMessages.push(
          `Row ${rowNumber}: Missing fields - ${missingFields.join(", ")}`
        );
        continue; // Skip rest of the row
      }

      let rawMobile = String(row.MobileNo).replace(/[^0-9]/g, ""); // remove non-digits

      // Handle leading zero
      if (rawMobile.length > 10 && rawMobile.startsWith("0")) {
        rawMobile = rawMobile.slice(1);
      }

      // Add 91 if it's only a 10-digit number
      if (rawMobile.length === 10) {
        rawMobile = `91${rawMobile}`;
      }

      // Optional: validate final format
      if (rawMobile.length !== 12 || !rawMobile.startsWith("91")) {
        throw new Error(`Invalid mobile number format: ${row.MobileNo}`);
      }

      let existingUser = await Whatsapp.findOne({
        From: String(row.MobileNo).startsWith("91")
          ? row.MobileNo
          : `91${row.MobileNo}`,
      });

      const tagsArray = Array.isArray(row.Tags)
        ? row.Tags
        : typeof row.Tags === "string" && row.Tags.trim()
        ? row.Tags.split(",")
            .map((tag) => tag.trim())
            .filter((tag) => tag)
        : [];

      if (existingUser) {
        /*const combinedTags = [
          ...new Set([...(existingUser.tags || []), ...tagsArray]),
        ];*/
        const oldTags = Array.isArray(existingUser.tags)
          ? existingUser.tags
          : [];
        const newTags = tagsArray.filter(
          (tag) => !oldTags.includes(tag) // only keep tags not already present
        );
        existingUser.Name = row.Name;
        existingUser.tags = [...oldTags, ...newTags];
        existingUser.adminReadLast = true;
        existingUser.CompanyName = row.CompanyName;
        existingUser.Designation = row.Designation;
        existingUser.PersonalEmail = row.PersonalEmail;
        existingUser.CompanyEmail = row.CompanyEmail;
        if (!existingUser.GroupName.includes(GroupName)) {
          existingUser.GroupName.push(GroupName);
        }
        await existingUser.save();
      } else {
        const formattedGroupName = [GroupName];
        existingUser = new Whatsapp({
          From: String(row.MobileNo).startsWith("91")
            ? row.MobileNo
            : `91${row.MobileNo}`,
          To: "919820770814",
          Name: row.Name,
          tags: tagsArray,
          adminReadLast: true,
          CompanyName: row.CompanyName,
          Designation: row.Designation,
          PersonalEmail: row.PersonalEmail,
          CompanyEmail: row.CompanyEmail,
          GroupName: formattedGroupName,
        });
        await existingUser.save();
      }
    }

    if (errorMessages.length > 0) {
      return res.status(400).json({
        success: false,
        errorType: "validation",
        error: errorMessages,
      });
    }
    fs.unlink(req.file.path, (err) => {
      if (err) console.error("Error deleting uploaded file:", err);
    });
    res
      .status(200)
      .json({ message: "Data uploaded successfully", success: true });
  } catch (error) {
    console.error(error);
    const err = error.message;
    res.status(500).json({
      error: err,
      err,
    });
  }
};

const handleGetContactDetailsUsingMobile = async (req, res) => {
  try {
    const Id = req.params.adminId;
    const MobileNo = req.params.mobileNo;
    const campName = req.query.campName; // Added campName parameter

    const AdminExists = await AdminModel.findById(Id);
    if (!AdminExists) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    // Get contact with Messages to check for replies
    const getContact = await Whatsapp.findOne({ From: MobileNo });
    if (!getContact) {
      return res.status(404).json({
        success: false,
        message: "Contact Not Found",
      });
    }

    let findCampaign;
    if (campName) {
      // Find the campaign to get template details and campaign date
      findCampaign = await CampaignModel.findOne({ CampainName: campName });
      if (!findCampaign) {
        return res.status(404).json({
          success: false,
          message: "Campaign Not Found",
        });
      }
    }

    const templateName = findCampaign?.TemplateName;
    const campaignDate = Math.floor(
      new Date(findCampaign?.createdAt).getTime() / 1000
    ); // to epoch seconds

    // Check if template exists in local database
    const templateExists = await TemplateModel.findOne({
      TemplateName: templateName,
    });

    let bodyTextToSearch;
    let hasReplied = false;

    if (!templateExists) {
      // Template doesn't exist locally, fetch from Facebook API
      const templateResponse = await axios.get(
        `https://graph.facebook.com/v22.0/${WABA_ID}/message_templates`,
        {
          headers: {
            Authorization: `Bearer ${systemToken}`,
          },
          params: {
            name: `${templateName}`,
          },
        }
      );
      bodyTextToSearch = templateResponse?.data?.data[0]?.components[1]?.text;
    } else {
      // Template exists locally, use MediaUrl
      bodyTextToSearch = templateExists.MediaUrl;
    }

    // Check for replies in Messages array
    if (getContact.Messages && Array.isArray(getContact.Messages)) {
      const messageArray = getContact.Messages;

      const mediaMsgIndex = messageArray.findIndex(
        (msg) =>
          msg.body === bodyTextToSearch && Number(msg.timestamp) >= campaignDate
      );

      if (mediaMsgIndex !== -1 && mediaMsgIndex < messageArray.length - 1) {
        hasReplied = messageArray
          .slice(mediaMsgIndex + 1)
          .some((msg) => msg.userType === "User");
      }
    }

    // Create response object without Messages but with Replayed status
    const contactResponse = {
      ...getContact.toObject(),
      Replayed: hasReplied,
    };

    // Remove Messages from response to keep it clean
    delete contactResponse.Messages;

    return res.status(200).json(contactResponse);
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: error.message,
    });
  }
};

const handleDeleteParticularGroup = async (req, res) => {
  try {
    const allWhatsappDocs = await Whatsapp.find({});

    if (!allWhatsappDocs || allWhatsappDocs.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No WhatsApp data found",
      });
    }

    let cleanedCount = 0;
    let deletedCount = 0;

    for (const doc of allWhatsappDocs) {
      const originalGroups = doc.GroupName || [];

      // Keep only "Clients"
      const updatedGroups = originalGroups.filter(
        (groupName) => groupName === "Clients"
      );

      if (updatedGroups.length === 0) {
        // No "Clients" group left → delete the whole document
        await Whatsapp.deleteOne({ _id: doc._id });
        deletedCount++;
      } else if (updatedGroups.length < originalGroups.length) {
        // Some groups were removed → update document
        doc.GroupName = updatedGroups;
        await doc.save();
        cleanedCount++;
      }
    }

    return res.status(200).json({
      success: true,
      message: "WhatsApp groups cleaned successfully",
      cleanedDocuments: cleanedCount,
      deletedDocuments: deletedCount,
    });
  } catch (error) {
    console.error("Error cleaning WhatsApp data:", error);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

const getDistinctGroups = async (req, res) => {
  try {
    // const { userId } = req.params;
    const { search } = req.query;

    let matchStage = {};

    // Only filter by userId if your schema actually has it
    // if (userId) {
    //   matchStage.userId = new mongoose.Types.ObjectId(userId);
    // }

    // Add search filter if provided
    if (search) {
      const searchRegex = new RegExp(search, "i");
      matchStage.$or = [
        { profile: searchRegex },
        { From: searchRegex },
        { Name: searchRegex },
        { CompanyName: searchRegex },
        { Designation: searchRegex },
        { PersonalEmail: searchRegex },
        { CompanyEmail: searchRegex },
        { tags: { $elemMatch: { $regex: searchRegex } } },
        { GroupName: { $elemMatch: { $regex: searchRegex } } },
      ];
    }

    const distinctGroups = await Whatsapp.aggregate([
      { $match: matchStage },
      { $unwind: "$GroupName" },
      { $match: { GroupName: { $exists: true, $ne: "" } } },
      { $group: { _id: "$GroupName" } },
      { $sort: { _id: 1 } },
    ]);

    const groups = distinctGroups.map((item) => item._id).filter(Boolean);

    return res.status(200).json({ success: true, data: groups });
  } catch (error) {
    console.error(error);
    return res
      .status(500)
      .json({ success: false, message: "Internal Server Error" });
  }
};

const getAllUniqueCompanyNames = async (req, res) => {
  try {
    const { id: userId } = req.params;

    const companies = await Whatsapp.distinct("CompanyName", {
      CompanyName: { $exists: true, $ne: null, $ne: "" },
    });

    return res.status(200).json({
      success: true,
      data: companies.sort(),
      message: "Unique company names fetched successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const getAllUniqueDesignations = async (req, res) => {
  try {
    const { id: userId } = req.params;

    const designations = await Whatsapp.distinct("Designation", {
      Designation: { $exists: true, $ne: null, $ne: "" },
    });

    return res.status(200).json({
      success: true,
      data: designations.sort(),
      message: "Unique designations fetched successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

const getAllUniqueCampaigns = async (req, res) => {
  try {
    const result = await Whatsapp.aggregate([
      // Only check that CampaignDetails exists & not empty
      {
        $match: {
          CampaignDetails: { $exists: true, $ne: [] },
        },
      },
      // Unwind array
      { $unwind: "$CampaignDetails" },
      // Group to get distinct campaign names
      { $group: { _id: "$CampaignDetails.campaignName" } },
      // Filter out null/empty names
      { $match: { _id: { $nin: [null, ""] } } },
      // Sort alphabetically
      { $sort: { _id: 1 } },
    ]);

    const campaigns = result.map((item) => item._id);

    return res.status(200).json({
      success: true,
      data: campaigns,
      count: campaigns.length,
      message: "Unique campaigns fetched successfully",
    });
  } catch (error) {
    console.error("Error in getAllUniqueCampaigns:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

// Ported from wazzup2 AdminController (demo-only: dbType ignored, demo DB).
const handleAddTagToContacts = async (req, res) => {
  try {
    const { adminId } = req.params;
    const { phoneNumbers, tag } = req.body;

    const admin = await AdminModel.findById(adminId);

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin Not Found",
      });
    }

    const result = await Whatsapp.updateMany(
      {
        From: { $in: phoneNumbers },
      },
      {
        $addToSet: {
          tags: tag,
        },
      }
    );

    return res.status(200).json({
      success: true,
      modified: result.modifiedCount,
      message: "Tags updated successfully",
    });
  } catch (err) {
    console.log(err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Ported from wazzup2 AdminController (demo-only).
const handleGetAllUniqueTags = async (req, res) => {
  try {
    const tags = await Whatsapp.distinct("tags");

    return res.status(200).json({
      success: true,
      data: tags.filter(Boolean).sort(),
    });
  } catch (error) {
    console.log(error);

    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

// Ported from wazzup2 AdminRoute inline handler (demo-only: no dbType requirement).
const deleteSelectedContacts = async (req, res) => {
  try {
    const { adminId } = req.params;

    if (!adminId) {
      return res.status(400).json({ message: "adminId is required" });
    }

    const phoneNumbers = Array.isArray(req.body?.phoneNumbers)
      ? req.body.phoneNumbers
      : [];

    if (phoneNumbers.length === 0) {
      return res.status(400).json({ message: "phoneNumbers is required" });
    }

    const result = await Whatsapp.deleteMany({
      From: { $in: phoneNumbers },
    });

    return res.json({ deletedCount: result?.deletedCount ?? 0 });
  } catch (err) {
    console.error("deleteSelectedContacts error:", err);
    return res.status(500).json({ message: err?.message || "Internal server error" });
  }
};

// Ported from wazzup2 AdminController (demo-only).
const getDistinctCampaignsWithStatus = async (req, res) => {
  try {
    const { status } = req.query;

    const matchCondition = {
      CampaignDetails: { $exists: true, $ne: [] }
    };

    if (status && status !== "") {
      matchCondition["CampaignDetails.status"] = status;
    }

    const result = await Whatsapp.aggregate([
      { $match: matchCondition },
      { $unwind: "$CampaignDetails" },
      ...(status && status !== "" ? [
        { $match: { "CampaignDetails.status": status } }
      ] : []),
      { $group: { _id: "$CampaignDetails.campaignName" } },
      { $match: { _id: { $nin: [null, ""] } } },
      { $sort: { _id: 1 } },
    ]);

    const campaigns = result.map((item) => item._id);

    return res.status(200).json({
      success: true,
      data: campaigns,
      count: campaigns.length,
      message: "Unique campaigns fetched successfully",
    });
  } catch (error) {
    console.error("Error in getDistinctCampaignsWithStatus:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

Object.assign(module.exports, {
  handleGetAllUserContacts,
  handleGetAllContactsWithoutPagination,
  handleGetAllContactNumbers,
  handleAddContactListByAdmin,
  handleUpdateUserDetails,
  handleCreateNewContact,
  handleDeleteParticularContactDetails,
  handleAddGroupContactListByAdmin,
  handleGetContactDetailsUsingMobile,
  handleDeleteParticularGroup,
  getDistinctGroups,
  getAllUniqueCompanyNames,
  getAllUniqueDesignations,
  getAllUniqueCampaigns,
  handleAddTagToContacts,
  handleGetAllUniqueTags,
  deleteSelectedContacts,
  getDistinctCampaignsWithStatus
});
