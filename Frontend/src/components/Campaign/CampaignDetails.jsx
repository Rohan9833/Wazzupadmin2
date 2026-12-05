import { useLocation, useNavigate, useParams } from "react-router-dom";
import Header from "../Header/Header";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { TableVirtuoso } from "react-virtuoso";
import axios from "axios";
import { io } from "socket.io-client";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import toast from "react-hot-toast";
import { IoRefreshCircleOutline } from "react-icons/io5";
import { FaDownload } from "react-icons/fa";
import React from "react";

const API_BASE =
  window.env?.REACT_APP_API_URL ||
  import.meta.env.VITE_API_URL ||
  "https://febutazchampions.digilateral.com";

const isValidObjectId = (id) => /^[0-9a-fA-F]{24}$/.test(String(id || ""));

const VirtuosoTable = React.forwardRef((props, ref) => (
  <table
    {...props}
    ref={ref}
    className="min-w-full table-fixed divide-y divide-gray-300"
  />
));

const VirtuosoHead = React.forwardRef((props, ref) => (
  <thead
    {...props}
    ref={ref}
    className="bg-gray-100"
  />
));

const VirtuosoRow = React.forwardRef((props, ref) => (
  <tr
    {...props}
    ref={ref}
    className="hover:bg-gray-50 border-b"
  />
));
// ✅ Memoized color generator to prevent recalculation
const getUniqueColor = (() => {
  const colors = [
    "#6366F1", "#F59E0B", "#10B981", "#EF4444", "#8B5CF6",
    "#14B8A6", "#E11D48", "#7C3AED", "#F97316", "#059669", "#EC4899"
  ];
  const cache = new Map();
  
  return (tag) => {
    if (cache.has(tag)) return cache.get(tag);
    let hash = 0;
    for (let i = 0; i < tag.length; i++) {
      hash = tag.charCodeAt(i) + ((hash << 5) - hash);
    }
    const color = colors[Math.abs(hash) % colors.length];
    cache.set(tag, color);
    return color;
  };
})();

// ✅ Memoized date formatters
const formatDateStamp = (timestamp) => {
  if (!timestamp) return "-";
  const date = new Date(timestamp);
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatTimestamp = (timestamp) => {
  if (!timestamp) return "-";
  const date = new Date(timestamp * 1000);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatDateStamp1 = (timestamp) => {
  if (!timestamp) return "-";
  const date = new Date(timestamp);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

  const CampaignDetails = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { campaignName, templateName } = location.state || {};
  const pageName = "Campaign Detail";
  const { id: userId } = useParams();
  const [loading, setLoading] = useState(false);
  const [campaignData, setCampaignData] = useState([]);
  const [contactDetails, setContactDetails] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [refreshCampaignData, setRefreshCampaignData] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState(null);
  // const [isFetchingContacts, setIsFetchingContacts] = useState(false);
  // const abortControllerRef = useRef(null);

  const normalizePhone = (phone = "") => String(phone || "").replace(/\D/g, "");

  const socketRef = useRef(null);

  // ✅ Memoized filter function with useMemo
  const filteredContacts = useMemo(() => {
    if (!selectedFilter) return contactDetails;
    
    return contactDetails.filter((contact) => {
      const status = contact?.status?.toLowerCase();
      
      switch (selectedFilter) {
        case "sent":
          return status === "sent" || status === "delivered" || status === "read";
        case "delivered":
          return status === "delivered" || status === "read";
        case "read":
          return status === "read";
        case "failed":
          return status === "failed";
        case "replied":
          return contact?.Replayed === true;
        default:
          return false;
      }
    });
  }, [contactDetails, selectedFilter]);

  // ✅ Memoized sorted data (avoid reverse mutation)
  const sortedFilteredContacts = useMemo(() => {
    return [...filteredContacts].sort((a, b) => {
      const at = a?.timestamp ? Number(a.timestamp) : 0;
      const bt = b?.timestamp ? Number(b.timestamp) : 0;
      return bt - at;
    });
  }, [filteredContacts]);

  // ✅ Optimized status counts with useMemo
  const statusCounts = useMemo(() => {
    const details = campaignData[0]?.CampaignDetails || [];
    const counts = { Read: 0, Delivered: 0, Failed: 0, Sent: 0, Replayed: 0 };
    
    details.forEach((item) => {
      const status = item.status?.toLowerCase();
      const Replayed = item?.Replayed;
      
      if (status === "read") counts.Read++;
      else if (status === "failed") counts.Failed++;
      if (Replayed === true) counts.Replayed++;
      if (status === "read" || status === "delivered" || status === "sent") counts.Sent++;
      if (status === "delivered" || status === "read") counts.Delivered++;
    });
    
    return counts;
  }, [campaignData]);

  // ✅ Fetch campaign details with abort controller
useEffect(() => {
  const controller = new AbortController();

  const fetchPlanDetails = async () => {
    if (!campaignName || !templateName || !userId) return;
    if (!isValidObjectId(userId)) {
      toast.error("Invalid admin id");
      return;
    }

    try {
      const response = await axios.get(
        `${API_BASE}/api/admin/SigleCampaignDetails/${userId}`,
        {
          params: {
            campaignName,
            templateName,
            dbType: "demo",
          },
          signal: controller.signal,
        }
      );

      setCampaignData([response.data]);
      setContactDetails(response.data.CampaignDetails || []);
    } catch (err) {
      if (
        err.name !== "AbortError" &&
        err.name !== "CanceledError"
      ) {
        toast.error(err.message || "Failed to fetch campaign details");
      }
    }
  };

  fetchPlanDetails();

  return () => controller.abort();
}, [campaignName, templateName, refreshCampaignData, userId]);

  // ✅ Optimized contact details fetching with parallel batch processing
//   useEffect(() => {
//     const fetchContactDetails = async () => {
//       if (!campaignData.length || !campaignData[0]?.CampaignDetails?.length) return;
//       if (isFetchingContacts) return;
      
//       setIsFetchingContacts(true);
//       const abortController = new AbortController();
      
//       try {
//         const campaignDetails = campaignData[0].CampaignDetails;
//         const campName = campaignData[0]?.CampainName;
//         console.log("campaignData[0]", campaignData[0]);
// console.log("CampainName:", campaignData[0]?.CampainName);
// console.log("CampaignDetails:", campaignDetails);
//         // ✅ Process in optimized batches with proper error handling
//         const BATCH_SIZE = 20;
//         const DELAY_BETWEEN_BATCHES = 100;
        
//         const contactEntries = campaignDetails.map((detail) => {
//   console.log("DETAIL:", detail);

//   return {
//     contactNo: detail.ContactNo,
//     timestamp: detail.timestamp,
//     status: detail.status,
//     FailureCount: detail.FailureCount,
//     FailureReason: detail.FailureReason,
//   };
// });
        
//         const results = [];
        
//         for (let i = 0; i < contactEntries.length; i += BATCH_SIZE) {
//           const batch = contactEntries.slice(i, i + BATCH_SIZE);
//           console.log("Sending request:", {
//   campName,
//   contactNo: contactEntries.contactNo,
// });
//           const batchPromises = batch.map((entry) =>
//             axios
//               .get(
//                 `${import.meta.env.VITE_API_URL}/api/admin/getContactDetailsUsingMobile/${userId}/${entry.contactNo}?campName=${campName}`,
//                 { signal: abortController.signal, timeout: 10000 }
//               )
//               .then((res) => ({
//                 ...res.data,
//                 timestamp: entry.timestamp,
//                 status: entry.status,
//                 FailureCount: entry.FailureCount,
//                 FailureReason: entry.FailureReason,
//               }))
//               .catch((err) => {
//                 if (err.name !== "AbortError" && err.name !== "CanceledError") {
//                   console.error("Error for contact:", entry.contactNo, err.message);
//                 }
//                 return {
//                   From: entry.contactNo,
//                   timestamp: entry.timestamp,
//                   status: entry.status || "unknown",
//                   FailureCount: entry.FailureCount || 0,
//                   FailureReason: entry.FailureReason || "Fetch failed",
//                   Name: "-",
//                   profile: "-",
//                 };
//               })
//           );
          
//           const batchResults = await Promise.all(batchPromises);
//           results.push(...batchResults);
          
//           // ✅ Small delay between batches
//           if (i + BATCH_SIZE < contactEntries.length) {
//             await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_BATCHES));
//           }
//         }
        
//         setContactDetails(results);
//       } catch (err) {
//         if (err.name !== "AbortError" && err.name !== "CanceledError") {
//           console.error("Error fetching contact details:", err);
//           toast.error("Failed to load contact details");
//         }
//       } finally {
//         setIsFetchingContacts(false);
//       }
//     };
    
//     fetchContactDetails();
    
//     return () => {
//       abortControllerRef.current?.abort();
//     };
//   }, [campaignData, userId]);

  // ✅ Webhook status realtime updates (CampaignStatusUpdated)
 useEffect(() => {
  const dbType = localStorage.getItem("dbType") === "company" ? "company" : "demo";
  if (!userId) return;

  if (socketRef.current) {
    socketRef.current.disconnect();
    socketRef.current = null;
  }

  // ✅ Use environment variable or fallback to production URL
  const SOCKET_URL = API_BASE;
  
  const socket = io(SOCKET_URL, {
    query: { dbType },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 20000,
  });

  socket.on("connect", () => {
    console.log("✅ Campaign socket connected:", dbType, socket.id);
  });

  socket.on("connect_error", (err) => {
    console.error("❌ Socket connection error:", err.message);
  });

  socket.on("disconnect", (reason) => {
    console.log("🔌 Socket disconnected:", reason);
  });

  // ✅ Listen for CampaignStatusUpdated events
  socket.on("CampaignStatusUpdated", (payload) => {
    console.log("📡 CampaignStatusUpdated received:", payload);
    
    const data = payload?.data ?? payload;
    const statusId = data?.statusId;
    const status = data?.status;
    const recipientId = data?.recipientId;

    if (!statusId || !status) return;

    console.log(`🔄 Updating status for ${recipientId} to ${status}`);

    // Update campaignData (source of truth for derived counts)
    setCampaignData((prev) => {
      if (!Array.isArray(prev) || prev.length === 0) return prev;

      return prev.map((doc) => {

        const details = Array.isArray(doc?.CampaignDetails) ? doc.CampaignDetails : [];
        let changed = false;

        const updatedDetails = details.map((d) => {
          // Match ONLY by statusId. Matching by phone alone is unsafe:
          // the same contact can be in several running campaigns, and a
          // status meant for another campaign would corrupt this one.
          const matchByStatusId = d?.statusId && String(d.statusId) === String(statusId);

          if (!matchByStatusId) return d;
          if (d?.status === status) return d;

          changed = true;
          const nextObj = { ...d, status };

          if (status === "failed") {
            if (typeof payload?.FailureReason === "string" && payload.FailureReason) {
              nextObj.FailureReason = payload.FailureReason;
            }
          }

          // ✅ If status is "sent", reset failure count
          if (status === "sent" || status === "delivered") {
            nextObj.FailureCount = 0;
            delete nextObj.FailureReason;
          }

          return nextObj;
        });

        if (!changed) return doc;
        return { ...doc, CampaignDetails: updatedDetails };
      });
    });

    // Update contactDetails table rows immediately (statusId match only)
    if (statusId) {
      setContactDetails((prev) => {
        if (!Array.isArray(prev)) return prev;

        return prev.map((c) => {
          if (!c?.statusId || String(c.statusId) !== String(statusId)) return c;
          if (c.status === status) return c;
          
          const updated = { ...c, status };
          // ✅ Reset failure fields if status is successful
          if (status === "sent" || status === "delivered") {
            updated.FailureCount = 0;
            delete updated.FailureReason;
          }
          return updated;
        });
      });
    }
    
  });

  // ✅ Listen for UpdateMsg events (from retry/status updates)
 socket.on("UpdateMsg", (payload) => {
  console.log("📡 UpdateMsg received:", payload);

  const data = payload?.data ?? payload;

  if (!data?.CampaignDetails) return;

  // Only apply updates that belong to the campaign open on this page.
  // The socket is shared per database, so UpdateMsg events for other
  // (or partially updated) campaigns arrive here too — without this
  // check, any of them would replace this page's data wholesale.
  const payloadCampaign = data?.CampainName ?? data?.CampaignName ?? data?.campaignName;
  const payloadTemplate = data?.TemplateName ?? data?.templateName;

  if (!payloadCampaign) return; // cannot verify ownership — ignore
  if (campaignName && String(payloadCampaign) !== String(campaignName)) return;
  if (payloadTemplate && templateName && String(payloadTemplate) !== String(templateName)) return;

  setCampaignData([data]);
  setContactDetails(data.CampaignDetails);
});

  // ✅ Listen for StatusChange events
  socket.on("StatusChange", (payload) => {
  console.log("📡 StatusChange received:", payload);
});

  // ✅ Listen for MessagePricingUpdated events
 socket.on("MessagePricingUpdated", (payload) => {
  console.log("📡 MessagePricingUpdated received:", payload);
});
  // ✅ Handle reconnection
socket.on("reconnect", (attemptNumber) => {
  console.log(`🔄 Socket reconnected after ${attemptNumber} attempts`);
});
  socketRef.current = socket;

  return () => {
    console.log("🧹 Cleaning up socket connection");
    socket.off("CampaignStatusUpdated");
    socket.off("UpdateMsg");
    socket.off("StatusChange");
    socket.off("MessagePricingUpdated");
    socket.off("connect");
    socket.off("connect_error");
    socket.off("disconnect");
    socket.off("reconnect");
    socket.disconnect();
    if (socketRef.current === socket) socketRef.current = null;
  };
}, [userId, campaignName, templateName]);

  // ✅ Memoized export function
  const exportToExcel = useCallback((data) => {
    if (!data || data.length === 0) {
      toast.error("No data to export");
      return;
    }
    
    const formattedData = data.map((item) => ({
      Name: item?.Name || "-",
      ProfileName: item?.profile || "-",
      PhoneNo: item?.From || "-",
      DateOfCreation: item?.createdAt ? formatDateStamp(item?.createdAt) : "-",
      Time: item?.timestamp ? formatTimestamp(item?.timestamp) : "-",
      Designation: item?.Designation || "-",
      CompanyName: item?.CompanyName || "-",
      CompanyEmail: item?.CompanyEmail || "-",
      PersonalEmail: item?.PersonalEmail || "-",
      Status: item?.status || "-",
      "Retry Attempt": item?.FailureCount || 0,
      "Failure Reason": item?.FailureReason || "-",
      "Start At": campaignData[0]?.createdAt ? formatDateStamp1(campaignData[0]?.createdAt) : "-",
      "Completed At": item?.timestamp ? formatTimestamp(item?.timestamp) : "-",
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");

    const excelBuffer = XLSX.write(workbook, {
      bookType: "xlsx",
      type: "array",
    });

    const blob = new Blob([excelBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    saveAs(blob, "Contacts.xlsx");
  }, [campaignData]);

  // ✅ Handle retry
const handleRetrySendingMessage = useCallback(async (campaignName,
    templateName) => {
  if (!campaignName || !templateName) {
  toast.error("Invalid campaign");
  return;
}
  
  const failedContacts = campaignData[0]?.CampaignDetails?.filter(
    (item) => item.status === "failed"
  )?.map((item) => item.ContactNo);
  
  if (!failedContacts || failedContacts.length === 0) {
    toast.error("No failed contacts to retry");
    return;
  }
  
  setLoading(true);
  try {
    const dbType = localStorage.getItem("dbType") || "demo";
    
    const response = await axios.post(
      `${API_BASE}/api/admin/retrySendingTemplate/${userId}`,
      {
        campaignName,
        templateName,
        FailedContactNo: failedContacts,
    },
    {
        params: { dbType },
    }
);
    
    setShowModal(false);
    toast.success(response.data?.message || "Retry started successfully");
    
    // ✅ Optimistically update status to "sent" for failed contacts
    setContactDetails(prev => 
      prev.map(contact => {
        const contactNo = contact?.From || contact?.ContactNo;
        if (contactNo && failedContacts.includes(contactNo)) {
          return { ...contact, status: "sent", FailureCount: 0 };
        }
        return contact;
      })
    );
    
    // ✅ Refresh campaign data after retry
    setTimeout(() => {
      setRefreshCampaignData(prev => !prev);
    }, 2000);
    
  } catch (error) {
    toast.error(error?.response?.data?.message || "Retry failed");
  } finally {
    setLoading(false);
  }
}, [campaignData, userId]);

  const handleToggleTags = useCallback(() => {
    setShowAllTags((prev) => !prev);
  }, []);

  const handleClick = useCallback((contactNo) => {
    if (!contactNo) return;
    navigate(`/replyPage/${userId}`);
    localStorage.setItem("ReplyedMobNo", contactNo);
  }, [navigate, userId]);

  // ✅ Memoized table row renderer
  const renderRow = useCallback((index, msg) => {
    const tags = Array.isArray(msg?.tags) ? msg.tags : [];
    const hasTags = tags.length > 0;
    
    return (
      <>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.Name || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.profile || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.status || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.FailureCount || "0"}
        </td>
        <td className="py-2 px-4 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.FailureReason || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.From || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.createdAt ? formatDateStamp(msg?.createdAt) : "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.updatedAt ? formatDateStamp(msg?.updatedAt) : "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {hasTags ? (
            <div className={`flex ${showAllTags ? "flex-col" : "flex-row"} justify-center items-center gap-1`}>
              {(showAllTags ? tags : tags.slice(-2)).map((tag, i) => (
                <span
                  key={i}
                  className="px-2 py-1 rounded-full text-white text-xs font-medium"
                  style={{ backgroundColor: getUniqueColor(tag) }}
                >
                  {tag}
                </span>
              ))}
              {!showAllTags && tags.length > 2 && (
                <span
                  className="px-2 py-1 rounded-full bg-gray-300 text-gray-700 text-xs font-medium cursor-pointer"
                  onClick={() => setShowAllTags(true)}
                >
                  +{tags.length - 2}
                </span>
              )}
              {showAllTags && tags.length > 2 && (
                <span
                  className="px-2 py-1 rounded-full bg-gray-300 text-gray-700 text-xs font-medium cursor-pointer"
                  onClick={() => setShowAllTags(false)}
                >
                  Show less
                </span>
              )}
            </div>
          ) : "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.CompanyName || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.Designation || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.PersonalEmail || "-"}
        </td>
        <td className="py-2 text-center whitespace-nowrap text-sm text-gray-700 bg-white">
          {msg?.CompanyEmail || "-"}
        </td>
        <td className="py-2 text-center text-sm text-gray-700 bg-white">
          {campaignData[0]?.createdAt ? formatDateStamp1(campaignData[0]?.createdAt) : "-"}
        </td>
        <td className="py-2 text-center text-sm text-gray-700 bg-white">
          {msg?.timestamp ? formatTimestamp(msg?.timestamp) : "-"}
        </td>
      </>
    );
  }, [campaignData, showAllTags]);

  return (
    <div className="w-full">
      <div className="bg-[#ece5dd] h-[100dvh] overflow-hidden">
        <div className="bg-[#dcf8c6] mb-[-5px]">
          <Header pageName={pageName} />
        </div>
        <nav className="block w-full max-w-full bg-transparent text-black shadow-none rounded-xl transition-all px-0 py-1">
          <div className="flex flex-col-reverse justify-between gap-6 md:flex-row md:items-center">
            <div className="relative top-[-10px] w-[100vw] sm:w-[100vw] ml-4 mr-4">
              {/* Status Cards */}
              <div className="flex gap-4 justify-center my-4 flex-wrap">
                <div
                  onClick={() => setSelectedFilter(null)}
                  className="w-32 h-24 cursor-pointer bg-orange-100 text-orange-800 border border-orange-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">
                    {campaignData[0]?.CampaignDetails?.length || 0}
                  </span>
                  <span className="text-sm font-medium">Total Contacts</span>
                </div>
                <div
                  onClick={() => setSelectedFilter("sent")}
                  className="w-32 h-24 cursor-pointer bg-yellow-100 text-yellow-800 border border-yellow-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">{statusCounts.Sent}</span>
                  <span className="text-sm font-medium">Sent</span>
                </div>
                <div
                  onClick={() => setSelectedFilter("delivered")}
                  className="w-32 h-24 cursor-pointer bg-blue-100 text-blue-800 border border-blue-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">{statusCounts.Delivered}</span>
                  <span className="text-sm font-medium">Delivered</span>
                </div>
                <div
                  onClick={() => setSelectedFilter("read")}
                  className="w-32 h-24 cursor-pointer bg-green-100 text-green-800 border border-green-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">{statusCounts.Read}</span>
                  <span className="text-sm font-medium">Read</span>
                </div>
                <div
                  onClick={() => setSelectedFilter("failed")}
                  className="w-32 h-24 cursor-pointer bg-red-100 text-red-800 border border-red-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">{statusCounts.Failed}</span>
                  <span className="text-sm font-medium">Failed</span>
                </div>
                <div
                  onClick={() => setSelectedFilter("replied")}
                  className="w-32 h-24 cursor-pointer bg-pink-100 text-pink-800 border border-pink-500 rounded-md shadow flex flex-col items-center justify-center"
                >
                  <span className="text-2xl font-semibold">{statusCounts.Replayed}</span>
                  <span className="text-sm font-medium">Replied</span>
                </div>
              </div>

              {/* Controls */}
              <div className="w-full flex justify-between gap-4 mb-2 flex-wrap">
                <div className="flex items-center justify-center gap-4">
                  <IoRefreshCircleOutline
                    size={30}
                    className="cursor-pointer hover:opacity-70 transition-opacity"
                    onClick={() => setRefreshCampaignData((prev) => !prev)}
                  />
                  <h1 className="font-bold whitespace-nowrap">
                    Campaign Name:{" "}
                    <span className="font-normal">
                      {campaignData[0]?.CampainName || "Loading..."}
                    </span>
                  </h1>
                </div>
                <div className="flex justify-center items-center gap-4">
                  <button
                    onClick={() => setShowModal(true)}
                    disabled={loading}
                    className={`rounded-full py-2 px-3 text-sm text-white transition-colors ${
                      loading
                        ? "bg-gray-500 cursor-not-allowed"
                        : "bg-red-500 hover:bg-red-600"
                    }`}
                  >
                    Retry Failed
                  </button>
                  <button
                    title="Download Excel"
                    onClick={() => exportToExcel(contactDetails)}
                    className="rounded-full py-2 px-3 bg-[#25d366] hover:bg-[#128c7e] text-sm text-white transition-colors"
                  >
                    <FaDownload size={20} />
                  </button>
                </div>
              </div>

              {/* Modal */}
              {showModal && (
                <div className="fixed inset-0 z-10 flex items-center justify-center bg-black bg-opacity-50">
                  <div className="bg-white p-6 rounded-lg max-w-sm w-full mx-4">
                    <p className="mb-4 text-center">
                      Are you sure you want to Resend Template?
                    </p>
                    <div className="flex justify-center gap-3">
                      <button
                        onClick={() => handleRetrySendingMessage(
    campaignData[0]?.CampainName,
    campaignData[0]?.TemplateName
)}
                        disabled={loading}
                        className={`px-4 py-2 rounded text-white transition-colors ${
                          loading ? "bg-gray-300" : "bg-red-500 hover:bg-red-600"
                        }`}
                      >
                        Yes
                      </button>
                      <button
                        onClick={() => setShowModal(false)}
                        className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded transition-colors"
                      >
                        No
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Table */}
              <div className="h-[65vh] overflow-x-auto bg-white rounded-lg shadow">
                <TableVirtuoso
                  data={sortedFilteredContacts}
                  fixedHeaderContent={() => (
                    <tr>
                      <th className="px-12 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Name</th>
                      <th className="px-4 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Profile Name</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Status</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Retry Attempt</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Failure Reason</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Phone Number</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Date of Creation</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Modified Date</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Tags</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Company Name</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Designation</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Personal Email</th>
                      <th className="px-2 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Company Email</th>
                      <th className="px-[4rem] py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Start At</th>
                      <th className="px-8 py-3 text-center text-xs font-medium text-gray-600 uppercase tracking-wider sticky top-0 bg-gray-100 z-10 whitespace-nowrap">Completed On</th>
                    </tr>
                  )}
                  itemContent={renderRow}
                   components={{
      Table: VirtuosoTable,
      TableHead: VirtuosoHead,
      TableRow: VirtuosoRow,
  }}
                />
              </div>
            </div>
          </div>
        </nav>
      </div>
    </div>
  );
};

export default CampaignDetails;
