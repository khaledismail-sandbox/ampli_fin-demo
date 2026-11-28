import { apiKey, flagKey } from "./config.js";

const key = "fin.telemetry",
  scriptBase = "https://cdn.amplitude.com/script/" + apiKey;
const queue = JSON.parse(sessionStorage.getItem(key) || "[]");
const diag = {
  initialized: false,
  replay: false,
  engagement: false,
  assignment: "No eligible selection",
};
let busy = false,
  ready = false,
  replayPlugin,
  rotateAtStart = false,
  stopRequested = false;
let signalCapture, signalReset;
let resetComplete = Promise.resolve();
const captureStarted = new Promise((resolve) => {
  signalCapture = resolve;
});
export function loginCaptureReady() {
  // Keep the anonymous login visible for the first snapshot on a cold connection.
  // A blocked SDK must not prevent the customer from opening the wallet.
  return Promise.race([
    Promise.all([captureStarted, resetComplete]),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
}
const persist = () => sessionStorage.setItem(key, JSON.stringify(queue));
const script = (src) =>
  new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = no;
    document.head.append(s);
  });
export const diagnostics = () => ({
  ...diag,
  queued: queue.length,
  session: window.amplitude?.getSessionId?.(),
  experiment: Boolean(
    window.webExperiment?.isRunning && !window.webExperiment?.isStub,
  ),
  clients: Object.fromEntries(
    ["Experiment", "webExperiment", "WebExperiment"].map((name) => [
      name,
      typeof window[name],
    ]),
  ),
  engagementIdentityMatches:
    !!window.engagement?._?.user &&
    window.engagement._.user.user_id === window.amplitude?.getUserId?.(),
  recent:
    sessionStorage.finLog === "on"
      ? JSON.parse(sessionStorage.finNames || "[]")
      : undefined,
});
export function assignment() {
  const sdk = window.webExperiment;
  const v = sdk?.getVariants?.()?.[flagKey];
  const arm = v?.key || v?.value || v;
  diag.assignment = ["control", "treatment"].includes(arm)
    ? arm
    : "No published assignment";
  return ["control", "treatment"].includes(arm) ? arm : null;
}
function enqueue(row) {
  queue.push(row);
  persist();
  if (row.name && sessionStorage.finLog === "on")
    sessionStorage.finNames = JSON.stringify(
      [...JSON.parse(sessionStorage.finNames || "[]"), row.name].slice(-40),
    );
  void drain();
}
export function identity(user, first, touch) {
  enqueue({ kind: "identity", user, first, touch });
}
export function resetIdentity() {
  resetComplete = new Promise((resolve) => {
    signalReset = resolve;
  });
  enqueue({ kind: "reset" });
}
export function event(name, props, user, first, top = {}) {
  enqueue({
    kind: "event",
    name,
    user,
    props,
    first,
    opts: { insert_id: crypto.randomUUID(), time: Date.now(), ...top },
  });
}
async function drain() {
  if (!ready || busy) return;
  busy = true;
  try {
    while (queue.length) {
      const row = queue[0],
        a = window.amplitude;
      if (row.kind === "reset") {
        await stopReplay();
        a.reset();
        a.setSessionId(Date.now());
        await resumeReplay(false);
        signalReset?.();
      } else if (row.kind === "identity") {
        a.setUserId(row.user);
        const id = new a.Identify().set("first_time_user", row.first);
        for (const [k, v] of Object.entries(row.touch || {})) {
          id.set(k, v);
          id.setOnce("initial_" + k, v);
        }
        a.identify(id);
      } else {
        a.setUserId(row.user || undefined);
        const req = a.track(row.name, row.props, {
          ...row.opts,
          country: "United Arab Emirates",
          user_properties: row.user
            ? { $set: { first_time_user: row.first } }
            : undefined,
        });
        a.flush();
        const result = await req.promise;
        if (result.code !== 200)
          throw Error("Analytics delivery " + result.code);
      }
      queue.shift();
      persist();
    }
  } catch (e) {
    diag.delivery = String(e);
    setTimeout(drain, 5000);
  } finally {
    busy = false;
  }
}
export async function stopReplay() {
  stopRequested = true;
  if (replayPlugin && ready && diag.replay) {
    await window.amplitude.remove(
      replayPlugin.name || "@amplitude/plugin-session-replay-browser",
    ).promise;
    diag.replay = false;
  }
}
export async function resumeReplay(rotate = true) {
  if (!stopRequested) return;
  stopRequested = false;
  if (!ready) {
    rotateAtStart = rotate;
    return;
  }
  if (rotate) window.amplitude.setSessionId(Date.now());
  if (!window.sessionReplay)
    await script(
      "https://cdn.amplitude.com/libs/plugin-session-replay-browser-1.32.1-min.js.gz",
    );
  replayPlugin = window.sessionReplay.plugin({
    sampleRate: 1,
    privacyConfig: { defaultMaskLevel: "medium" },
  });
  await window.amplitude.add(replayPlugin).promise;
  diag.replay = true;
}
export async function startTelemetry(user, stopped) {
  stopRequested = stopped;
  try {
    // After a completed capture window, reload Analytics without a default Replay plugin.
    if (stopped) {
      await script(
        "https://cdn.amplitude.com/libs/analytics-browser-2.42.4-min.js.gz",
      );
      await script(scriptBase + ".experiment.js");
    } else await script(scriptBase + ".js");
    const a = window.amplitude;
    const capture = {
      attribution: false,
      pageViews: false,
      sessions: false,
      formInteractions: false,
      fileDownloads: false,
      pageUrlEnrichment: false,
      elementInteractions: false,
      networkTracking: false,
      webVitals: false,
      performanceTracking: false,
      frustrationInteractions: {
        deadClicks: true,
        rageClicks: true,
        errorClicks: false,
        thrashedCursor: false,
      },
    };
    // The loader substitutes the real plugin for its stub before init.
    let registered;
    if (!stopRequested) {
      if (!window.sessionReplay)
        await script(
          "https://cdn.amplitude.com/libs/plugin-session-replay-browser-1.32.1-min.js.gz",
        );
      replayPlugin = window.sessionReplay.plugin({
        sampleRate: 1,
        privacyConfig: { defaultMaskLevel: "medium" },
      });
      registered = a.add(replayPlugin).promise;
    }
    a.add({
      name: "fin-frustration-scope",
      type: "enrichment",
      setup: async () => {},
      execute: async (e) => {
        if (/\[Amplitude\] (Dead Click|Rage Click)/i.test(e.event_type)) {
          const props = e.event_properties || {};
          if (
            !JSON.stringify(props).includes("See accepted documents") &&
            !JSON.stringify(props).includes("accepted-help")
          )
            return null;
        }
        return e;
      },
    });
    await a.init(apiKey, user || undefined, {
      ...(rotateAtStart ? { sessionId: Date.now() } : {}),
      serverZone: "US",
      fetchRemoteConfig: true,
      autocapture: capture,
      defaultTracking: false,
      flushIntervalMillis: 300,
      sessionTimeout: 1800000,
    }).promise;
    await registered;
    ready = true;
    diag.initialized = true;
    diag.replay = !!replayPlugin;
    signalCapture();
    if (stopRequested) await stopReplay();
    void drain();
    await script(scriptBase + ".engagement.js");
    await a.add(window.engagement.plugin({ serverZone: "US" })).promise;
    diag.engagement = !!window.engagement?._configuration?._installedViaPlugin;
  } catch (e) {
    diag.error = String(e);
    signalCapture();
  }
}
