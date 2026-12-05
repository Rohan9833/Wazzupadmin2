import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  memo,
} from "react";
import axios from "axios";
import { IoCheckmark, IoCheckmarkDoneSharp, IoCall } from "react-icons/io5";
import { MdErrorOutline, MdContentCopy } from "react-icons/md";
import { LuReply } from "react-icons/lu";
import { IoMdDownload } from "react-icons/io";
import { RxCross1 } from "react-icons/rx";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import { FaFilePdf, FaFileAlt } from "react-icons/fa";
import { BsPlayCircleFill } from "react-icons/bs";
import TranslationImg from "../../../public/Translation_on_us_digiLATERAL.jpg";
import PropTypes from "prop-types";

// Constants
const isValidObjectId = (id) => /^[0-9a-fA-F]{24}$/.test(id);
const BASE_URL = `${import.meta.env.VITE_API_URL}/s3_uploads/`;
const getDbType = () => {
  const dbType = localStorage.getItem("dbType");
  return dbType === "company" ? "company" : "demo";
};

// Utility functions
const formatTimestamp = (ts) => {
  const d = new Date(ts * 1000);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
};

// Parser function
const parseWA = (text) => {
  if (!text) return null;
  return text.split("\n").map((line, li, arr) => {
    const tokens = [];
    let remaining = line;
    const patterns = [
      { re: /\*([^*]+)\*/, tag: "strong" },
      { re: /_([^_]+)_/, tag: "em" },
      { re: /~([^~]+)~/, tag: "del" },
      { re: /`([^`]+)`/, tag: "code" },
    ];
    let safe = 0;
    while (remaining.length > 0 && safe++ < 500) {
      let earliest = null,
        idx = Infinity;
      for (const p of patterns) {
        const m = p.re.exec(remaining);
        if (m && m.index < idx) {
          earliest = { match: m, tag: p.tag };
          idx = m.index;
        }
      }
      if (!earliest) {
        tokens.push(remaining);
        break;
      }
      if (idx > 0) tokens.push(remaining.slice(0, idx));
      const Tag = earliest.tag;
      tokens.push(
        React.createElement(Tag, { key: `${li}-${idx}` }, earliest.match[1]),
      );
      remaining = remaining.slice(idx + earliest.match[0].length);
    }
    return (
      <React.Fragment key={li}>
        {tokens}
        {li < arr.length - 1 && <br />}
      </React.Fragment>
    );
  });
};

// Memoized components
const MsgMeta = memo(({ timestamp, isAdmin, status, light = false }) => {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        marginTop: 4,
        gap: 4,
      }}
    >
      <span
        style={{
          fontSize: "11px",
          color: light ? "rgba(255,255,255,0.8)" : "#8696a0",
          lineHeight: 1.2,
        }}
      >
        {formatTimestamp(timestamp)}
      </span>
      {isAdmin && <StatusTick status={status} />}
    </div>
  );
});

const StatusTick = memo(({ status }) => {
  if (!status) return null;
  const styles = {
    read: { color: "#53bdeb" },
    delivered: { color: "#8696a0" },
    sent: { color: "#8696a0" },
    failed: { color: "#ef4444" },
  };

  const icons = {
    read: (
      <IoCheckmarkDoneSharp
        size={15}
        style={{ ...styles.read, marginLeft: 2 }}
      />
    ),
    delivered: (
      <IoCheckmarkDoneSharp
        size={15}
        style={{ ...styles.delivered, marginLeft: 2 }}
      />
    ),
    sent: <IoCheckmark size={15} style={{ ...styles.sent, marginLeft: 2 }} />,
    failed: (
      <MdErrorOutline size={15} style={{ ...styles.failed, marginLeft: 2 }} />
    ),
  };

  return icons[status] || null;
});

const Tail = memo(({ isAdmin, color }) => {
  return (
    <div
      style={{
        position: "absolute",
        [isAdmin ? "right" : "left"]: -6,
        bottom: 0,
        width: 8,
        height: 13,
        overflow: "hidden",
      }}
    >
      {isAdmin ? (
        <svg viewBox="0 0 8 13" width="8" height="13">
          <path d="M 8 0 L 8 13 L 0 13" fill={color} />
        </svg>
      ) : (
        <svg viewBox="0 0 8 13" width="8" height="13">
          <path d="M 0 0 L 0 13 L 8 13" fill={color} />
        </svg>
      )}
    </div>
  );
});

const DocCard = memo(({ url, filename, timestamp, isAdmin, status }) => {
  const isPdf = filename?.toLowerCase().endsWith(".pdf");
  return (
    <div style={{ marginBottom: 2 }}>
      <a
        href={url}
        download={filename}
        target="_blank"
        rel="noopener noreferrer"
        style={{ textDecoration: "none" }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            background: "rgba(0,0,0,0.04)",
            borderRadius: 8,
            padding: "10px 14px",
            minWidth: 180,
            maxWidth: 240,
            transition: "background 0.15s",
          }}
          onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.08)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.04)"}
        >
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 8,
              background: isPdf ? "#e53e3e" : "#4a5568",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {isPdf ? (
              <FaFilePdf size={20} color="#fff" />
            ) : (
              <FaFileAlt size={20} color="#fff" />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: "#1a1a1a",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {filename || "Document"}
            </div>
            <div style={{ fontSize: 11, color: "#8696a0", marginTop: 2 }}>
              {isPdf ? "PDF Document" : "Document"}
            </div>
          </div>
          <IoMdDownload size={18} color="#6b7280" />
        </div>
      </a>
      <MsgMeta timestamp={timestamp} isAdmin={isAdmin} status={status} />
    </div>
  );
});

const TemplateBtns = memo(
  ({ buttons, renderWithVars, userId, msgFrom, msgId }) => {
    const handleButtonClick = useCallback(
      async (btn) => {
        if (!userId || !isValidObjectId(userId)) {
          console.error("Invalid userId for button click");
          return;
        }

        const buttonTitle = btn.text || btn.reply?.title;

        try {
          await axios.post(
            `${import.meta.env.VITE_API_URL}/api/admin/replyParticularMessage/${userId}`,
            {
              to: msgFrom,
              message: buttonTitle,
              messageId: msgId,
            },
            {
              params: { dbType: getDbType() },
            },
          );
        } catch (error) {
          console.error("Failed to send button response:", error);
        }
      },
      [userId, msgFrom, msgId],
    );

    return (
      <div style={{ borderTop: "1px solid rgba(0,0,0,0.06)", marginTop: 6 }}>
        {buttons.map((btn, i) => (
          <React.Fragment key={i}>
            <button
              onClick={() => handleButtonClick(btn)}
              style={{
                width: "100%",
                padding: "10px 8px",
                background: "none",
                border: "none",
                color: "#009de2",
                fontSize: "13px",
                fontWeight: 500,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                transition: "background 0.15s",
                borderRadius: 4,
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,157,226,0.05)"}
              onMouseLeave={(e) => e.currentTarget.style.background = "none"}
            >
              {btn.type === "QUICK_REPLY" && <LuReply size={14} />}
              {btn.type === "URL" && <FaArrowUpRightFromSquare size={13} />}
              {btn.type === "COPY_CODE" && <MdContentCopy size={13} />}
              {btn.type === "PHONE_NUMBER" && <IoCall size={13} />}
              {btn.type === "FLOW" && <BsPlayCircleFill size={14} />}
              {renderWithVars(btn.text || btn.reply?.title)}
            </button>
            {i < buttons.length - 1 && (
              <hr
                style={{
                  border: "none",
                  borderTop: "1px solid rgba(0,0,0,0.06)",
                  margin: "0 12px",
                }}
              />
            )}
          </React.Fragment>
        ))}
      </div>
    );
  },
);

// Consent message renderer
const consentCache = new Map();

const ConsentMessageRenderer = memo(
  ({ msg, isAdmin, phoneNumber, userId }) => {
    const [consentData, setConsentData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    useEffect(() => {
      const fetchConsent = async () => {
        try {
          if (!phoneNumber) {
            setError(true);
            setLoading(false);
            return;
          }

          // ✅ Include dbType in cache key
          const cacheKey = `${phoneNumber}_${getDbType()}`;
          const cached = consentCache.get(cacheKey);
          if (cached && Date.now() - cached.timestamp < 60000) {
            setConsentData(cached.data);
            setLoading(false);
            return;
          }

          const response = await axios.get(
            `${import.meta.env.VITE_API_URL}/api/admin/getConsentByPhone/${phoneNumber}`,
            {
              params: {
                dbType: getDbType(),
              },
            }
          );

          if (response.data.success) {
            consentCache.set(cacheKey, {
              data: response.data.data,
              timestamp: Date.now(),
            });
            setConsentData(response.data.data);
          } else {
            setError(true);
          }
        } catch (err) {
          console.error("Failed to fetch consent data:", err);
          setError(true);
        } finally {
          setLoading(false);
        }
      };

      fetchConsent();
    }, [phoneNumber]);

    if (loading) {
      return (
        <div
          style={{
            width: 260,
            padding: 20,
            textAlign: "center",
            color: "#8696a0",
          }}
        >
          Loading consent...
        </div>
      );
    }

    if (error || !consentData) {
      return (
        <div style={{ fontSize: 13, color: "#111", padding: "4px 0" }}>
          {parseWA(msg.body || "Consent message")}
        </div>
      );
    }

    const consentText =
      consentData.consentMessage ||
      `I, Dr. ${
        consentData.doctorName || "Doctor"
      }, give my consent to ${
        consentData.companyName || "Healthcare Provider"
      } for conducting patient assessment tests and for receiving patient assessment reports and related communication through WhatsApp.
I understand that these reports are for clinical awareness only and not for diagnostic or treatment purposes.
This message confirms my consent to receive such communication and reports on my registered WhatsApp number.`;

    return (
      <div style={{ width: "100%", maxWidth: 280 }}>
        <div
          style={{
            fontSize: 13,
            lineHeight: 1.7,
            color: "#1a1a1a",
            marginBottom: 8,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {parseWA(consentText)}
        </div>

        <MsgMeta
          timestamp={msg.timestamp}
          isAdmin={isAdmin}
          status={msg.status}
        />

        <div
          style={{
            borderTop: "1px solid rgba(0,0,0,0.06)",
            marginTop: 8,
            paddingTop: 4,
          }}
        >
          <div
            style={{
              width: "100%",
              padding: "10px 8px",
              color: "#059669",
              fontSize: 13,
              fontWeight: 600,
              textAlign: "center",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 8,
              borderRadius: 4,
              transition: "background 0.15s",
              cursor: "pointer",
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = "rgba(5,150,105,0.05)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "none"}
          >
            <span style={{ fontSize: 16 }}>✅</span>
            I Give My Consent
          </div>

          <hr
            style={{
              border: "none",
              borderTop: "1px solid rgba(0,0,0,0.06)",
              margin: "0 12px",
            }}
          />

          <div
            style={{
              width: "100%",
              padding: "10px 8px",
              color: "#dc2626",
              fontSize: 13,
              fontWeight: 600,
              textAlign: "center",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 8,
              borderRadius: 4,
              transition: "background 0.15s",
              cursor: "pointer",
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = "rgba(220,38,38,0.05)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "none"}
          >
            <span style={{ fontSize: 16 }}>❌</span>
            Decline Consent
          </div>
        </div>
      </div>
    );
  }
);

// MAIN MESSAGEITEM COMPONENT
const MessageItem = memo(
  ({
    name,
    phoneNumber,
    msg,
    isAdmin,
    setReplyMessage,
    setReplyId,
    setTimer,
    caseDetails,
    lastTime,
    userId,
    isLastMessage,
    scrollToBottom,
  }) => {
    // State
    const [previewImages, setPreviewImages] = useState([]);
    const [selectedImage, setSelectedImage] = useState(null);
    const [templateData, setTemplateData] = useState(null);
    const [loadingTemplate, setLoadingTemplate] = useState(false);
    const [replyTemplateData, setReplyTemplateData] = useState(null);
    const [loadingReplyTemplate, setLoadingReplyTemplate] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [showListOptions, setShowListOptions] = useState(false);

    const messagesEndRef = useRef(null);
    const hasLoadedRef = useRef(false);

    // ✅ REMOVED: Socket logic should NOT be here
    // Socket logic should be in the parent component only

    // Memoized utility functions
    const getMessageText = useCallback((messageBody, fullMsg = null) => {
      if (!messageBody) return "[Empty]";

      if (fullMsg?.interactiveMsg) {
        const interactive = fullMsg.interactiveMsg;
        if (interactive.type === "flow" && interactive.body?.text) {
          return `[FLOW] ${interactive.body.text}`;
        }
        if (interactive.type === "button" && interactive.body?.text) {
          return `[BUTTON] ${interactive.body.text}`;
        }
        if (interactive.type === "list" && interactive.body?.text) {
          return `[LIST] ${interactive.body.text}`;
        }
      }

      if (Array.isArray(messageBody)) {
        const textParts = messageBody.filter(
          (item) =>
            typeof item === "string" &&
            !item.endsWith(".jpg") &&
            !item.endsWith(".mp4") &&
            !item.endsWith(".pdf") &&
            !item.startsWith("image_"),
        );
        if (textParts.length > 0) return textParts.join(" | ");
        return "[Media Message]";
      }

      if (typeof messageBody === "string") {
        if (messageBody === "**$$Interactive Flow$$**") return "[Flow Message]";
        const buttonMatch = messageBody.match(
          /^\*{0,2}\$+\s*(?:Button|Selected|Flow):\s*(.*?)\$+\*{0,2}$/i,
        );
        if (buttonMatch) return `[Button Reply] ${buttonMatch[1].trim()}`;
        if (messageBody.startsWith("*Interactive"))
          return `[Interactive] ${messageBody.substring(0, 50)}`;
        if (
          messageBody.endsWith(".jpg") ||
          messageBody.endsWith(".mp4") ||
          messageBody.endsWith(".pdf") ||
          messageBody.startsWith("image_")
        ) {
          return `[Media] ${messageBody}`;
        }
        return messageBody;
      }

      return "[Unknown Format]";
    }, []);

    // Memoized calculations
    const lastUserMessage = useMemo(() => {
      return caseDetails
        .slice()
        .reverse()
        .find((m) => m.userType === "User");
    }, [caseDetails]);

    const lastUserTimestamp = useMemo(() => {
      return lastUserMessage?.timestamp || 0;
    }, [lastUserMessage]);

    // Timer effect
    useEffect(() => {
      const elapsed = Date.now() - lastUserTimestamp * 1000;
      const limit = 24 * 60 * 60 * 1000;
      const newTimer =
        elapsed >= limit || !elapsed ? 0 : Math.floor((limit - elapsed) / 1000);
      setTimer(newTimer);
    }, [lastUserTimestamp, setTimer]);

    // Memoized reply data
    const replyReferenceId = useMemo(() => {
      return msg.replyId || msg.interactiveMsg?.id;
    }, [msg.replyId, msg.interactiveMsg?.id]);

    const repliedMessage = useMemo(() => {
      if (msg.interactiveMsg?.id) {
        return caseDetails.find((m) => m.statusId === msg.interactiveMsg.id);
      }
      return replyReferenceId
        ? caseDetails.find((m) => m.id === replyReferenceId)
        : null;
    }, [caseDetails, msg.interactiveMsg?.id, replyReferenceId]);

    const interactiveRepliedMsg = useMemo(() => {
      return msg?.interactiveMsg?.id
        ? caseDetails.find((m) => m.statusId === msg?.interactiveMsg?.id)
        : null;
    }, [caseDetails, msg?.interactiveMsg?.id]);

    // Memoized body and flags
    const body = useMemo(() => msg.body, [msg.body]);

    const isMediaFile = useCallback((key) => {
      return (
        key.endsWith(".jpg") ||
        key.endsWith(".jpeg") ||
        key.endsWith(".png") ||
        key.endsWith(".pdf") ||
        key.endsWith(".mp4") ||
        key.endsWith("_temp") ||
        key.startsWith("image_")
      );
    }, []);

    // Optimized preview image handler
    const handlePreviewImage = useCallback(
      async (imageKey) => {
        if (!isMediaFile(imageKey)) return null;

        if (imageKey.endsWith("_temp")) {
          if (!userId || !isValidObjectId(userId)) {
            console.error("Invalid userId for template fetch");
            return null;
          }

          setLoadingTemplate(true);
          try {
            const res = await axios.get(
              `${import.meta.env.VITE_API_URL}/api/admin/getTemplateData/${userId}/${imageKey}`,
              {
                params: { dbType: getDbType() },
              },
            );
            setTemplateData(res.data.data);
          } catch (e) {
            console.error("Template load error:", e);
          } finally {
            setLoadingTemplate(false);
          }
          return null;
        }

        if (msg?.mediaUrl) {
          const type = imageKey.endsWith(".pdf")
            ? "document"
            : imageKey.endsWith(".mp4") || imageKey.endsWith(".mov")
              ? "video"
              : "image";
          return {
            type,
            url: msg.mediaUrl,
            ...(type === "document" && { filename: imageKey.split("/").pop() }),
          };
        }

        const url = `${BASE_URL}${imageKey}`;
        const type = imageKey.endsWith(".pdf")
          ? "document"
          : imageKey.endsWith(".mp4") || imageKey.endsWith(".mov")
            ? "video"
            : "image";

        return {
          type,
          url,
          ...(type === "document" && { filename: imageKey.split("/").pop() }),
        };
      },
      [userId, msg?.mediaUrl, isMediaFile],
    );

    // Optimized preview loading effect
    useEffect(() => {
      let mounted = true;
      let timeoutId = null;

      const load = async () => {
        try {
          const previews = [];
          if (msg.document?.link) {
            previews.push({
              type: "document",
              url: msg.document.link,
              filename:
                msg.document.filename || msg.document.link.split("/").pop(),
            });
          } else {
            if (Array.isArray(body)) {
              const mediaItems = body.filter(isMediaFile);
              if (mediaItems.length > 0) {
                const results = await Promise.all(
                  mediaItems.map(handlePreviewImage),
                );
                previews.push(...results.filter(Boolean));
              }
            } else if (typeof body === "string" && isMediaFile(body)) {
              const m = await handlePreviewImage(body);
              if (m) previews.push(m);
            }
          }
          if (mounted) {
            setPreviewImages(previews);
          }
        } catch (e) {
          if (mounted) {
            // Silent fail
          }
        }
      };

      if (!hasLoadedRef.current) {
        hasLoadedRef.current = true;
        timeoutId = setTimeout(load, 50);
      }

      return () => {
        mounted = false;
        if (timeoutId) clearTimeout(timeoutId);
      };
    }, [body, msg.document, handlePreviewImage, isMediaFile]);

    // Optimized template fetch
    const fetchReplyTemplate = useCallback(async () => {
      if (!userId || !isValidObjectId(userId)) return;
      if (!repliedMessage?.body || typeof repliedMessage.body !== "string")
        return;

      const templateName = repliedMessage.body;
      if (!templateName) return;

      setLoadingReplyTemplate(true);
      setReplyTemplateData(null);
      try {
        const res = await axios.get(
          `${import.meta.env.VITE_API_URL}/api/admin/getTemplateData/${userId}/${templateName}`,
          { params: { dbType: getDbType() } },
        );
        setReplyTemplateData(res.data.data);
      } catch (e) {
        console.error("Reply template load error:", e);
      } finally {
        setLoadingReplyTemplate(false);
      }
    }, [repliedMessage, userId]);

    useEffect(() => {
      if (
        repliedMessage?.body &&
        typeof repliedMessage.body === "string" &&
        repliedMessage.body.endsWith("_temp")
      ) {
        fetchReplyTemplate();
      }
    }, [repliedMessage, fetchReplyTemplate]);

    // Optimized scroll effect
    useEffect(() => {
      if (isLastMessage && scrollToBottom) {
        const timer = setTimeout(scrollToBottom, templateData ? 500 : 100);
        return () => clearTimeout(timer);
      }
    }, [isLastMessage, templateData, scrollToBottom]);

    // Memoized reply handler
    const handleReplyMessage = useCallback(() => {
      if (userId && !isValidObjectId(userId)) {
        console.error("Invalid userId for reply");
        return;
      }
      setReplyMessage(typeof body === "string" ? body : "Media");
      setReplyId(msg.id);
    }, [body, msg.id, userId, setReplyMessage, setReplyId]);

    // Memoized clean button text
    const cleanButtonText = useMemo(() => {
      if (!body || typeof body !== "string") return null;
      const match = body.match(
        /^\*{0,2}\$+\s*(?:Button|Selected|Flow):\s*(.*?)\$+\*{0,2}$/i,
      );
      return match ? match[1].trim() : null;
    }, [body]);

    // Memoized flags
    const isButtonReplyMessage = useMemo(
      () => cleanButtonText !== null,
      [cleanButtonText],
    );
    const isInteractiveButton = useMemo(
      () => typeof body === "string" && body.startsWith("*Interactive Button*"),
      [body],
    );
    const isInteractiveList = useMemo(
      () => typeof body === "string" && body.startsWith("*Interactive List*"),
      [body],
    );
    const isInteractiveFlow = useMemo(
      () => typeof body === "string" && body.startsWith("*Interactive Flow*"),
      [body],
    );
    const isInteractiveButtonReply = useMemo(
      () =>
        typeof body === "string" &&
        body.startsWith("*Interactive Button Reply*"),
      [body],
    );
    const isInteractiveListReply = useMemo(
      () =>
        typeof body === "string" &&
        body.startsWith("*Interactive List Reply*"),
      [body],
    );
    const isInteractiveFlowReply = useMemo(
      () => /\*+\$*Interactive Flow Reply\$*\*+/i.test(body),
      [body],
    );

    // Helper to check if message is a consent message
    const isConsentMessage = useCallback((msgObj) => {
      if (msgObj.body === "Template: doctor_consent") {
        return true;
      }
      
      if (msgObj.interactiveMsg?.type === "button" && 
          msgObj.interactiveMsg?.buttons?.some(b => 
            b.text?.includes("Consent") || b.text?.includes("consent")
          )) {
        return true;
      }
      
      return false;
    }, []);

    // Memoized render functions
  const renderTemplateMessage = useCallback(() => {
  if (!templateData?.components) return null;

  const comps = {
    header: templateData.components.find((c) => c.type === "HEADER"),
    body: templateData.components.find((c) => c.type === "BODY"),
    footer: templateData.components.find((c) => c.type === "FOOTER"),
    buttons: templateData.components.find((c) => c.type === "BUTTONS"),
  };

  const renderWithVars = (t) =>
    t?.replace(
      /\{\{(\d+)\}\}/g,
      (_, i) =>
        comps.body?.example?.body_text?.[0]?.[parseInt(i) - 1] ||
        `{{${i}}}`,
    );
  const mediaUrl = comps.header?.example?.header_handle?.[0];

  return (
    <div style={{ width: 260 }}>
      {/* Header - Image */}
      {comps.header?.format === "IMAGE" && mediaUrl && (
        <img
          src={mediaUrl}
          alt="header"
          style={{
            width: "100%",
            maxHeight: 180,
            objectFit: "cover",
            display: "block",
            borderRadius: "8px 8px 0 0",
          }}
        />
      )}
      {/* Header - Video */}
      {comps.header?.format === "VIDEO" && mediaUrl && (
        <video
          controls
          src={mediaUrl}
          style={{
            width: "100%",
            maxHeight: 180,
            borderRadius: "8px 8px 0 0",
          }}
        />
      )}
      {/* Header - Document */}
      {comps.header?.format === "DOCUMENT" && mediaUrl && (
        <DocCard
          url={mediaUrl}
          filename="Document"
          timestamp={msg.timestamp}
          isAdmin={isAdmin}
          status={msg.status}
        />
      )}
      {/* Header - Text */}
      {comps.header?.format === "TEXT" && comps.header.text && (
        <div
          style={{
            fontWeight: 600,
            fontSize: 14,
            color: "#1a1a1a",
            marginBottom: 4,
          }}
        >
          {comps.header.text}
        </div>
      )}
      {/* Body */}
      {comps.body?.text && (
        <div
          style={{
            fontSize: 13,
            lineHeight: 1.7,
            color: "#1a1a1a",
            marginBottom: 4,
          }}
        >
          <span className={isExpanded ? "" : "line-clamp-5"}>
            {parseWA(renderWithVars(comps.body.text))}
          </span>
          {comps.body.text.split(/\s+/).length > 30 && (
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              style={{
                color: "#009de2",
                fontSize: 12,
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 0,
                display: "block",
                marginTop: 4,
                fontWeight: 500,
              }}
            >
              {isExpanded ? "Read less" : "Read more"}
            </button>
          )}
        </div>
      )}
      {/* Footer */}
      {comps.footer?.text && (
        <div style={{ fontSize: 11, color: "#8696a0", marginBottom: 4 }}>
          {parseWA(renderWithVars(comps.footer.text))}
        </div>
      )}
      
      {/* ✅ ALWAYS INCLUDE MsgMeta FOR STATUS */}
      <MsgMeta
        timestamp={msg.timestamp}
        isAdmin={isAdmin}
        status={msg.status}
      />
      
      {/* Buttons */}
      {comps.buttons?.buttons?.length > 0 && (
        <TemplateBtns
          buttons={comps.buttons.buttons}
          renderWithVars={renderWithVars}
          userId={userId}
          msgFrom={msg.from || msg.From}
          msgId={msg.id}
        />
      )}
    </div>
  );
}, [
  templateData,
  isExpanded,
  msg.timestamp,
  msg.status,
  isAdmin,
  userId,
  msg.from,
  msg.From,
  msg.id,
]);

  const renderStoredTemplate = useCallback(() => {
  const template = msg.interactiveMsg;

  if (!template) return null;

  return (
    <div style={{ width: 260 }}>
      {template.header?.text && (
        <div
          style={{
            fontWeight: 600,
            fontSize: 14,
            color: "#1a1a1a",
            marginBottom: 4,
          }}
        >
          {template.header.text}
        </div>
      )}

      {template.body?.text && (
        <div
          style={{
            fontSize: 13,
            lineHeight: 1.7,
            color: "#1a1a1a",
            marginBottom: 6,
            whiteSpace: "pre-wrap",
          }}
        >
          {parseWA(template.body.text)}
        </div>
      )}

      {template.footer?.text && (
        <div
          style={{
            fontSize: 11,
            color: "#8696a0",
            marginBottom: 6,
          }}
        >
          {template.footer.text}
        </div>
      )}

      {/* ✅ ALWAYS INCLUDE MsgMeta FOR STATUS */}
      <MsgMeta
        timestamp={msg.timestamp}
        isAdmin={isAdmin}
        status={msg.status}
      />

      {template.buttons?.length > 0 && (
        <div
          style={{
            borderTop: "1px solid rgba(0,0,0,0.06)",
            marginTop: 6,
          }}
        >
          {template.buttons.map((btn, i) => (
            <React.Fragment key={i}>
              <div
                style={{
                  width: "100%",
                  padding: "10px 8px",
                  background: "none",
                  border: "none",
                  color: "#009de2",
                  fontWeight: 500,
                  cursor: "default",
                  textAlign: "center",
                }}
              >
                {btn.text}
              </div>

              {i < template.buttons.length - 1 && (
                <hr
                  style={{
                    border: "none",
                    borderTop: "1px solid rgba(0,0,0,0.06)",
                    margin: "0 12px",
                  }}
                />
              )}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}, [msg, isAdmin]);

    const renderInteractiveMessage = useCallback(() => {
      if (!msg.interactiveMsg) return null;

      const {
        type,
        body: iBody,
        action,
        header,
        footer,
        buttons,
      } = msg.interactiveMsg;

      if (type === "flow") {
        let flowButtons = [];
        if (buttons && buttons.length > 0) flowButtons = buttons;
        else if (action?.buttons && action.buttons.length > 0)
          flowButtons = action.buttons;
        else if (
          msg.interactiveMsg?.buttons &&
          msg.interactiveMsg.buttons.length > 0
        )
          flowButtons = msg.interactiveMsg.buttons;
        else if (
          msg.interactiveMsg?.action?.buttons &&
          msg.interactiveMsg.action.buttons.length > 0
        )
          flowButtons = msg.interactiveMsg.action.buttons;

        const getButtonText = (btn) =>
          btn.text ||
          btn.title ||
          btn.reply?.title ||
          btn.buttonText ||
          "Continue";

        return (
          <div style={{ width: 260 }}>
            {iBody?.text && (
              <div
                style={{
                  fontSize: 13,
                  lineHeight: 1.7,
                  color: "#1a1a1a",
                  marginBottom: 12,
                }}
              >
                {parseWA(iBody.text)}
              </div>
            )}

            {flowButtons.length > 0 && (
              <div
                style={{
                  borderTop: "1px solid rgba(0,0,0,0.06)",
                  marginTop: 8,
                  marginLeft: -8,
                  marginRight: -8,
                }}
              >
                {flowButtons.map((b, i) => {
                  const buttonTitle = getButtonText(b);
                  return (
                    <button
                      key={i}
                      onClick={async () => {
                        if (!userId || !isValidObjectId(userId)) {
                          console.error("Invalid userId");
                          return;
                        }
                        try {
                          await axios.post(
                            `${import.meta.env.VITE_API_URL}/api/admin/replyParticularMessage/${userId}`,
                            {
                              to: msg.from || msg.From,
                              message: buttonTitle,
                              messageId: msg.id,
                            },
                            {
                              params: { dbType: getDbType() },
                            },
                          );
                        } catch (error) {
                          console.error(
                            "Failed to send button response:",
                            error,
                          );
                        }
                      }}
                      style={{
                        width: "100%",
                        padding: "12px 8px",
                        border: "none",
                        borderRadius: "4px",
                        color: "#009de2",
                        fontSize: 14,
                        fontWeight: 500,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        transition: "background 0.15s",
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,157,226,0.05)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = "none"}
                    >
                      <BsPlayCircleFill size={16} />
                      {buttonTitle || "Start Flow"}
                    </button>
                  );
                })}
                <MsgMeta
                  timestamp={msg.timestamp}
                  isAdmin={isAdmin}
                  status={msg.status}
                />
              </div>
            )}
          </div>
        );
      }

      if (type === "button") {
        const buttonList = buttons || action?.buttons || [];

        return (
          <div style={{ width: 260 }}>
            {iBody?.text && (
              <div
                style={{
                  fontSize: 13,
                  lineHeight: 1.7,
                  color: "#1a1a1a",
                  marginBottom: 8,
                  whiteSpace: "pre-wrap",
                }}
              >
                {parseWA(iBody.text)}
              </div>
            )}

            <MsgMeta
              timestamp={msg.timestamp}
              isAdmin={isAdmin}
              status={msg.status}
            />

            {buttonList.length > 0 && (
              <div
                style={{
                  borderTop: "1px solid rgba(0,0,0,0.06)",
                  marginTop: 6,
                }}
              >
                {buttonList.map((btn, i) => {
                  const buttonTitle = btn.title || btn.text || btn.reply?.title;
                  if (!buttonTitle) return null;

                  return (
                    <React.Fragment key={i}>
                      <div
                        style={{
                          width: "100%",
                          padding: "10px 8px",
                          background: "none",
                          border: "none",
                          color: "#009de2",
                          fontSize: 13,
                          fontWeight: 500,
                          textAlign: "center",
                          cursor: "default",
                          opacity: 0.9,
                        }}
                      >
                        <LuReply size={14} style={{ marginRight: 6, verticalAlign: "middle" }} />
                        {buttonTitle}
                      </div>
                      {i < buttonList.length - 1 && (
                        <hr
                          style={{
                            border: "none",
                            borderTop: "1px solid rgba(0,0,0,0.06)",
                            margin: "0 12px",
                          }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      if (type === "list") {
        return (
          <>
            <div style={{ width: 260 }}>
              {header?.text && (
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 13,
                    color: "#1a1a1a",
                    marginBottom: 4,
                  }}
                >
                  {parseWA(header.text)}
                </div>
              )}
              {iBody?.text && (
                <div
                  style={{
                    fontSize: 13,
                    lineHeight: 1.7,
                    color: "#1a1a1a",
                    marginBottom: 4,
                  }}
                >
                  {parseWA(iBody.text)}
                </div>
              )}
              {footer?.text && (
                <div
                  style={{ fontSize: 11, color: "#8696a0", marginBottom: 4 }}
                >
                  {footer.text}
                </div>
              )}
              <MsgMeta
                timestamp={msg.timestamp}
                isAdmin={isAdmin}
                status={msg.status}
              />
              {action?.button && (
                <div
                  style={{
                    borderTop: "1px solid rgba(0,0,0,0.06)",
                    marginTop: 4,
                  }}
                >
                  <button
                    onClick={() => setShowListOptions(true)}
                    style={{
                      width: "100%",
                      padding: "10px 8px",
                      background: "none",
                      border: "none",
                      color: "#009de2",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      transition: "background 0.15s",
                      borderRadius: 4,
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,157,226,0.05)"}
                    onMouseLeave={(e) => e.currentTarget.style.background = "none"}
                  >
                    <svg
                      width="26"
                      height="26"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ flexShrink: 0 }}
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                    {action.button}
                  </button>
                </div>
              )}
            </div>
            {showListOptions && (
              <div
                style={{
                  position: "fixed",
                  inset: 0,
                  background: "#fff",
                  zIndex: 999,
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "16px 20px",
                    background: "#075e54",
                    color: "#fff",
                  }}
                >
                  <button
                    onClick={() => setShowListOptions(false)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#fff",
                      cursor: "pointer",
                      display: "flex",
                    }}
                  >
                    <svg
                      width="24"
                      height="24"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 19l-7-7 7-7"
                      />
                    </svg>
                  </button>
                  <span style={{ fontWeight: 600, fontSize: 16 }}>
                    Select an option
                  </span>
                </div>
                <div
                  style={{
                    flex: 1,
                    overflowY: "auto",
                    background: "#f0f2f5",
                    padding: 12,
                  }}
                >
                  {action?.sections?.map((section, si) => (
                    <div
                      key={si}
                      style={{
                        background: "#fff",
                        borderRadius: 10,
                        marginBottom: 10,
                        overflow: "hidden",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
                      }}
                    >
                      {section.title && (
                        <div
                          style={{
                            padding: "10px 16px",
                            background: "#f0f2f5",
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#6b7280",
                            letterSpacing: 0.5,
                          }}
                        >
                          {section.title}
                        </div>
                      )}
                      {section.rows?.map((row, ri) => (
                        <button
                          key={ri}
                          onClick={() => setShowListOptions(false)}
                          style={{
                            width: "100%",
                            textAlign: "left",
                            padding: "12px 16px",
                            background: "none",
                            border: "none",
                            borderTop: ri > 0 ? "1px solid #f0f2f5" : "none",
                            cursor: "pointer",
                            transition: "background 0.15s",
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = "#f8f9fa"}
                          onMouseLeave={(e) => e.currentTarget.style.background = "none"}
                        >
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 14,
                              color: "#1a1a1a",
                            }}
                          >
                            {row.title}
                          </div>
                          {row.description && (
                            <div
                              style={{
                                fontSize: 12,
                                color: "#6b7280",
                                marginTop: 2,
                              }}
                            >
                              {row.description}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      }
      return null;
    }, [
      msg.interactiveMsg,
      isAdmin,
      userId,
      msg.from,
      msg.From,
      msg.id,
      msg.timestamp,
      msg.status,
    ]);

    const renderInteractiveReply = useCallback(() => {
      if (!msg.interactiveMsg?.reply) return null;

      const reply = msg.interactiveMsg.reply;
      let title = "Response";

      if (reply.button_reply?.title) {
        title = reply.button_reply.title;
      } else if (reply.list_reply?.title) {
        title = reply.list_reply.title;
      } else if (reply.nfm_reply) {
  try {
    const response =
      typeof reply.nfm_reply.response_json === "string"
        ? JSON.parse(reply.nfm_reply.response_json)
        : reply.nfm_reply.response_json;

    title =
      response?.flow_token ||
      originalFlow?.interactiveMsg?.buttons?.[0]?.text ||
      originalFlow?.interactiveMsg?.action?.buttons?.[0]?.reply?.title ||
      originalFlow?.interactiveMsg?.buttons?.[0]?.title ||
      "Flow Response";
  } catch (e) {
    title =
      originalFlow?.interactiveMsg?.buttons?.[0]?.text ||
      originalFlow?.interactiveMsg?.action?.buttons?.[0]?.reply?.title ||
      originalFlow?.interactiveMsg?.buttons?.[0]?.title ||
      "Flow Response";
  }
}

      return (
        <>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 4px",
            }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                background: "#e7f5ec",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#25D366",
                fontWeight: 700,
                fontSize: 16,
              }}
            >
              📄
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: "#1a1a1a" }}>{title}</div>
              <div style={{ fontSize: 12, color: "#8696a0" }}>
                Response sent
              </div>
            </div>
          </div>
          <MsgMeta
            timestamp={msg.timestamp}
            isAdmin={isAdmin}
            status={msg.status}
          />
        </>
      );
    }, [
      msg.interactiveMsg?.reply,
      msg.interactiveMsg,
      caseDetails,
      msg.timestamp,
      isAdmin,
      msg.status,
    ]);

    const renderInteractiveReplyPreview = useCallback(() => {
      if (!repliedMessage) return null;

      const bodyComponent = replyTemplateData?.components?.find(
        (c) => c.type === "BODY",
      );

      const previewText = (bodyComponent?.text || repliedMessage?.body || "")
        .replace(/\*/g, "")
        .replace(/_/g, " ")
        .replace(/\{\{\d+\}\}/g, "")
        .replace(/\s+/g, " ")
        .trim();

      const headerComponent = replyTemplateData?.components?.find(
        (c) => c.type === "HEADER",
      );
      const hasImage = headerComponent?.format === "IMAGE";

      return (
        <div
          onClick={() => {
            const element = document.getElementById(
              `message-${repliedMessage.id}`,
            );
            if (element) {
              element.scrollIntoView({ behavior: "smooth", block: "center" });
              element.classList.add("message-highlight");
              setTimeout(
                () => element.classList.remove("message-highlight"),
                2000,
              );
            }
          }}
          style={{
            background: "rgba(0,0,0,0.04)",
            borderLeft: `4px solid #7c3aed`,
            borderRadius: 6,
            padding: "6px 10px",
            marginBottom: 4,
            maxWidth: 260,
            cursor: "pointer",
            transition: "background 0.15s",
          }}
          onMouseEnter={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.06)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "rgba(0,0,0,0.04)"}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: "#7c3aed",
              marginBottom: 2,
              letterSpacing: 0.3,
            }}
          >
            digiLATERAL
          </div>
          <div
            style={{
              fontSize: 12,
              color: "#4b5563",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {hasImage && "📷 "}
            {previewText || "Template message"}
          </div>
        </div>
      );
    }, [repliedMessage, replyTemplateData]);

    const renderReplyPreview = useCallback(() => {
      if (!msg.replyId || !repliedMessage) return null;
      const accent = isAdmin ? "#009de2" : "#25d366";
      const replyText = Array.isArray(repliedMessage.body)
        ? repliedMessage.body.find((i) => !i.startsWith("image_")) || "Media"
        : !repliedMessage.body?.startsWith("image_")
          ? repliedMessage.body
          : "📷 Photo";

      return (
        <div
          style={{
            background: "rgba(0,0,0,0.03)",
            borderLeft: `4px solid ${accent}`,
            borderRadius: "6px 6px 0 0",
            padding: "6px 10px",
            marginBottom: 4,
            maxWidth: 260,
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: accent,
              marginBottom: 2,
              letterSpacing: 0.3,
            }}
          >
            {repliedMessage.userType === "Admin" ? "You" : name}
          </div>
          <div
            style={{
              fontSize: 12,
              color: "#4b5563",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              maxWidth: 230,
            }}
          >
            {replyText}
          </div>
        </div>
      );
    }, [msg.replyId, repliedMessage, isAdmin, name]);

    // Memoized render content
    const renderContent = useCallback(() => {
      if (loadingTemplate) {
        return (
          <div
            style={{
              width: 240,
              height: 80,
              background: "#f0f2f5",
              borderRadius: 8,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              color: "#8696a0",
            }}
          >
            Loading…
          </div>
        );
      }

      // Check for consent messages
      if (msg.body === "Template: doctor_consent") {
        return (
          <ConsentMessageRenderer 
            phoneNumber={phoneNumber} 
            msg={msg} 
            isAdmin={isAdmin}
            userId={userId}
          />
        );
      }

      if (msg.interactiveMsg?.type === "button" && 
          msg.interactiveMsg?.buttons?.some(b => 
            b.text?.includes("Consent") || b.text?.includes("consent")
          )) {
        return (
          <ConsentMessageRenderer 
            phoneNumber={phoneNumber}
            msg={msg} 
            isAdmin={isAdmin}
            userId={userId}
          />
        );
      }

      if (msg.button?.payload || msg.interactiveMsg?.reply?.button_reply) {
        const buttonReply =
          msg.button?.text || msg.interactiveMsg?.reply?.button_reply?.title;
        return (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.7, color: "#1a1a1a" }}>
              {parseWA(buttonReply || "Button clicked")}
            </div>
            <MsgMeta
              timestamp={msg.timestamp}
              isAdmin={isAdmin}
              status={msg.status}
            />
          </>
        );
      }

      if (
        msg.interactiveMsg?.type === "flow" ||
        msg.interactiveMsg?.type === "button"
      ) {
        return renderInteractiveMessage();
      }

      if (msg.interactiveMsg?.type === "template") {
        return renderStoredTemplate();
      }

      if (templateData) {
        return renderTemplateMessage();
      }

      if (
        (isInteractiveButtonReply ||
          isInteractiveListReply ||
          isInteractiveFlowReply) &&
        !isButtonReplyMessage
      ) {
        return renderInteractiveReply();
      }

      if (
        (isInteractiveButton || isInteractiveList || isInteractiveFlow) &&
        !isButtonReplyMessage
      ) {
        return renderInteractiveMessage();
      }

      if (cleanButtonText) {
        return (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.7, color: "#1a1a1a" }}>
              {parseWA(cleanButtonText)}
            </div>
            <MsgMeta
              timestamp={msg.timestamp}
              isAdmin={isAdmin}
              status={msg.status}
            />
          </>
        );
      }

      if (Array.isArray(body)) {
        const texts = body.filter(
          (i) =>
            !i.endsWith(".jpg") &&
            !i.endsWith(".mp4") &&
            !i.endsWith(".pdf") &&
            !i.startsWith("image_"),
        );
        return (
          <>
            {texts.map((item, i) => (
              <p
                key={i}
                style={{
                  fontSize: 13,
                  lineHeight: 1.7,
                  margin: 0,
                  marginBottom: i < texts.length - 1 ? 4 : 0,
                  color: "#1a1a1a",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {parseWA(item)}
              </p>
            ))}
            {previewImages.length === 0 && (
              <MsgMeta
                timestamp={msg.timestamp}
                isAdmin={isAdmin}
                status={msg.status}
              />
            )}
          </>
        );
      }

      if (
        typeof body === "string" &&
        !body.endsWith(".jpg") &&
        !body.endsWith(".mp4") &&
        !body.endsWith(".pdf") &&
        !body.startsWith("image_")
      ) {
        if (body === "translate11_languages Template") {
          return (
            <>
              <img
                onClick={() => setSelectedImage("Translation")}
                src={TranslationImg}
                style={{
                  width: 220,
                  height: 220,
                  objectFit: "cover",
                  borderRadius: 6,
                  cursor: "pointer",
                  display: "block",
                  marginBottom: 6,
                }}
                alt="Preview"
              />
              <div style={{ fontSize: 13, lineHeight: 1.6, color: "#1a1a1a" }}>
                <em>1 Design, 11 Indian Languages</em>
                <br />
                <strong>Translation Bills?</strong>
                <br />
                <em>On Us</em>
                <br />
                <br />
                <em>Team</em> <strong>digiLATERAL</strong>
                <br />
                <span style={{ fontSize: 12, color: "#6b7280" }}>
                  Think Lateral - Think Digital
                </span>
              </div>
              <MsgMeta
                timestamp={msg.timestamp}
                isAdmin={isAdmin}
                status={msg.status}
              />
            </>
          );
        }
        return (
          <>
            <p
              style={{
                fontSize: 13,
                lineHeight: 1.7,
                margin: 0,
                color: "#1a1a1a",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {parseWA(body)}
            </p>
            <MsgMeta
              timestamp={msg.timestamp}
              isAdmin={isAdmin}
              status={msg.status}
            />
          </>
        );
      }

      return null;
    }, [
      loadingTemplate,
      msg,
      isAdmin,
      templateData,
      isInteractiveButtonReply,
      isInteractiveListReply,
      isInteractiveFlowReply,
      isButtonReplyMessage,
      isInteractiveButton,
      isInteractiveList,
      isInteractiveFlow,
      cleanButtonText,
      body,
      previewImages.length,
      renderInteractiveMessage,
      renderTemplateMessage,
      renderInteractiveReply,
      renderStoredTemplate,
      userId,
      phoneNumber,
    ]);

    // Memoized media previews
    const renderMediaPreviews = useCallback(() => {
      if (templateData) return null;
      return previewImages.map((media, i) => (
        <div key={i} style={{ marginTop: 4 }}>
          {media?.type === "image" ? (
            <div style={{ position: "relative", display: "inline-block" }}>
              <img
                onClick={() => setSelectedImage(media.url)}
                src={media.url}
                style={{
                  width: 240,
                  height: 190,
                  objectFit: "cover",
                  borderRadius: 8,
                  cursor: "pointer",
                  display: "block",
                }}
                alt="Media"
              />
              <div
                style={{
                  position: "absolute",
                  bottom: 8,
                  right: 8,
                  background: "rgba(0,0,0,0.5)",
                  borderRadius: 12,
                  padding: "2px 8px",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 10, color: "#fff" }}>
                  {formatTimestamp(msg.timestamp)}
                </span>
                {isAdmin && <StatusTick status={msg.status} />}
              </div>
            </div>
          ) : media?.type === "video" ? (
            <div style={{ position: "relative", display: "inline-block" }}>
              <video
                controls
                style={{
                  width: 240,
                  height: 180,
                  borderRadius: 8,
                  display: "block",
                  background: "#000",
                }}
              >
                <source src={media.url} type="video/mp4" />
              </video>
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(0,0,0,0.15)",
                  borderRadius: 8,
                  pointerEvents: "none",
                }}
              >
                <BsPlayCircleFill size={48} color="rgba(255,255,255,0.9)" />
              </div>
              <div
                style={{
                  position: "absolute",
                  bottom: 8,
                  right: 8,
                  background: "rgba(0,0,0,0.5)",
                  borderRadius: 12,
                  padding: "2px 8px",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 10, color: "#fff" }}>
                  {formatTimestamp(msg.timestamp)}
                </span>
                {isAdmin && <StatusTick status={msg.status} />}
              </div>
            </div>
          ) : media?.type === "document" ? (
            <DocCard
              url={media.url}
              filename={media.filename}
              timestamp={msg.timestamp}
              isAdmin={isAdmin}
              status={msg.status}
            />
          ) : null}
        </div>
      ));
    }, [previewImages, templateData, msg.timestamp, isAdmin, msg.status]);

    const hasOnlyMedia = useMemo(() => {
      return (
        previewImages.length > 0 &&
        typeof body === "string" &&
        (body.endsWith(".jpg") ||
          body.endsWith(".mp4") ||
          body.endsWith(".pdf") ||
          body.startsWith("image_"))
      );
    }, [previewImages.length, body]);

    return (
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          flexDirection: isAdmin ? "row-reverse" : "row",
          marginBottom: 4,
          padding: "2px 12px",
          gap: 6,
        }}
      >
        <div
          style={{
            maxWidth: "75%",
            display: "flex",
            flexDirection: "column",
            alignItems: isAdmin ? "flex-end" : "flex-start",
          }}
        >
          <div
            id={`message-${msg.id}`}
            style={{
              background: isAdmin ? "#d9fdd3" : "#ffffff",
              borderRadius: isAdmin
                ? msg.replyId || interactiveRepliedMsg
                  ? "12px 2px 12px 12px"
                  : "12px 2px 12px 12px"
                : msg.replyId || interactiveRepliedMsg
                  ? "2px 12px 12px 12px"
                  : "2px 12px 12px 12px",
              padding: hasOnlyMedia ? "4px 4px 0" : "8px 12px",
              boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
              position: "relative",
              minWidth: hasOnlyMedia ? "unset" : 60,
              maxWidth: 300,
            }}
          >
            <Tail isAdmin={isAdmin} color={isAdmin ? "#d9fdd3" : "#ffffff"} />
            {msg.replyId && repliedMessage && renderReplyPreview()}
            {!msg.replyId &&
              msg.interactiveMsg?.id &&
              repliedMessage &&
              renderInteractiveReplyPreview()}
            {renderContent()}
            {renderMediaPreviews()}
          </div>
        </div>
        <div
          onClick={handleReplyMessage}
          style={{
            cursor: "pointer",
            color: "#8696a0",
            alignSelf: "flex-end",
            paddingBottom: 6,
            opacity: 0.5,
            transition: "opacity 0.2s, transform 0.2s",
            padding: "4px",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = 1;
            e.currentTarget.style.background = "rgba(0,0,0,0.05)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = 0.5;
            e.currentTarget.style.background = "none";
          }}
        >
          <LuReply size={16} />
        </div>
        {selectedImage && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0,0,0,0.92)",
              zIndex: 9999,
              display: "flex",
              flexDirection: "column",
            }}
            onClick={() => setSelectedImage(null)}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 16,
                padding: "16px 20px",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <a
                href={
                  selectedImage === "Translation"
                    ? TranslationImg
                    : selectedImage
                }
                download
                style={{ color: "#fff", display: "flex" }}
              >
                <IoMdDownload size={26} />
              </a>
              <RxCross1
                size={24}
                onClick={() => setSelectedImage(null)}
                style={{ color: "#fff", cursor: "pointer" }}
              />
            </div>
            <div
              style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "20px",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={
                  selectedImage === "Translation"
                    ? TranslationImg
                    : selectedImage
                }
                style={{
                  maxWidth: "92vw",
                  maxHeight: "85vh",
                  objectFit: "contain",
                  borderRadius: 4,
                }}
                alt="Full"
              />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>
    );
  },
);

export default MessageItem;

MessageItem.propTypes = {
  name: PropTypes.string,
  msg: PropTypes.object.isRequired,
  isAdmin: PropTypes.bool.isRequired,
  setReplyMessage: PropTypes.func.isRequired,
  setReplyId: PropTypes.func.isRequired,
  setTimer: PropTypes.func.isRequired,
  caseDetails: PropTypes.array.isRequired,
  lastTime: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  userId: PropTypes.string.isRequired,
  isLastMessage: PropTypes.bool,
  scrollToBottom: PropTypes.func,
};