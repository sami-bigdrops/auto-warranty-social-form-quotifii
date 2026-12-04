(function () {
  var META_PIXEL_ID = "2214440342763051";
  var LEGAL_ROUTES = {
    "privacy-policy": true,
    "terms-of-use": true,
    "sms-terms": true,
    "ccpa-opt-out": true,
    "thank-you": true,
    "quote-ready": true,
  };
  var LEAD_HOST_HINTS = [
    "smartfinancial.com",
    "forms.smartfinancial.com",
    "api2.smartfinancial.com",
  ];

  var stepByRoute = Object.create(null);
  var nextStep = 1;
  var leadFired = false;
  var pendingLead = null;
  var lastRoute = "";

  function hasOptOut() {
    if (typeof navigator !== "undefined" && navigator.globalPrivacyControl) {
      return true;
    }
    return document.cookie.split(";").some(function (c) {
      return c.trim() === "qf_optout=1";
    });
  }

  function cookieDomainPart() {
    var host = window.location.hostname;
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".local")
    ) {
      return "";
    }
    if (host === "quotifii.com" || host.endsWith(".quotifii.com")) {
      return ";domain=.quotifii.com";
    }
    return "";
  }

  function setOptOutCookie() {
    var expires = new Date();
    expires.setTime(expires.getTime() + 365 * 2 * 24 * 60 * 60 * 1000);
    var secure = window.location.protocol === "https:" ? ";Secure" : "";
    document.cookie =
      "qf_optout=1;expires=" +
      expires.toUTCString() +
      ";path=/;SameSite=Lax" +
      cookieDomainPart() +
      secure;
  }

  function getCookie(name) {
    var match = document.cookie.match(
      new RegExp("(?:^|; )" + name.replace(/([.$?*|{}()[\]\\/+^])/g, "\\$1") + "=([^;]*)")
    );
    return match ? decodeURIComponent(match[1]) : "";
  }

  function stripPiiFromUrl() {
    try {
      var url = new URL(window.location.href);
      var piiKeys = [
        "zip",
        "zipcode",
        "zip_code",
        "email",
        "phone",
        "first_name",
        "last_name",
        "firstname",
        "lastname",
        "name",
        "fn",
        "ln",
      ];
      var dirty = false;
      piiKeys.forEach(function (key) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          dirty = true;
        }
      });
      Array.from(url.searchParams.keys()).forEach(function (key) {
        if (piiKeys.indexOf(key.toLowerCase()) !== -1) {
          url.searchParams.delete(key);
          dirty = true;
        }
      });
      if (dirty) {
        history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch (e) {}
  }

  function track(event, params, opts) {
    if (typeof window === "undefined" || !window.fbq || hasOptOut()) return;
    window.fbq("track", event, params || {}, opts || {});
  }

  function trackCustom(event, params) {
    if (typeof window === "undefined" || !window.fbq || hasOptOut()) return;
    window.fbq("trackCustom", event, params || {});
  }

  function loadPixel() {
    if (hasOptOut() || window.fbq) return;
    !(function (f, b, e, v, n, t, s) {
      if (f.fbq) return;
      n = f.fbq = function () {
        n.callMethod
          ? n.callMethod.apply(n, arguments)
          : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n;
      n.push = n;
      n.loaded = !0;
      n.version = "2.0";
      n.queue = [];
      t = b.createElement(e);
      t.async = !0;
      t.src = v;
      s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    })(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
    window.fbq("init", META_PIXEL_ID);
    window.fbq("track", "PageView");
  }

  function currentRoute() {
    var hash = (window.location.hash || "").replace(/^#\/?/, "");
    return (hash.split("?")[0] || "").replace(/\/+$/, "");
  }

  function isLeadUrl(url) {
    if (!url || typeof url !== "string") return false;
    var lower = url.toLowerCase();
    return LEAD_HOST_HINTS.some(function (host) {
      return lower.indexOf(host) !== -1;
    });
  }

  function pickString(obj, keys) {
    if (!obj || typeof obj !== "object") return "";
    for (var i = 0; i < keys.length; i++) {
      var value = obj[keys[i]];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number") return String(value);
    }
    return "";
  }

  function captureLeadPayload(raw) {
    var data = raw;
    if (typeof raw === "string") {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        return;
      }
    }
    if (!data || typeof data !== "object") return;

    var lead = data.lead && typeof data.lead === "object" ? data.lead : data;
    var email = pickString(lead, ["email", "Email"]);
    var phone = pickString(lead, ["phone", "Phone", "phone_number"]);
    var firstName = pickString(lead, [
      "first_name",
      "firstName",
      "firstname",
      "fn",
    ]);
    var lastName = pickString(lead, [
      "last_name",
      "lastName",
      "lastname",
      "ln",
    ]);
    var zip = pickString(lead, ["zip", "zipcode", "zip_code", "postal"]);

    if (!zip) {
      zip = (getCookie("zipCode") || "").replace(/\D/g, "").slice(0, 5);
    }

    if (!email && !phone && !firstName && !lastName && !zip) return;

    pendingLead = {
      email: email || undefined,
      phone: phone || undefined,
      firstName: firstName || undefined,
      lastName: lastName || undefined,
      zip: zip || undefined,
      completed: data.completed === 1 || data.completed === "1",
    };
  }

  function newEventId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return (
      "qf_" +
      Date.now().toString(16) +
      "_" +
      Math.random().toString(16).slice(2)
    );
  }

  function fireLead() {
    if (leadFired || hasOptOut()) return;
    leadFired = true;

    var eventId = newEventId();
    track("Lead", { content_name: "auto_quote" }, { eventID: eventId });

    var body = {
      metaEventId: eventId,
      email: pendingLead && pendingLead.email,
      phone: pendingLead && pendingLead.phone,
      firstName: pendingLead && pendingLead.firstName,
      lastName: pendingLead && pendingLead.lastName,
      zip: pendingLead && pendingLead.zip,
      fbp: getCookie("_fbp") || undefined,
      fbc: getCookie("_fbc") || undefined,
    };

    fetch("/api/meta-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      keepalive: true,
    }).catch(function () {});
  }

  function handleRoute(route) {
    if (!route || route === lastRoute) return;
    lastRoute = route;

    if (route === "ccpa-opt-out") {
      setOptOutCookie();
      return;
    }

    if (route === "thank-you" || route === "quote-ready") {
      fireLead();
      return;
    }

    if (LEGAL_ROUTES[route]) return;

    if (!stepByRoute[route]) {
      stepByRoute[route] = nextStep++;
    }
    trackCustom("QuoteStep", { step: stepByRoute[route] });
  }

  function watchRoutes() {
    setInterval(function () {
      handleRoute(currentRoute());
    }, 400);
    window.addEventListener("hashchange", function () {
      handleRoute(currentRoute());
    });
    window.addEventListener("popstate", function () {
      handleRoute(currentRoute());
    });
  }

  function patchNetworkCapture() {
    var open = XMLHttpRequest.prototype.open;
    var send = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__qfUrl = typeof url === "string" ? url : String(url || "");
      return open.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function (body) {
      var xhr = this;
      if (isLeadUrl(xhr.__qfUrl) && body) {
        try {
          captureLeadPayload(body);
        } catch (e) {}
      }
      xhr.addEventListener("load", function () {
        if (!isLeadUrl(xhr.__qfUrl)) return;
        if (xhr.status >= 200 && xhr.status < 300 && body) {
          try {
            captureLeadPayload(body);
          } catch (e) {}
        }
      });
      return send.apply(this, arguments);
    };

    if (typeof window.fetch === "function") {
      var originalFetch = window.fetch;
      window.fetch = function (input, init) {
        var url =
          typeof input === "string"
            ? input
            : input && input.url
              ? input.url
              : "";
        var body = init && init.body;
        if (isLeadUrl(url) && body) {
          try {
            captureLeadPayload(body);
          } catch (e) {}
        }
        return originalFetch.apply(this, arguments).then(function (res) {
          if (isLeadUrl(url) && res.ok && body) {
            try {
              captureLeadPayload(body);
            } catch (e) {}
          }
          return res;
        });
      };
    }
  }

  stripPiiFromUrl();
  loadPixel();
  patchNetworkCapture();
  watchRoutes();

  window.QuotifiiMeta = {
    track: track,
    trackCustom: trackCustom,
    META_PIXEL_ID: META_PIXEL_ID,
  };
})();
