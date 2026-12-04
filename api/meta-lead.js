const crypto = require("crypto");

const PIXEL_ID = "2214440342763051";
const API_VERSION = process.env.META_API_VERSION || "v25.0";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function norm(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  String(header)
    .split(";")
    .forEach((part) => {
      const idx = part.indexOf("=");
      if (idx === -1) return;
      const key = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      out[key] = decodeURIComponent(value || "");
    });
  return out;
}

function readBody(req) {
  if (req.body && typeof req.body === "object") {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error("body_too_large"));
      }
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

async function sendLeadToMeta(input) {
  const token = process.env.META_CAPI_TOKEN;
  if (!token) {
    console.error("Meta CAPI skipped: META_CAPI_TOKEN is not set");
    return;
  }

  const phoneDigits = String(input.phone || "").replace(/\D/g, "");
  const phoneE164 =
    phoneDigits.length === 10 ? "1" + phoneDigits : phoneDigits;

  const user_data = {
    client_ip_address: input.ip,
    client_user_agent: input.userAgent,
    fbp: input.fbp,
    fbc: input.fbc,
  };

  if (input.email) user_data.em = [sha256(norm(input.email))];
  if (phoneE164) user_data.ph = [sha256(phoneE164)];
  if (input.firstName) user_data.fn = [sha256(norm(input.firstName))];
  if (input.lastName) user_data.ln = [sha256(norm(input.lastName))];
  if (input.zip) user_data.zp = [sha256(norm(input.zip).slice(0, 5))];

  const payload = {
    access_token: token,
    data: [
      {
        event_name: "Lead",
        event_time: Math.floor(Date.now() / 1000),
        event_id: input.eventId,
        action_source: "website",
        event_source_url: "https://form.quotifii.com/",
        user_data,
        custom_data: { content_name: "auto_quote" },
      },
    ],
  };

  if (process.env.META_TEST_EVENT_CODE) {
    payload.test_event_code = process.env.META_TEST_EVENT_CODE;
  }

  const res = await fetch(
    `https://graph.facebook.com/${API_VERSION}/${PIXEL_ID}/events`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    console.error("Meta CAPI error", res.status, await res.text());
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  try {
    const cookies = parseCookies(req.headers.cookie);
    const optedOut =
      req.headers["sec-gpc"] === "1" || cookies.qf_optout === "1";

    if (optedOut) {
      res.statusCode = 204;
      res.end();
      return;
    }

    const body = await readBody(req);
    const eventId = body.metaEventId || body.eventId;
    if (!eventId) {
      res.statusCode = 400;
      res.end("missing event id");
      return;
    }

    const forwarded = req.headers["x-forwarded-for"];
    const ip =
      typeof forwarded === "string"
        ? forwarded.split(",")[0].trim()
        : req.headers["x-real-ip"];

    sendLeadToMeta({
      eventId: String(eventId),
      email: body.email,
      phone: body.phone,
      firstName: body.firstName,
      lastName: body.lastName,
      zip: body.zip,
      ip: ip || undefined,
      userAgent: req.headers["user-agent"] || undefined,
      fbp: body.fbp || cookies._fbp,
      fbc: body.fbc || cookies._fbc,
    }).catch((err) => {
      console.error("Meta CAPI send failed", err);
    });

    res.statusCode = 204;
    res.end();
  } catch (err) {
    console.error("meta-lead handler error", err);
    res.statusCode = 204;
    res.end();
  }
};
