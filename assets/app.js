import { wordmark, mark } from "./brand.js";
import { apiKey, flagKey } from "./config.js";
const base = new URL("../", import.meta.url);
// Replay snapshots must carry the wallet design across history-based route changes.
const walletSheet = document.querySelector('link[rel="stylesheet"]');
const rules = walletSheet.sheet?.cssRules;
if (rules?.length) {
  const style = document.createElement("style");
  style.textContent = Array.from(rules, rule => rule.cssText).join("\n");
  walletSheet.replaceWith(style);
} else {
  walletSheet.href = new URL("assets/wallet.css", base).href;
}
document.querySelector('link[rel="icon"]').href = new URL("assets/mark.png", base).href;

const getRoute = () =>
  location.pathname
    .slice(base.pathname.length)
    .replace(/(?:^|\/)index\.html$/, "").replace(/^\/+|\/+$/g, "");
const preview = getRoute() === "treatment";
// The Visual Editor opens its supported editor URL. Ordinary preview visits stay isolated.
if (
  preview &&
  (new URLSearchParams(location.search).get("VISUAL_EDITOR") === "true" ||
    sessionStorage.getItem("visual-editor-state") !== null)
) {
  const tag = document.createElement("script");
  tag.src = "https://cdn.amplitude.com/script/" + apiKey + ".experiment.js";
  document.head.append(tag);
}
const sdk = preview ? null : await import("./telemetry.js");
const read = (k, fallback) =>
  JSON.parse(localStorage.getItem("fin." + k) || JSON.stringify(fallback));
const write = (k, v) => localStorage.setItem("fin." + k, JSON.stringify(v));
let user = preview ? null : sessionStorage.finUser,
  profile = user ? read(user, {}) : {},
  app = preview ? { stage: "address", attempt: 0 } : profile.application;
let route = "",
  timer,
  detail = "",
  guidePicker = false;
const query = new URLSearchParams(location.search);
const touch = preview
  ? {}
  : Object.fromEntries(
      ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]
        .filter((k) => query.get(k))
        .map((k) => [k, query.get(k)]),
    );
function trafficSource(touch) {
  const medium = (touch.utm_medium || "").toLowerCase();
  const source = (
    touch.utm_source ||
    touch.referring_domain ||
    ""
  ).toLowerCase();
  if (["cpc", "ppc", "paid_search"].includes(medium)) return "search";
  if (
    medium.includes("social") ||
    /(instagram|facebook|linkedin|tiktok)/.test(source)
  )
    return "social";
  if (/(chatgpt|perplexity|claude)/.test(source)) return "llm";
  if (
    medium === "organic" ||
    (!medium && /(google|bing|duckduckgo)/.test(source))
  )
    return "organic search";
  if (medium === "affiliate") return "affiliate";
  return medium || (source ? "referral" : "direct");
}
if (!preview) {
  if (
    document.referrer &&
    new URL(document.referrer).origin !== location.origin
  ) {
    touch.referrer = document.referrer;
    touch.referring_domain = new URL(document.referrer).hostname;
  }
  if (Object.keys(touch).length || !sessionStorage.finTouch) {
    touch.traffic_source = trafficSource(touch);
    sessionStorage.finTouch = JSON.stringify(touch);
  }
  void sdk.startTelemetry(
    user,
    !!app?.stopped || Boolean(app?.deadline && Date.now() >= app.deadline),
  );
}
const main = document.getElementById("main"),
  nav = document.getElementById("nav"),
  topBar = document.getElementById("top");
const docs = {
  mobile_phone_bill: ["Mobile phone bill", "Monthly mobile service", "M"],
  household_electricity_bill: [
    "Household electricity bill",
    "Residential electricity service",
    "E",
  ],
  bank_statement: ["Bank statement", "Current account statement", "B"],
};
const titles = {
  login: "Sign in",
  home: "Home",
  activity: "Activity",
  account: "Account",
  transfer: "Send money",
  "kyc/details": "Verification",
  "kyc/address": "Proof of address",
  "transfer/review": "Review transfer",
  "transfer/receipt": "Transfer receipt",
  treatment: "Proof of address",
  debug: "Connection details",
};
const stageRoutes = {
  details: "kyc/details",
  address: "kyc/address",
  review: "transfer/review",
  receipt: "transfer/receipt",
};
const cash = (n) =>
  Number(n).toLocaleString("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const balance = () =>
  12480 - (profile.history || []).reduce((v, x) => v + x.amount, 0);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function save() {
  if (!preview && user) {
    profile.application = app;
    write(user, profile);
  }
}
function emit(name, properties = {}, options = {}) {
  if (!sdk) return;
  const acquisition = profile.touch || JSON.parse(sessionStorage.finTouch);
  sdk.event(
    name,
    {
      data_origin: "browser_demo",
      ...acquisition,
      ...(app ? { application_id: app.id } : {}),
      ...(app?.first
        ? {
            first_document_type: app.first,
            current_document_type: app.current || app.first,
          }
        : {}),
      ...properties,
    },
    user,
    !profile.history?.length,
    options,
  );
}
const btn = (label, action, kind = "primary") =>
  '<button type="button" class="' +
  kind +
  '" data-act="' +
  action +
  '">' +
  label +
  "</button>";
const lines = (rows) =>
  '<div class="lines">' +
  rows
    .map(
      ([a, b]) =>
        '<div><span class="label">' +
        a +
        "</span><strong>" +
        b +
        "</strong></div>",
    )
    .join("") +
  "</div>";
function heading(h, p = "") {
  return "<h1>" + h + "</h1>" + (p ? '<p class="lead">' + p + "</p>" : "");
}
function page(path, replace = false) {
  let next = titles[path] ? path : user ? "home" : "login";
  if (preview) next = "treatment";
  else if (next !== "debug") {
    if (!user) next = "login";
    else if (next === "login") next = "home";
    else if (next === "transfer" && app && app.stage !== "receipt")
      next = stageRoutes[app.stage];
    else if (
      Object.values(stageRoutes).includes(next) &&
      stageRoutes[app?.stage] !== next
    )
      next = stageRoutes[app?.stage] || "transfer";
  }
  if (next === route && next === getRoute() && detail === "" && !replace)
    return;
  if (!preview && app && ["details", "address"].includes(app.stage)) {
    if (
      ["kyc/address", "kyc/details"].includes(route) &&
      ["home", "account", "activity"].includes(next) &&
      !app.deadline &&
      !app.stopped
    )
      app.deadline = Date.now() + 600000;
    if (next.startsWith("kyc/") && app.deadline) {
      if (Date.now() >= app.deadline) expire();
      if (app.stopped) {
        delete app.stopped;
        void sdk.resumeReplay();
      }
      delete app.deadline;
    }
    save();
    schedule();
  }
  if (next !== getRoute() || !location.pathname.endsWith("/"))
    history[replace ? "replaceState" : "pushState"](
      {},
      "",
      new URL(next + "/", base).pathname + location.search,
    );
  route = next;
  detail = "";
  guidePicker = false;
  draw();
  document.getElementById("main").scrollTop = 0;
  window.scrollTo(0, 0);
  if (next === "debug" || preview) return;
  emit("[Amplitude] Page Viewed", {
    "[Amplitude] Page Path": "/" + next + "/",
    "[Amplitude] Page Title": titles[next],
  });
  if (next === "kyc/details") emit("KYC Form Viewed");
  if (next === "kyc/address") emit("Address Upload Viewed");
  if (next === "transfer/review") emit("Transfer Review Viewed");
}
function expire() {
  if (!app || app.stopped) return;
  app.stopped = true;
  save();
  void sdk.stopReplay();
}
function schedule() {
  clearTimeout(timer);
  if (app?.deadline && !app.stopped) {
    const ms = app.deadline - Date.now();
    if (ms <= 0) expire();
    else timer = setTimeout(expire, ms);
  }
}
function resumeApplication() {
  if (app?.stopped) {
    delete app.stopped;
    delete app.deadline;
    save();
    void sdk.resumeReplay();
  }
  page(app && app.stage !== "receipt" ? stageRoutes[app.stage] : "transfer");
}
const idFor = (n, num) =>
  (n
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "") || "user") +
  "_" +
  num +
  "_" +
  new Date().toISOString().slice(0, 10).replaceAll("-", "");
function login() {
  return (
    '<div class="hero login-art"><div class="wallet-chip"></div><strong>Amplitude Pay</strong></div>' +
    heading("Sign in to your wallet") +
    '<form id="login-form"><label for="name">Name</label><input id="name" class="amp-mask" required maxlength="45" autocomplete="off"><label for="number">Profile number</label><input id="number" class="amp-mask" required type="number" min="1" max="99999" step="1" value="1"><p class="hint amp-mask" id="id-preview"></p><button class="primary">Sign in</button></form>' +
    '<details class="login-options"><summary>Session options</summary><label><input type="checkbox" id="review-upload" role="switch"> Review mobile bill after upload</label></details>' 
  );
}
const historyRows = () => [
  ...(profile.history || [])
    .slice()
    .reverse()
    .map((h) => ({
      title: "Maya",
      amount: "− AED " + cash(h.amount),
      sub: "Transfer sent",
      icon: "M",
    })),
  {
    title: "Salary deposit",
    amount: "+ AED 8,500.00",
    sub: "Monthly salary",
    icon: "S",
  },
  {
    title: "Corner Café",
    amount: "− AED 24.00",
    sub: "Card payment",
    icon: "C",
  },
];
function activities() {
  return historyRows()
    .map(
      (h, i) =>
        '<button class="item" data-row="' +
        i +
        '"><span class="avatar">' +
        h.icon +
        "</span><span><strong>" +
        h.title +
        "</strong><small>" +
        h.sub +
        '</small></span><strong class="end">' +
        h.amount +
        "</strong></button>",
    )
    .join("");
}
function address() {
  if (app.rejected)
    return (
      heading(
        "Document not accepted",
        "This document doesn’t meet the proof-of-address requirements.",
      ) +
      '<div class="notice error"><strong>Mobile phone bill</strong><p>Upload a different document to continue verification.</p></div>' +
      btn("Upload another document", "retry") +
      (app.arm !== "treatment"
        ? '<button type="button" id="accepted-help" class="link">See accepted documents</button>'
        : "")
    );
  const guide =
    app.guidance && !guidePicker && app.current === "mobile_phone_bill";
  return (
    heading("Proof of address", "Upload a recent bill or bank statement.") +
    (guide
      ? '<div class="notice" role="status"><strong>Choose a different document</strong><p>Mobile phone bills aren’t accepted. Choose a household utility bill or bank statement.</p>' +
        btn("Choose another document", "switch", "link") +
        "</div>"
      : "") +
    '<label for="document-type">Document type</label><select id="document-type"><option value="" disabled' +
    (!app.current ? " selected" : "") + '>Select a document type</option>' +
    Object.entries(docs).map(([key, [label]]) =>
      '<option value="' + key + '"' + (app.current === key ? " selected" : "") + '>' + label + '</option>'
    ).join("") + '</select>' +
    '<label for="address-file">Proof of address</label><div class="amp-block"><input id="address-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"' +
    (!app.current ? " disabled" : "") + '></div><p class="hint">PDF, JPG or PNG</p>' +
    '<button type="button" class="primary" data-act="upload" disabled>Upload document</button>' 
  );
}
function draw() {
  document.title = titles[route] + " · Amplitude Pay";
  topBar.innerHTML =
    (route === "login"
      ? '<img class="wordmark" alt="Amplitude" src="' + wordmark + '">'
      : '<span class="brand"><img alt="" src="' +
        mark +
        '">Amplitude Pay</span>') +
    (user &&
    ["kyc/details", "kyc/address", "transfer/review", "transfer"].includes(
      route,
    )
      ? btn("Exit to wallet", "home", "link")
      : '<span class="currency">AED</span>');
  nav.innerHTML =
    user && ["home", "activity", "account"].includes(route)
      ? ["home", "activity", "account"]
          .map(
            (r, i) =>
              '<button data-act="' +
              r +
              '" aria-current="' +
              (r === route ? "page" : "false") +
              '"><b aria-hidden="true">' +
              ["⌂", "↔", "◎"][i] +
              "</b>" +
              titles[r] +
              "</button>",
          )
          .join("")
      : "";
  switch (route) {
    case "login":
      main.innerHTML = login();
      break;
    case "home":
      main.innerHTML =
        heading("Your wallet") +
        '<div class="hero"><p>Available balance</p><div class="money"><small>AED</small> ' +
        cash(balance()) +
        "</div><small>Personal account</small></div>" +
        btn(
          app && app.stage !== "receipt" ? "Resume transfer" : "Send money",
          "send",
        ) +
        "<h2>Recent activity</h2>" +
        activities();
      break;
    case "activity": {
      const item = detail !== "" && historyRows()[Number(detail)];
      main.innerHTML = item
        ? btn("Back to activity", "activity", "link") +
          heading(item.title) +
          lines([
            ["Type", item.sub],
            ["Amount", item.amount],
            ["Status", "Completed"],
          ])
        : heading("Activity") + activities();
      break;
    }
    case "account":
      main.innerHTML =
        heading("Account") +
        '<div class="panel"><p>Wallet profile</p><h2 class="amp-mask">' +
        esc(profile.name) +
        "</h2>" +
        lines([
          [
            "Verification",
            profile.verified ? "Verified" : "Verification required",
          ],
          ["Currency", "AED"],
        ]) +
        "</div>" +
        btn("Sign out", "logout", "secondary");
      break;
    case "transfer":
      main.innerHTML =
        heading("Send money") +
        '<div class="panel payee"><span class="avatar">M</span><div><p>Recipient</p><strong>Maya</strong></div></div><form id="send-form"><label for="amount">Amount (AED)</label><input id="amount" type="number" step="0.01" required min="0.01" max="' +
        balance() +
        '" value="500">' +
        lines([["Transfer fee", "AED 0.00"]]) +
        '<button class="primary">Continue</button></form>';
      break;
    case "kyc/details":
      main.innerHTML =
        heading(
          "Verify your details",
          "Confirm your details to continue your transfer.",
        ) +
        '<form id="details-form"><label for="legal">Full name</label><input id="legal" class="amp-mask" required value="Alex Morgan" maxlength="80"><label for="city">City of residence</label><input id="city" class="amp-mask" required value="Dubai" maxlength="80"><button class="primary">Submit details</button></form>';
      break;
    case "treatment":
    case "kyc/address":
      main.innerHTML =
        app.stage === "receipt"
          ? heading("Document accepted") +
            btn("Try another document", "preview-reset")
          : address();
      break;
    case "transfer/review":
      main.innerHTML =
        heading("Review transfer", "Check the details before sending.") +
        lines([
          ["Recipient", "Maya"],
          ["Transfer amount", "AED " + cash(app.amount)],
          ["Transfer fee", "AED 0.00"],
          ["Total", "AED " + cash(app.amount)],
        ]) +
        btn("Confirm and send", "confirm");
      break;
    case "transfer/receipt":
      main.innerHTML =
        '<div class="success">✓</div>' +
        heading("Transfer sent", "Your transfer to Maya is complete.") +
        lines([
          ["Amount", "AED " + cash(app.amount)],
          ["Transfer fee", "AED 0.00"],
          ["Reference", esc(app.id.slice(0, 8).toUpperCase())],
        ]) +
        btn("Back to wallet", "home");
      break;
    case "debug":
      main.innerHTML =
        heading("Connection details") +
        lines([
          ["Project", "Ampli_Fin · 919013"],
          ["Region", "US"],
          ["Replay masking", "Medium requested"],
          [
            "Consent setting",
            window.amplitude?.getOptOut?.() === true ? "Opted out" : "Default",
          ],
        ]) +
        "<pre>" +
        esc(
          JSON.stringify(
            {
              ...sdk.diagnostics(),
              applicationAssignment:
                app?.arm ||
                (app?.first === "mobile_phone_bill"
                  ? "No published assignment"
                  : "Outside experiment"),
            },
            null,
            2,
          ),
        ) +
        "</pre>" +
        btn("Refresh status", "debug-refresh", "secondary") +
        btn("Record local event names", "debug-log", "link");
      break;
  }
}
function choose(k) {
  if (app.rejected || app.current === k) return;
  const first = !app.first;
  app.first ||= k;
  app.current = k;
  guidePicker = false;
  emit("Address Document Selected");
  if (first && k === "mobile_phone_bill") {
    app.arm = preview ? "treatment" : app.reviewUpload ? null : sdk.assignment();
    if (app.arm) emit("$exposure", { flag_key: flagKey, variant: app.arm });
  }
  app.guidance = app.arm === "treatment" && k === "mobile_phone_bill";
  save();
  draw();
  if (app.guidance) emit("Document Guidance Viewed");
}
function upload() {
  if (!app.current || app.rejected || app.stage !== "address" || !document.getElementById("address-file")?.files.length) return;
  const props = { attempt_number: ++app.attempt };
  emit("Address Document Submitted", props);
  if (app.current === "mobile_phone_bill") {
    app.rejected = true;
    emit("Address Document Rejected", {
      ...props,
      rejection_reason: "unsupported_document_type",
    });
    save();
    draw();
    return;
  }
  emit("Address Document Accepted", props);
  app.stage = preview ? "receipt" : "review";
  profile.verified = true;
  emit("KYC Approved");
  save();
  if (preview) draw();
  else page("transfer/review");
}
document.addEventListener("change", (e) => {
  if (e.target.id === "document-type" && Object.hasOwn(docs, e.target.value)) choose(e.target.value);
  if (e.target.id === "address-file") {
    main.querySelector('[data-act="upload"]').disabled = !e.target.files.length;
  }
});
document.addEventListener("input", () => {
  if (route === "login") {
    const f = document.querySelector("#name");
    document.querySelector("#id-preview").textContent = f.value
      ? "Profile ID · " +
        idFor(f.value, document.querySelector("#number").value)
      : "";
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.id === "login-form") {
    const name = form.querySelector("#name").value.trim();
    if (!name || form.dataset.submitting) return;
    form.dataset.submitting = "true";
    form.querySelector("button").textContent = "Opening wallet…";
    await sdk.loginCaptureReady();
    if (!form.isConnected) return;
    user = idFor(name, form.querySelector("#number").value);
    sessionStorage.finUser = user;
    sessionStorage.finReviewUpload = String(document.getElementById("review-upload").checked);
    profile = read(user, {
      history: [],
      name,
      touch: JSON.parse(sessionStorage.finTouch),
    });
    app = profile.application;
    sdk.identity(user, !profile.history.length, profile.touch);
    save();
    emit("Signed In");
    page("home");
  } else if (form.id === "send-form") {
    if (app && app.stage !== "receipt") {
      page(stageRoutes[app.stage]);
      return;
    }
    const amount = Number(form.querySelector("#amount").value);
    if (!(amount > 0 && amount <= balance())) return;
    app = {
      id: crypto.randomUUID(),
      amount,
      stage: profile.verified ? "review" : "details",
      reviewUpload: sessionStorage.finReviewUpload === "true",
      attempt: 0,
    };
    save();
    emit("Transfer Started", { transfer_amount: amount, currency: "AED" });
    page(stageRoutes[app.stage]);
  } else if (form.id === "details-form" && app.stage === "details") {
    if (![...form.querySelectorAll("input")].every((i) => i.value.trim()))
      return;
    emit("KYC Form Submitted");
    app.stage = "address";
    save();
    page("kyc/address");
  }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.row !== undefined) {
    if (route !== "activity") page("activity");
    detail = b.dataset.row;
    draw();
    return;
  }
  switch (b.dataset.act) {
    case "home":
    case "activity":
    case "account":
      page(b.dataset.act);
      break;
    case "send":
      resumeApplication();
      break;
    case "retry":
      app.rejected = false;
      app.current = null;
      save();
      draw();
      break;
    case "switch":
      guidePicker = true;
      draw();
      main.querySelector("#document-type").focus();
      break;
    case "upload":
      upload();
      break;
    case "confirm":
      if (app.stage !== "review") break;
      emit(
        "Transfer Completed",
        { transfer_amount: app.amount, currency: "AED" },
        { revenue: 0, price: 0, quantity: 1, revenueType: "transfer_fee" },
      );
      profile.history.push({ id: app.id, amount: app.amount });
      app.stage = "receipt";
      save();
      sdk.identity(user, false, profile.touch);
      page("transfer/receipt");
      break;
    case "logout":
      clearTimeout(timer);
      sessionStorage.removeItem("finUser");
      sessionStorage.removeItem("finReviewUpload");
      sdk.resetIdentity();
      user = null;
      profile = {};
      app = null;
      page("login");
      break;
    case "preview-reset":
      app = { stage: "address", attempt: 0 };
      draw();
      break;
    case "debug-refresh":
      draw();
      break;
    case "debug-log":
      sessionStorage.finLog = "on";
      draw();
      break;
  }
});
window.addEventListener("popstate", () => page(getRoute(), true));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) schedule();
});
page(getRoute(), true);
schedule();
