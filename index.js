/**
 * ═══════════════════════════════════════════════════════════════════
 *  EMPYREAN HUMANITARIAN FOUNDATION — Membership Email Backend
 *  File   : index.js
 *  Stack  : Express · @sendgrid/mail · qrcode
 *  Host   : Render  (https://membership-i0bt.onrender.com)
 *
 *  Upgraded:
 *    ✅ QR code generated server-side via `qrcode` npm package
 *    ✅ Member photo + QR embedded as inline CID attachments
 *       (works across Gmail, Outlook, Yahoo, Apple Mail)
 *    ✅ Premium dark-theme HTML email template
 *    ✅ Executive Position badge support
 *    ✅ Full bio-data block, membership rules, welcome message
 * ═══════════════════════════════════════════════════════════════════
 */

"use strict";

const express = require("express");
const cors    = require("cors");
const sgMail  = require("@sendgrid/mail");
const QRCode  = require("qrcode");

// ── SendGrid API key (set as Render environment variable) ──────────
sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const app = express();

// ── CORS ───────────────────────────────────────────────────────────
app.use(cors({
    origin: [
        "https://empyreanhumanitarianfoundation.com",
        "https://empyrean-foundation.web.app",
        "http://localhost:3000",
        "http://127.0.0.1:5500"
    ],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
}));

// ── Body parser — large limit to handle base64 member photo ───────
app.use(express.json({ limit: "12mb" }));
app.use(express.urlencoded({ extended: true, limit: "12mb" }));

// ── Constants ──────────────────────────────────────────────────────
const FROM_EMAIL = "infotech@empyreanhumanitarianfoundation.com";
const FROM_NAME  = "Empyrean Humanitarian Foundation";
const ORG_NAME   = "EMPYREAN HUMANITARIAN FOUNDATION";
const ORG_ADDR   = "19th Isolo Way, Off Int'l Airport Road, Ajao Estate, Lagos";
const CAC_REG    = "CAC/IT/7666250";

// ── UTILITY ────────────────────────────────────────────────────────
/**
 * Strip the `data:<mime>;base64,` prefix from a data URL.
 * Returns { mimeType, data } or null if input is not a data URL.
 */
function parseDataUrl(dataUrl) {
    if (!dataUrl || typeof dataUrl !== "string") return null;
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    return m ? { mimeType: m[1], data: m[2] } : null;
}

/**
 * Build a two-column <tr> for the bio-data table.
 */
function bioRow(label, value) {
    if (!value) return "";
    return `
    <tr>
      <td style="padding:7px 0;vertical-align:top;width:42%;">
        <span style="color:rgba(255,215,0,0.65);font-size:10px;font-weight:700;
                     letter-spacing:1.5px;text-transform:uppercase;">${label}</span>
      </td>
      <td style="padding:7px 0;vertical-align:top;">
        <span style="color:#e2e8f0;font-size:13px;">${value}</span>
      </td>
    </tr>`;
}

// ── HEALTH CHECK ───────────────────────────────────────────────────
app.get("/",      (_req, res) => res.send("EHF Membership Service — Online ✅"));
app.get("/status",(_req, res) => res.send("Service is running fine ✅"));

// ── PRIMARY ROUTE: /send-email ─────────────────────────────────────
app.post("/send-email", async (req, res) => {
    try {
        /* ── Destructure payload from frontend ── */
        const {
            fullName         = "",
            dob              = "",
            gender           = "",
            occupation       = "",
            maritalStatus    = "",
            phone            = "",
            email            = "",
            address          = "",
            country          = "",
            stateResidence   = "",
            lgaResidence     = "",
            stateOrigin      = "",
            lgaOrigin        = "",
            diasporaRegion   = "",
            region           = "",      // legacy alias for diasporaRegion
            memberId         = "",
            executivePosition = "",
            photoDataUrl     = "",
            // welcome message & rules can come from frontend or fall back to defaults below
            welcomeMessage   = "",
            membershipRules  = "",
            subject          = `Welcome to Empyrean Humanitarian Foundation — Membership Confirmation`,
        } = req.body;

        if (!email) {
            return res.status(400).json({ error: "Member email address is required." });
        }

        const memberLocation = country === "Nigeria"
            ? [stateResidence, lgaResidence, address].filter(Boolean).join(", ")
            : [diasporaRegion || region, country, address].filter(Boolean).join(", ");

        /* ──────────────────────────────────────────────────────────
           1.  GENERATE QR CODE  server-side via `qrcode` package
               Encodes:  VERIFIED_EHF_<memberId>
               Output:   base64 PNG data URL
        ─────────────────────────────────────────────────────────── */
        const qrDataUrl = await QRCode.toDataURL(
            `VERIFIED_EHF_${memberId || email}`,
            {
                errorCorrectionLevel: "H",
                type: "image/png",
                width: 220,
                margin: 2,
                color: { dark: "#000000", light: "#FFFFFF" }
            }
        );

        /* ──────────────────────────────────────────────────────────
           2.  BUILD SENDGRID INLINE ATTACHMENTS
               Using Content-ID (CID) so images appear embedded in
               all major email clients (Gmail, Outlook, Apple Mail)
               instead of being stripped like raw base64 src= values.
        ─────────────────────────────────────────────────────────── */
        const attachments = [];

        // QR code (always present — generated above)
        const qrParsed = parseDataUrl(qrDataUrl);
        if (qrParsed) {
            attachments.push({
                content:     qrParsed.data,
                filename:    "membership-qr.png",
                type:        "image/png",
                disposition: "inline",
                content_id:  "memberQrCode",
            });
        }

        // Member photo (only if the frontend sent a valid base64 data URL)
        const photoParsed = parseDataUrl(photoDataUrl);
        const hasPhoto    = !!photoParsed;
        if (hasPhoto) {
            attachments.push({
                content:     photoParsed.data,
                filename:    "member-photo.jpg",
                type:        photoParsed.mimeType || "image/jpeg",
                disposition: "inline",
                content_id:  "memberPhoto",
            });
        }

        /* ──────────────────────────────────────────────────────────
           3.  BUILD HTML BLOCKS
        ─────────────────────────────────────────────────────────── */

        // Member photo block — CID ref or placeholder icon
        const photoBlock = hasPhoto
            ? `<img src="cid:memberPhoto" alt="Member Photo"
                    style="width:120px;height:120px;object-fit:cover;border-radius:50%;
                           border:3px solid #FFD700;display:block;margin:0 auto 8px;">`
            : `<div style="width:120px;height:120px;border-radius:50%;background:#0f172a;
                           border:3px solid #FFD700;line-height:120px;text-align:center;
                           font-size:48px;margin:0 auto 8px;">👤</div>`;

        // QR block — always inline CID
        const qrBlock = `<img src="cid:memberQrCode" alt="Membership QR Code"
                              style="width:160px;height:160px;object-fit:contain;
                                     display:block;margin:0 auto;">`;

        // Executive position badge (purple crown)
        const execBadge = executivePosition
            ? `<div style="display:inline-block;background:#4a0080;border:1px solid #a855f7;
                           color:#e9d5ff;font-size:11px;font-weight:700;letter-spacing:1.5px;
                           text-transform:uppercase;padding:5px 16px;border-radius:20px;
                           margin-bottom:14px;">
                 👑 ${executivePosition}
               </div><br>`
            : "";

        // ── Welcome message ──
        const welcome = welcomeMessage ||
`Dear ${fullName},

We are delighted to welcome you to the Empyrean Humanitarian Foundation (EHF). Your registration has been successfully completed, and you are now formally recognised as a valued member of our growing community — united by purpose, compassion, and a shared commitment to transforming lives.

As a registered member you will enjoy access to exclusive programmes, empowerment resources, skill acquisition opportunities, healthcare initiatives, and a network of changemakers dedicated to advancing human dignity across Nigeria and the global diaspora.

Your Membership ID is: ${memberId}

Please keep this ID and the attached QR code safe. They serve as your official credentials and authenticate your membership status at all EHF events, programmes, and engagements.

We look forward to your active participation and meaningful contributions.

Warm regards,
The Empyrean Humanitarian Foundation Membership Team
${CAC_REG} | ${ORG_ADDR}`;

        // ── Membership rules ──
        const rules = membershipRules ||
`MEMBERSHIP CONDUCT & COMPLIANCE CHARTER

1. UPHOLD INTEGRITY
   Conduct all activities with honesty, transparency, and accountability at all times.

2. RESPECT OTHERS
   Treat fellow members and the communities we serve with dignity and compassion.

3. ACTIVELY CONTRIBUTE
   Participate in humanitarian initiatives, skills acquisition, and vocational training programmes.

4. PROMOTE UNITY
   Foster collaboration, inclusiveness, and teamwork in all engagements.

5. FOLLOW GUIDELINES
   Adhere to the foundation's rules, policies, and ethical standards without exception.

6. CHAMPION EMPOWERMENT
   Support efforts to unlock the hidden potential of the less privileged and advance their opportunities.

DISCLAIMER: Membership in EHF is a privilege and carries responsibilities. Violation of any of the above rules will attract appropriate disciplinary action, which may include suspension, revocation of membership, or formal excommunication.`;

        // Convert rules plain text → HTML paragraphs
        const rulesHtml = rules.split("\n").map(line => {
            const t = line.trim();
            if (!t) return "";
            if (/^MEMBERSHIP CONDUCT/i.test(t))
                return `<div style="color:#FFD700;font-size:13px;font-weight:700;
                                    letter-spacing:1px;margin:20px 0 10px;">${t}</div>`;
            if (/^\d+\./.test(t))
                return `<div style="color:#e2e8f0;font-size:13px;font-weight:700;
                                    margin:12px 0 4px;">${t}</div>`;
            if (/^DISCLAIMER/i.test(t))
                return `<div style="color:#fbbf24;font-size:11.5px;font-style:italic;
                                    margin-top:16px;line-height:1.7;">${t}</div>`;
            return `<div style="color:#94a3b8;font-size:12.5px;line-height:1.75;
                                margin:2px 0 2px 14px;">${t}</div>`;
        }).join("");

        // Nigeria vs Diaspora location rows
        const locationRows = country === "Nigeria"
            ? bioRow("📍 State of Residence", stateResidence) +
              bioRow("🏘️ LGA of Residence",   lgaResidence)   +
              bioRow("🌳 State of Origin",    stateOrigin)    +
              bioRow("🏡 LGA of Origin",      lgaOrigin)
            : bioRow("🌐 Region / Province",  diasporaRegion || region);

        /* ──────────────────────────────────────────────────────────
           4.  PREMIUM HTML EMAIL
        ─────────────────────────────────────────────────────────── */
        const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>EHF Membership Confirmation</title>
</head>
<body style="margin:0;padding:0;background:#020617;font-family:'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#020617;">
<tr><td align="center" style="padding:36px 12px;">
<table width="600" cellpadding="0" cellspacing="0"
       style="max-width:600px;width:100%;border-radius:20px;overflow:hidden;
              border:2px solid #FFD700;box-shadow:0 30px 80px rgba(0,0,0,0.8);">

  <!-- ══ HEADER ══ -->
  <tr><td style="background:linear-gradient(135deg,#020617 0%,#0f172a 50%,#1a0533 100%);
                  padding:36px 40px;text-align:center;border-bottom:2px solid #FFD700;">
    <div style="font-size:10px;font-weight:700;letter-spacing:4px;text-transform:uppercase;
                color:rgba(255,215,0,0.55);margin-bottom:10px;">${CAC_REG}</div>
    <div style="color:#FFD700;font-size:21px;font-weight:900;letter-spacing:2px;
                text-transform:uppercase;line-height:1.35;">${ORG_NAME}</div>
    <div style="width:60px;height:2px;
                background:linear-gradient(90deg,transparent,#FFD700,transparent);
                margin:14px auto;"></div>
    <div style="color:rgba(255,255,255,0.5);font-size:11px;letter-spacing:3px;
                text-transform:uppercase;">Official Membership Confirmation</div>
  </td></tr>

  <!-- ══ WELCOME STRIP ══ -->
  <tr><td style="background:linear-gradient(135deg,#800080,#4a0060);
                  padding:18px 40px;text-align:center;">
    <div style="color:#fff;font-size:15px;font-weight:700;letter-spacing:0.5px;">
      🎉 &nbsp;Welcome to the EHF Family!
    </div>
  </td></tr>

  <!-- ══ PROFILE CARD ══ -->
  <tr><td style="background:#0a1224;padding:36px 40px;">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <!-- Photo + QR column -->
        <td width="170" valign="top" style="padding-right:28px;text-align:center;">
          <div style="background:rgba(255,215,0,0.06);border:1px solid rgba(255,215,0,0.2);
                      border-radius:16px;padding:18px 12px;">
            ${photoBlock}
            <div style="color:rgba(255,255,255,0.3);font-size:9px;letter-spacing:1.5px;
                        text-transform:uppercase;margin-bottom:14px;">Member Photo</div>
            <div style="height:1px;background:rgba(255,215,0,0.15);margin-bottom:14px;"></div>
            ${qrBlock}
            <div style="color:rgba(255,255,255,0.3);font-size:9px;letter-spacing:1.5px;
                        text-transform:uppercase;margin-top:6px;">Scan to Verify</div>
          </div>
        </td>

        <!-- Bio details column -->
        <td valign="top">
          <div style="font-size:9px;font-weight:700;letter-spacing:3px;text-transform:uppercase;
                      color:rgba(255,215,0,0.5);margin-bottom:5px;">Member Name</div>
          <div style="color:#fff;font-size:19px;font-weight:900;text-transform:uppercase;
                      margin-bottom:4px;">${fullName}</div>
          ${execBadge}
          <div style="width:40px;height:2px;
                      background:linear-gradient(90deg,#FFD700,transparent);
                      margin:10px 0 16px;"></div>

          <!-- Membership ID box -->
          <div style="background:rgba(255,215,0,0.09);border:1px solid rgba(255,215,0,0.35);
                      border-radius:10px;padding:12px 16px;margin-bottom:14px;">
            <div style="color:rgba(255,215,0,0.6);font-size:9px;letter-spacing:2px;
                        text-transform:uppercase;margin-bottom:4px;">Membership ID</div>
            <div style="color:#FFD700;font-size:16px;font-weight:900;letter-spacing:2px;
                        font-family:'Courier New',monospace;">${memberId}</div>
          </div>

          <!-- Bio table -->
          <table width="100%" cellpadding="0" cellspacing="0">
            ${bioRow("🌍 Country",        country)}
            ${bioRow("📱 Phone",          phone)}
            ${bioRow("⚧ Gender",          gender)}
            ${bioRow("🎂 Date of Birth",  dob)}
            ${bioRow("💼 Occupation",     occupation)}
            ${bioRow("💍 Marital Status", maritalStatus)}
            ${bioRow("🏠 Address",        address)}
            ${locationRows}
          </table>
        </td>
      </tr>
    </table>
  </td></tr>

  <!-- ══ WELCOME MESSAGE ══ -->
  <tr><td style="background:#060d1a;padding:32px 40px;
                  border-top:1px solid rgba(255,215,0,0.12);">
    <div style="font-size:9px;font-weight:700;letter-spacing:3px;text-transform:uppercase;
                color:rgba(255,215,0,0.6);margin-bottom:14px;">Welcome Message</div>
    <div style="color:#e2e8f0;font-size:13.5px;line-height:1.85;white-space:pre-line;">${welcome}</div>
  </td></tr>

  <!-- ══ MEMBERSHIP RULES ══ -->
  <tr><td style="background:#0a1224;padding:32px 40px;
                  border-top:1px solid rgba(255,215,0,0.12);">
    <div style="font-size:9px;font-weight:700;letter-spacing:3px;text-transform:uppercase;
                color:rgba(255,215,0,0.6);margin-bottom:14px;">📋 Membership Rules & Conduct</div>
    ${rulesHtml}
  </td></tr>

  <!-- ══ QR STANDALONE PANEL ══ -->
  <tr><td style="background:linear-gradient(135deg,rgba(128,0,128,0.28),rgba(2,6,23,0.95));
                  border-top:1px solid rgba(128,0,128,0.4);padding:28px 40px;text-align:center;">
    <div style="color:#c87eff;font-size:9px;font-weight:700;letter-spacing:3px;
                text-transform:uppercase;margin-bottom:16px;">🔐 Your Verification QR Code</div>
    <div style="background:#fff;display:inline-block;border-radius:14px;padding:14px;">
      <img src="cid:memberQrCode" alt="QR Code" style="width:180px;height:180px;display:block;">
    </div>
    <div style="color:rgba(255,255,255,0.45);font-size:11px;margin-top:12px;line-height:1.7;">
      Present this QR code at all EHF events and programmes to verify your membership.<br>
      <strong style="color:#c87eff;">ID: ${memberId}</strong>
    </div>
  </td></tr>

  <!-- ══ FOOTER ══ -->
  <tr><td style="background:linear-gradient(135deg,#020617,#0a0f1e);padding:28px 40px;
                  text-align:center;border-top:1px solid rgba(255,215,0,0.2);">
    <div style="color:#FFD700;font-size:12px;font-weight:700;
                letter-spacing:1px;margin-bottom:5px;">${ORG_NAME}</div>
    <div style="color:rgba(255,255,255,0.4);font-size:11px;margin-bottom:5px;">${ORG_ADDR}</div>
    <div style="color:rgba(255,255,255,0.3);font-size:10px;margin-bottom:14px;">${CAC_REG}</div>
    <div style="width:60px;height:1px;background:rgba(255,215,0,0.2);
                margin:0 auto 14px;"></div>
    <div style="color:rgba(255,255,255,0.2);font-size:10px;line-height:1.7;">
      This is an automated confirmation. Please do not reply directly to this message.<br>
      Enquiries: <span style="color:rgba(255,215,0,0.5);">${FROM_EMAIL}</span>
    </div>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;

        /* ──────────────────────────────────────────────────────────
           5.  PLAIN-TEXT FALLBACK
        ─────────────────────────────────────────────────────────── */
        const textContent = [
            ORG_NAME,
            "Official Membership Confirmation",
            "",
            `Dear ${fullName},`,
            "",
            welcome,
            "",
            "────────────────────────────────────",
            "MEMBERSHIP DETAILS",
            "────────────────────────────────────",
            `Membership ID        : ${memberId}`,
            executivePosition ? `Executive Position   : ${executivePosition}` : null,
            country           ? `Country              : ${country}`           : null,
            phone             ? `Phone                : ${phone}`             : null,
            gender            ? `Gender               : ${gender}`            : null,
            dob               ? `Date of Birth        : ${dob}`               : null,
            occupation        ? `Occupation           : ${occupation}`        : null,
            maritalStatus     ? `Marital Status       : ${maritalStatus}`     : null,
            memberLocation    ? `Location             : ${memberLocation}`    : null,
            "",
            "────────────────────────────────────",
            rules,
            "────────────────────────────────────",
            "",
            ORG_NAME,
            ORG_ADDR,
            CAC_REG,
        ].filter(l => l !== null).join("\n");

        /* ──────────────────────────────────────────────────────────
           6.  SEND VIA SENDGRID
        ─────────────────────────────────────────────────────────── */
        const msg = {
            to:          email,
            from:        { email: FROM_EMAIL, name: FROM_NAME },
            subject,
            text:        textContent,
            html:        htmlContent,
            attachments: attachments.length ? attachments : undefined,
        };

        await sgMail.send(msg);

        console.log(`[${new Date().toISOString()}] ✅ Email sent → ${email} | ID: ${memberId}`);
        return res.status(200).json({
            success: true,
            message: "Email sent successfully with photo, QR code, bio data, welcome message, and rules."
        });

    } catch (error) {
        const detail = error.response ? JSON.stringify(error.response.body) : error.message;
        console.error(`[${new Date().toISOString()}] ❌ Send failed:`, detail);
        return res.status(500).json({ error: "Failed to send email.", detail });
    }
});

/* ── START ─────────────────────────────────────────────────────── */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`EHF Membership Service running on port ${PORT}`));