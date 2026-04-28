/* ============================================================
   Refill Agent Dashboard — JS port of the Python modules.
   Pure browser JS, no build step. The logic mirrors:
     - refill_agent/salesforce_client.py
     - refill_agent/dob_verify.py
     - refill_agent/retry.py
     - refill_agent/refill_orchestrator.py
   ============================================================ */

// ============================================================
// PHONE NORMALIZATION  (port of normalize_phone)
// ============================================================

function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  let d = digits;
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  return "+1" + d;
}

// ============================================================
// DOB NORMALIZATION  (port of normalize_dob)
// ============================================================

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3,
  april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10,
  oct: 10, november: 11, nov: 11, december: 12, dec: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11,
  diciembre: 12,
};

const NUMBER_WORDS = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3,
  four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6,
  seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9,
  ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12,
  twelfth: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16,
  seventeenth: 17, eighteenth: 18, nineteenth: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, twentieth: 20, thirtieth: 30,
  hundred: 100, thousand: 1000,
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function yearNow() {
  return new Date().getFullYear();
}

function expandTwoDigitYear(yy) {
  const cy = yearNow();
  const century = cy - (cy % 100);
  const candidate = century + yy;
  return candidate <= cy + 5 ? candidate : candidate - 100;
}

function validateDob(d) {
  if (!d) return null;
  const today = new Date();
  if (d > today) return null;
  let age = today.getFullYear() - d.getFullYear();
  const mDiff = today.getMonth() - d.getMonth();
  if (mDiff < 0 || (mDiff === 0 && today.getDate() < d.getDate())) age -= 1;
  if (age < 0 || age > 120) return null;
  return d;
}

function makeDate(y, m, dd) {
  // Build a date and verify the components weren't auto-corrected
  const d = new Date(y, m - 1, dd);
  if (
    d.getFullYear() !== y ||
    d.getMonth() !== m - 1 ||
    d.getDate() !== dd
  ) return null;
  return d;
}

function tryNumericFormats(text, locale) {
  // Returns [year, month, day] or null
  const numericPatterns = [
    // ISO
    { re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, parse: m => [+m[1], +m[2], +m[3]] },
    { re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, parse: m => [+m[1], +m[2], +m[3]] },
  ];

  // Locale-dependent formats: en → MM/DD/YYYY first; es → DD/MM/YYYY first.
  const enFirst = [
    { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, parse: m => [+m[3], +m[1], +m[2]] },
    { re: /^(\d{1,2})-(\d{1,2})-(\d{4})$/,   parse: m => [+m[3], +m[1], +m[2]] },
    { re: /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, parse: m => [expandTwoDigitYear(+m[3]), +m[1], +m[2]] },
    { re: /^(\d{1,2})-(\d{1,2})-(\d{2})$/,   parse: m => [expandTwoDigitYear(+m[3]), +m[1], +m[2]] },
  ];
  const esFirst = [
    { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, parse: m => [+m[3], +m[2], +m[1]] },
    { re: /^(\d{1,2})-(\d{1,2})-(\d{4})$/,   parse: m => [+m[3], +m[2], +m[1]] },
  ];

  const ordered = locale && locale.startsWith("es")
    ? [...esFirst, ...numericPatterns, ...enFirst]
    : [...numericPatterns, ...enFirst];

  for (const { re, parse } of ordered) {
    const m = re.exec(text);
    if (m) {
      const [y, mo, d] = parse(m);
      const built = makeDate(y, mo, d);
      if (built) return validateDob(built);
    }
  }
  return null;
}

function parseSpelledYear(text) {
  // "nineteen eighty five" → 1985, "two thousand four" → 2004
  const m1 = /\b(nineteen|twenty)\s+(\w+)(?:\s+(\w+))?/.exec(text);
  if (!m1) return null;
  const century = m1[1] === "nineteen" ? 1900 : 2000;
  const tensWord = m1[2];
  const onesWord = m1[3];
  if (tensWord === "hundred") return century;
  if (tensWord === "thousand") {
    // "twenty thousand" doesn't apply to DOBs; bail
    return null;
  }
  const tens = NUMBER_WORDS[tensWord];
  if (tens == null) return null;
  const ones = onesWord ? (NUMBER_WORDS[onesWord] || 0) : 0;
  if (tens >= 20 && ones < 10) return century + tens + ones;
  if (tens < 20) return century + tens;
  return null;
}

function normalizeDob(raw, locale = "en") {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim().toLowerCase();

  // Try numeric formats first
  const numericMatch = tryNumericFormats(text, locale);
  if (numericMatch) return numericMatch;

  // Word-based parsing — extract year first so its tokens can't be misread as a day
  let year = parseSpelledYear(text);
  let workText = text;
  if (year != null) {
    workText = text.replace(/\b(nineteen|twenty)\s+\w+(?:\s+\w+)?/, " ");
  }

  const tokenRe = /[a-záéíóúñ]+|\d+/g;
  const tokens = workText.match(tokenRe) || [];

  let month = null, day = null;
  for (const tok of tokens) {
    if (MONTHS[tok] != null && month == null) {
      month = MONTHS[tok];
    } else if (NUMBER_WORDS[tok] != null && day == null && NUMBER_WORDS[tok] >= 1 && NUMBER_WORDS[tok] <= 31) {
      day = NUMBER_WORDS[tok];
    } else if (/^\d+$/.test(tok)) {
      const n = parseInt(tok, 10);
      if (n >= 1900 && n <= 2100 && year == null) year = n;
      else if (n > 31 && n <= 99 && year == null) year = expandTwoDigitYear(n);
      else if (n >= 1 && n <= 31 && day == null) day = n;
      else if (n >= 1 && n <= 12 && month == null) month = n;
    }
  }

  if (month && day && year) {
    const built = makeDate(year, month, day);
    return built ? validateDob(built) : null;
  }
  return null;
}

function fmtDate(d) {
  if (!d) return null;
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dd}`;
}

// ============================================================
// DOB VERIFICATION + LOCKOUT  (port of verify_dob)
// ============================================================

const MAX_ATTEMPTS = 2;
const LOCKOUT_MINUTES = 30;

function newVerifyState() {
  return { failed_attempts: 0, locked_until: null, history: [] };
}

function verifyDob(state, rawInput, recordDob, locale = "en") {
  const now = new Date();
  if (state.locked_until && now < state.locked_until) {
    throw new DOBLockedError("Session is currently locked.");
  }
  const parsed = normalizeDob(rawInput, locale);
  if (parsed && fmtDate(parsed) === fmtDate(recordDob)) {
    state.failed_attempts = 0;
    state.history.push("ok");
    return true;
  }
  state.failed_attempts += 1;
  state.history.push("fail");
  if (state.failed_attempts >= MAX_ATTEMPTS) {
    state.locked_until = new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000);
    throw new DOBLockedError("Too many verification attempts.");
  }
  return false;
}

class DOBLockedError extends Error {
  constructor(msg) { super(msg); this.name = "DOBLockedError"; }
}

// ============================================================
// FUZZY MED MATCH  (port of fuzzy_med_match)
// ============================================================

function levenshtein(a, b) {
  if (a.length < b.length) return levenshtein(b, a);
  if (!b) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i, ...new Array(b.length).fill(0)];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = curr;
  }
  return prev[b.length];
}

function fuzzyMedMatch(spokenName, candidates, maxDistance = 2) {
  const spokenTrim = (spokenName || "").trim().toLowerCase();
  if (!spokenTrim) return [];
  const spoken = spokenTrim.split(/\s+/)[0];
  return candidates.filter(med => {
    const leading = (med.name || "").split(/\s+/)[0].toLowerCase();
    return leading && levenshtein(spoken, leading) <= maxDistance;
  });
}

// ============================================================
// RETRY WITH BACKOFF + JITTER  (port of with_retry)
// ============================================================

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function runWithRetry(fn, opts = {}, log = () => {}) {
  const policy = {
    maxAttempts: 3,
    baseWaitMs: 1000,
    maxWaitMs: 4000,
    jitterMs: 500,
    ...opts,
  };
  const idempotencyKey = "ik-" + Math.random().toString(36).slice(2, 10);
  let cumulative = 0;
  let lastErr = null;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    log({ kind: "attempt", attempt, idempotencyKey });
    try {
      return await fn({ idempotencyKey, attempt });
    } catch (err) {
      lastErr = err;
      if (err && err.nonRetryable) {
        log({ kind: "non_retryable", reason: err.message });
        throw err;
      }
      if (attempt === policy.maxAttempts) {
        log({ kind: "exhausted", attempts: attempt });
        break;
      }
      let wait = policy.baseWaitMs * Math.pow(2, attempt - 1);
      const jitter = Math.random() * policy.jitterMs;
      wait += jitter;
      if (cumulative + wait > policy.maxWaitMs) {
        log({ kind: "ceiling_hit", cumulativeMs: cumulative, wouldWaitMs: Math.round(wait) });
        break;
      }
      log({ kind: "backoff", waitMs: Math.round(wait), reason: err.message });
      await sleep(wait);
      cumulative += wait;
    }
  }
  throw lastErr || new Error("retry exhausted");
}

// ============================================================
// MOCK SALESFORCE DATA
// ============================================================

const MOCK_DATA = {
  jane: {
    phone: "(555) 123-4567",
    patient: {
      id: "p_jane", name: "Jane Doe", mrn: "MRN-1001",
      dob: new Date(1985, 5, 15),
      preferred_language: "English",
      medications: [
        { id: "m1", name: "Metformin 500mg", directions: "1 tab twice daily",
          last_filled_on: "2026-01-15", pharmacy: "CVS" },
        { id: "m2", name: "Metformin 1000mg", directions: "1 tab nightly",
          last_filled_on: "2026-02-20", pharmacy: "CVS" },
      ],
      controlled_only: false,
    },
    description: "Standard happy path. Two Metformin strengths → disambiguation demo.",
  },
  carlos: {
    phone: "(555) 234-5678",
    patient: {
      id: "p_carlos", name: "Carlos Ramírez", mrn: "MRN-1002",
      dob: new Date(1972, 8, 3),
      preferred_language: "Spanish",
      medications: [
        { id: "m3", name: "Lisinopril 10mg", directions: "1 tableta diaria",
          last_filled_on: "2026-03-01", pharmacy: "Walgreens" },
      ],
      controlled_only: false,
    },
    description: "Spanish-speaking patient. Try DOB as '03 de septiembre de 1972' or '03/09/1972' (DD/MM).",
  },
  sam: {
    phone: "(555) 345-6789",
    patient: {
      id: "p_sam", name: "Sam Kim", mrn: "MRN-1003",
      dob: new Date(1990, 0, 1),
      preferred_language: "English",
      medications: [],            // controlled meds are filtered out, so this is empty
      controlled_only: true,      // SF query without filter would return rows
    },
    description: "Silent failure case. Active meds exist but are all controlled — filter hides them. Agent must NOT say 'no meds'.",
  },
  ada: {
    phone: "(555) 456-7890",
    patient: {
      id: "p_ada", name: "Ada Brown", mrn: "MRN-1004",
      dob: new Date(1955, 10, 22),
      preferred_language: "English",
      medications: [],
      controlled_only: false,
    },
    description: "Patient exists but has no active meds at all. Different message than the controlled-only case.",
  },
  household: {
    phone: "(555) 555-0102",
    patients: [
      { id: "p_h1", name: "Maria Patel", mrn: "MRN-2001",
        dob: new Date(1965, 4, 10), preferred_language: "English",
        medications: [], controlled_only: false },
      { id: "p_h2", name: "Raj Patel", mrn: "MRN-2002",
        dob: new Date(1968, 2, 22), preferred_language: "English",
        medications: [
          { id: "m4", name: "Atorvastatin 20mg", directions: "1 tab nightly",
            last_filled_on: "2026-02-05", pharmacy: "CVS" },
        ],
        controlled_only: false },
    ],
    description: "Household sharing a phone. Agent must disambiguate by name + DOB before reading PHI.",
  },
};

// ============================================================
// AGENT STRINGS — centralized for compliance / translation
// ============================================================

const STRINGS = {
  human_handoff: "Let me transfer you to a team member who can help.",
  cant_verify: "I'm not able to verify your information right now. Let me transfer you to a team member who can help.",
  system_slow: "Our system is slow right now — I'll have a team member call you back within the hour.",
  no_meds_on_file: "I don't see any prescriptions on file for you. Has your provider sent them over yet?",
  all_controlled: "The medications I see are controlled substances, which need a different process. Let me transfer you.",
  no_active_meds: "Your prescriptions aren't active — you'll need to contact your provider for a renewal.",
};

// ============================================================
// DOM HELPERS
// ============================================================

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) {
    if (typeof c === "string") e.appendChild(document.createTextNode(c));
    else if (c) e.appendChild(c);
  }
  return e;
}

function trace(target, ...lines) {
  const node = typeof target === "string" ? $(target) : target;
  if (!node) return;
  for (const line of lines) {
    if (typeof line === "string") {
      node.textContent += line + "\n";
    } else {
      const span = el("span");
      if (line.cls) span.className = line.cls;
      span.textContent = line.text;
      node.appendChild(span);
      node.appendChild(document.createTextNode("\n"));
    }
  }
  node.scrollTop = node.scrollHeight;
}

function clearTrace(target) {
  const node = typeof target === "string" ? $(target) : target;
  if (node) node.textContent = "";
}

// ============================================================
// NAV
// ============================================================

function activateSection(name) {
  $$(".section").forEach(s => s.classList.remove("active"));
  const target = document.getElementById(name);
  if (target) target.classList.add("active");
  $$(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.section === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", ev => {
  const navBtn = ev.target.closest(".nav-item");
  if (navBtn && navBtn.dataset.section) {
    activateSection(navBtn.dataset.section);
    return;
  }
  const linkCard = ev.target.closest(".link-card");
  if (linkCard && linkCard.dataset.jump) {
    activateSection(linkCard.dataset.jump);
    return;
  }
});

// ============================================================
// PATIENT JOURNEY UI
// ============================================================

const journey = {
  patientKey: "jane",
  data: null,
  selectedPatient: null,
  verifyState: null,
  selectedMed: null,
};

function loadJourney(key) {
  journey.patientKey = key;
  journey.data = MOCK_DATA[key];
  journey.selectedPatient = null;
  journey.verifyState = newVerifyState();
  journey.selectedMed = null;

  $$(".patient-btn").forEach(b => b.classList.toggle("active", b.dataset.patient === key));
  resetJourneyUI();
  $("#step-1-agent").textContent =
    journey.data.description || "Inbound call — running phone normalization + parent-child SOQL...";
}

function resetJourneyUI() {
  $$(".step").forEach((s, i) => {
    s.classList.remove("active", "done");
    if (i === 0) s.classList.add("active");
  });
  ["#step-1-trace", "#step-2-trace", "#step-3-trace", "#step-4-trace"].forEach(clearTrace);
  $("#step-2-agent").textContent = "—";
  $("#step-3-agent").textContent = "—";
  $("#step-4-agent").textContent = "—";
  $("#step-2-input").value = "";
  $("#step-3-input").value = "";
}

function lookupPatientByPhone(rawPhone) {
  const normalized = normalizePhone(rawPhone);
  const matches = [];
  for (const [k, v] of Object.entries(MOCK_DATA)) {
    if (normalizePhone(v.phone) === normalized) {
      if (v.patients) matches.push(...v.patients);
      else if (v.patient) matches.push(v.patient);
    }
  }
  return { normalized, matches };
}

function runStep1() {
  const t = $("#step-1-trace");
  clearTrace(t);

  const rawPhone = journey.data.phone;
  const { normalized, matches } = lookupPatientByPhone(rawPhone);

  trace(t,
    { cls: "dim", text: `> normalize_phone("${rawPhone}")` },
    { cls: "ok", text: `  → "${normalized}"` },
    { cls: "dim", text: `> SELECT Id, Name, ... (SELECT FROM Medications__r WHERE Active__c=true AND Controlled__c=false) FROM Patient__c WHERE Preferred_Phone__c = "${normalized}"` },
    { cls: "key", text: `  ← ${matches.length} patient(s) returned in 1 round trip` },
  );

  if (matches.length === 0) {
    $("#step-1-agent").textContent =
      "I couldn't find an account for this number. Can you tell me your full name and date of birth?";
    return;
  }

  if (matches.length > 1) {
    journey.selectedPatient = null;
    $("#step-1-agent").textContent =
      "I see multiple people on this number. What's your first name and date of birth?";
    trace(t, { cls: "warn", text: `  household / shared phone — disambiguate before reading PHI` });
    // For demo simplicity, pick the second member (Raj — has meds)
    journey.selectedPatient = matches[1];
    trace(t, { cls: "dim", text: `  (demo: caller said "Raj" — selected ${matches[1].name})` });
  } else {
    journey.selectedPatient = matches[0];
    $("#step-1-agent").textContent =
      "To verify your identity, can you give me your date of birth?";
  }

  $("#step-1").classList.add("done");
  $("#step-1").classList.remove("active");
  $("#step-2").classList.add("active");
}

function runStep2() {
  const t = $("#step-2-trace");
  clearTrace(t);
  const raw = $("#step-2-input").value;
  if (!raw) {
    trace(t, { cls: "err", text: "  please enter a DOB" });
    return;
  }
  const patient = journey.selectedPatient;
  if (!patient) {
    trace(t, { cls: "err", text: "  run step 1 first" });
    return;
  }
  const locale = patient.preferred_language === "Spanish" ? "es" : "en";
  const parsed = normalizeDob(raw, locale);

  trace(t,
    { cls: "dim", text: `> normalize_dob("${raw}", locale="${locale}")` },
    { cls: parsed ? "ok" : "warn", text: `  → ${parsed ? fmtDate(parsed) : "null (ambiguous → fail closed)"}` },
    { cls: "dim", text: `  record on file: ${fmtDate(patient.dob)}` },
  );

  try {
    const ok = verifyDob(journey.verifyState, raw, patient.dob, locale);
    if (ok) {
      $("#step-2-agent").textContent = "Thanks — you're verified. What medication do you need refilled?";
      trace(t, { cls: "ok", text: `  ✓ verified (attempts cleared)` });
      $("#step-2").classList.add("done");
      $("#step-2").classList.remove("active");
      $("#step-3").classList.add("active");
    } else {
      $("#step-2-agent").textContent = "That doesn't match what I have. Can you try again?";
      $("#step-2-agent").className = "agent-bubble warn";
      trace(t, { cls: "warn", text: `  ✗ mismatch (attempts: ${journey.verifyState.failed_attempts}/${MAX_ATTEMPTS})` });
    }
  } catch (e) {
    if (e instanceof DOBLockedError) {
      $("#step-2-agent").textContent = STRINGS.cant_verify;
      $("#step-2-agent").className = "agent-bubble danger";
      trace(t,
        { cls: "err", text: `  ✗ LOCKED — neutral language, never reveal patient existence` },
        { cls: "dim", text: `  next_action: human_handoff` },
      );
    } else throw e;
  }
}

function runStep3() {
  const t = $("#step-3-trace");
  clearTrace(t);
  const raw = $("#step-3-input").value;
  const patient = journey.selectedPatient;
  if (!patient) { trace(t, { cls: "err", text: "  run earlier steps first" }); return; }

  // Decision tree from Part 2 Q4
  if (!patient.medications || patient.medications.length === 0) {
    if (patient.controlled_only) {
      $("#step-3-agent").textContent = STRINGS.all_controlled;
      $("#step-3-agent").className = "agent-bubble warn";
      trace(t,
        { cls: "warn", text: `  Query B returned 0 rows.` },
        { cls: "dim", text: `> has_only_controlled_meds(patient_id) → true` },
        { cls: "warn", text: `  silent failure case caught — route to pharmacist` },
      );
    } else {
      $("#step-3-agent").textContent = STRINGS.no_meds_on_file;
      $("#step-3-agent").className = "agent-bubble warn";
      trace(t,
        { cls: "warn", text: `  Query B returned 0 rows.` },
        { cls: "dim", text: `> has_only_controlled_meds(patient_id) → false` },
        { cls: "dim", text: `  no meds on file at all` },
      );
    }
    return;
  }

  if (!raw) { trace(t, { cls: "err", text: "  please enter a medication name" }); return; }

  trace(t,
    { cls: "dim", text: `> fuzzy_med_match("${raw}", patient.medications)` },
    { cls: "dim", text: `  candidates: [${patient.medications.map(m => m.name).join(", ")}]` },
  );

  const matches = fuzzyMedMatch(raw, patient.medications);
  trace(t, { cls: matches.length ? "key" : "warn", text: `  → ${matches.length} match(es)` });

  if (matches.length === 0) {
    $("#step-3-agent").textContent = `I'm not finding ${raw} on your list. Can you check the bottle and tell me the exact name?`;
    $("#step-3-agent").className = "agent-bubble warn";
    return;
  }
  if (matches.length === 1) {
    journey.selectedMed = matches[0];
    $("#step-3-agent").textContent = `That's ${matches[0].name}, ${matches[0].directions} — should I send the refill?`;
    $("#step-3-agent").className = "agent-bubble";
    $("#step-3").classList.add("done");
    $("#step-3").classList.remove("active");
    $("#step-4").classList.add("active");
    trace(t, { cls: "ok", text: `  selected: ${matches[0].name}` });
    return;
  }
  if (matches.length <= 3) {
    const list = matches.slice(0, -1).map(m => m.name).join(", ") + " and " + matches[matches.length - 1].name;
    $("#step-3-agent").textContent = `You have ${list} — which one?`;
    $("#step-3-agent").className = "agent-bubble";
    trace(t, { cls: "dim", text: `  voice cap (≤3) — read strengths back` });
    // For demo, auto-pick the most recently filled (first since DESC sort)
    journey.selectedMed = matches[0];
    trace(t, { cls: "dim", text: `  (demo: caller picked the most recent → ${matches[0].name})` });
    $("#step-3").classList.add("done");
    $("#step-3").classList.remove("active");
    $("#step-4").classList.add("active");
    return;
  }
  $("#step-3-agent").textContent = `You have several ${raw} prescriptions. ${STRINGS.human_handoff}`;
  $("#step-3-agent").className = "agent-bubble warn";
  trace(t, { cls: "warn", text: `  >3 matches — human handoff (cognitive load)` });
}

async function runStep4() {
  const t = $("#step-4-trace");
  clearTrace(t);
  const med = journey.selectedMed;
  if (!med) { trace(t, { cls: "err", text: "  no medication selected" }); return; }
  const mode = $("#step-4-mode").value;
  $("#step-4-agent").textContent = "Submitting...";
  $("#step-4-agent").className = "agent-bubble";

  let attempt = 0;
  const fakeApi = ({ idempotencyKey, attempt: a }) => {
    attempt = a;
    if (mode === "ok") return { refill_id: "rf_" + Date.now() };
    if (mode === "503-1") {
      if (a < 2) { const e = new Error("503 Service Unavailable"); throw e; }
      return { refill_id: "rf_" + Date.now() };
    }
    if (mode === "503-all") { const e = new Error("503 Service Unavailable"); throw e; }
    if (mode === "malformed") return null;   // 200 OK with empty body
    if (mode === "400") {
      const e = new Error("400 Bad Request"); e.nonRetryable = true; throw e;
    }
  };

  const log = ev => {
    if (ev.kind === "attempt") trace(t, { cls: "dim", text: `> POST /refill_request  attempt=${ev.attempt}  idempotency=${ev.idempotencyKey}` });
    else if (ev.kind === "backoff") trace(t, { cls: "warn", text: `  ⟳ ${ev.reason} → wait ${ev.waitMs}ms (jittered)` });
    else if (ev.kind === "exhausted") trace(t, { cls: "err", text: `  ✗ retries exhausted after ${ev.attempts} attempts` });
    else if (ev.kind === "ceiling_hit") trace(t, { cls: "err", text: `  ✗ wait ceiling hit (${ev.cumulativeMs}ms cumulative, would wait ${ev.wouldWaitMs}ms more)` });
    else if (ev.kind === "non_retryable") trace(t, { cls: "err", text: `  ✗ non-retryable: ${ev.reason}` });
  };

  try {
    const resp = await runWithRetry(fakeApi, {}, log);
    if (!resp || !resp.refill_id) {
      trace(t,
        { cls: "warn", text: `  200 OK but body is malformed/empty` },
        { cls: "dim", text: `> verify_refill_in_salesforce(patient_id, med_id, last_60s)` },
        { cls: "warn", text: `  ← no record found — refill may not have gone through` },
        { cls: "key", text: `  next_action: callback_queued (NEVER claim success)` },
      );
      $("#step-4-agent").textContent = "Let me double-check that went through and call you back.";
      $("#step-4-agent").className = "agent-bubble warn";
      return;
    }
    trace(t, { cls: "ok", text: `  ✓ refill submitted (id=${resp.refill_id}, attempts=${attempt})` });
    $("#step-4-agent").textContent = "Your refill is in. You'll get a confirmation shortly.";
    $("#step-4-agent").className = "agent-bubble";
    $("#step-4").classList.add("done");
    $("#step-4").classList.remove("active");
  } catch (err) {
    if (err.nonRetryable) {
      $("#step-4-agent").textContent = `I couldn't submit that refill. ${STRINGS.human_handoff}`;
      $("#step-4-agent").className = "agent-bubble danger";
    } else {
      $("#step-4-agent").textContent = STRINGS.system_slow;
      $("#step-4-agent").className = "agent-bubble warn";
      trace(t, { cls: "key", text: `  next_action: callback_queued (queued internally)` });
    }
  }
}

// ============================================================
// PHONE TOOL
// ============================================================

function runPhone() {
  const raw = $("#phone-input").value;
  const out = normalizePhone(raw);
  $("#phone-result").textContent = out == null ? "null  (rejected — not a parseable 10-digit number)" : out;
  $("#phone-result").style.color = out == null ? "var(--warn)" : "var(--ok)";
}

// ============================================================
// DOB TOOL
// ============================================================

function runDobTool() {
  const raw = $("#dob-input").value;
  const locale = $("#dob-locale").value;
  const result = normalizeDob(raw, locale);
  $("#dob-result").textContent = result == null
    ? "null  (ambiguous or invalid → fail closed)"
    : fmtDate(result);
  $("#dob-result").style.color = result == null ? "var(--warn)" : "var(--ok)";
}

// ============================================================
// FUZZY MED TOOL
// ============================================================

const FUZZY_MEDS = [
  { name: "Metformin 500mg", directions: "1 tab twice daily" },
  { name: "Metformin 1000mg", directions: "1 tab nightly" },
  { name: "Lisinopril 10mg", directions: "1 tab daily" },
  { name: "Atorvastatin 20mg", directions: "1 tab nightly" },
];

function renderFuzzyMeds() {
  const ul = $("#fuzzy-meds");
  ul.innerHTML = "";
  for (const m of FUZZY_MEDS) {
    ul.appendChild(el("li", {}, ...[el("strong", {}, m.name), document.createTextNode(" — " + m.directions)]));
  }
}

function runFuzzyTool() {
  const raw = $("#fuzzy-input").value;
  const matches = fuzzyMedMatch(raw, FUZZY_MEDS);
  const r = $("#fuzzy-result");
  r.className = "agent-bubble";
  if (matches.length === 0) {
    r.textContent = `I'm not finding ${raw || "that"} on your list. Can you check the bottle and tell me the exact name?`;
    r.classList.add("warn");
    return;
  }
  if (matches.length === 1) {
    r.textContent = `That's ${matches[0].name}, ${matches[0].directions} — should I send the refill?`;
    return;
  }
  if (matches.length <= 3) {
    const list = matches.slice(0, -1).map(m => m.name).join(", ") + " and " + matches[matches.length - 1].name;
    r.textContent = `You have ${list} — which one?`;
    return;
  }
  r.textContent = `You have several matches. ${STRINGS.human_handoff}`;
  r.classList.add("warn");
}

// ============================================================
// RETRY SIMULATOR
// ============================================================

async function runRetryDemo() {
  const t = $("#retry-trace");
  clearTrace(t);
  const mode = $("#retry-mode").value;
  let attempt = 0;
  const fn = ({ idempotencyKey, attempt: a }) => {
    attempt = a;
    if (mode === "ok") return "ok";
    if (mode === "503-1" && a < 2) throw new Error("503");
    if (mode === "503-2" && a < 3) throw new Error("503");
    if (mode === "503-all") throw new Error("503");
    if (mode === "400") { const e = new Error("400"); e.nonRetryable = true; throw e; }
    return "ok";
  };
  const log = ev => {
    if (ev.kind === "attempt") trace(t, { cls: "dim", text: `attempt ${ev.attempt}  idempotency=${ev.idempotencyKey}` });
    else if (ev.kind === "backoff") trace(t, { cls: "warn", text: `  ⟳ ${ev.reason} → wait ${ev.waitMs}ms (jittered)` });
    else if (ev.kind === "exhausted") trace(t, { cls: "err", text: `  ✗ retries exhausted` });
    else if (ev.kind === "ceiling_hit") trace(t, { cls: "err", text: `  ✗ ceiling hit (${ev.cumulativeMs}ms cumulative)` });
    else if (ev.kind === "non_retryable") trace(t, { cls: "err", text: `  ✗ non-retryable: ${ev.reason}` });
  };
  try {
    const r = await runWithRetry(fn, {}, log);
    trace(t, { cls: "ok", text: `  ✓ result: ${r} (attempts=${attempt})` });
  } catch (e) {
    trace(t, { cls: "err", text: `  ✗ failed: ${e.message}` });
    if (mode !== "400") {
      trace(t, { cls: "key", text: `  next_action: callback_queued — patient hears "we'll call back within the hour"` });
    } else {
      trace(t, { cls: "key", text: `  next_action: human_handoff — non-retryable error` });
    }
  }
}

// ============================================================
// ZERO RESULTS DEMO
// ============================================================

const ZERO_CASES = {
  no_meds: {
    title: "Patient has no Medication__c records at all",
    speak: STRINGS.no_meds_on_file,
    next: "human_handoff",
    cls: "warn",
    trace: [
      { cls: "dim", text: `> SELECT FROM Medication__c WHERE Patient__c=:pid AND Active__c=true AND Controlled__c=false` },
      { cls: "warn", text: `  ← 0 rows` },
      { cls: "dim", text: `> has_only_controlled_meds(pid) → false` },
      { cls: "dim", text: `> verified patient has no Medication__c records at all` },
    ],
  },
  all_inactive: {
    title: "All meds Active__c = false",
    speak: STRINGS.no_active_meds,
    next: "human_handoff",
    cls: "warn",
    trace: [
      { cls: "dim", text: `> SELECT FROM Medication__c WHERE Patient__c=:pid AND Active__c=true ...` },
      { cls: "warn", text: `  ← 0 rows` },
      { cls: "dim", text: `> SELECT count() FROM Medication__c WHERE Patient__c=:pid` },
      { cls: "dim", text: `  ← 4 rows (all Active__c=false)` },
      { cls: "key", text: `  → patient needs provider renewal, not a refill` },
    ],
  },
  all_controlled: {
    title: "Only controlled meds — silent filter case",
    speak: STRINGS.all_controlled,
    next: "human_handoff",
    cls: "warn",
    trace: [
      { cls: "dim", text: `> SELECT FROM Medication__c WHERE Patient__c=:pid AND Active__c=true AND Controlled__c=false` },
      { cls: "warn", text: `  ← 0 rows` },
      { cls: "dim", text: `> has_only_controlled_meds(pid)` },
      { cls: "err", text: `  ← TRUE — filter hid them all` },
      { cls: "key", text: `  → DO NOT say "no meds found". Route to pharmacist.` },
    ],
  },
  permissions: {
    title: "Permissions / network masquerading as zero",
    speak: "I'm having trouble pulling up your information. Let me transfer you.",
    next: "human_handoff",
    cls: "danger",
    trace: [
      { cls: "dim", text: `> SOQL response: HTTP 200, rows=0` },
      { cls: "err", text: `  baseline patient with prior refill activity → 0 is suspicious` },
      { cls: "err", text: `  → alert ops, do NOT make a definitive statement to patient` },
    ],
  },
};

function showZeroCase(cause) {
  $$(".zero-case").forEach(c => c.classList.toggle("active", c.dataset.cause === cause));
  const cfg = ZERO_CASES[cause];
  const r = $("#zero-result");
  r.textContent = cfg.speak;
  r.className = "agent-bubble " + (cfg.cls || "");
  const t = $("#zero-trace");
  clearTrace(t);
  trace(t, { cls: "key", text: `case: ${cfg.title}` });
  cfg.trace.forEach(line => trace(t, line));
  trace(t, { cls: "dim", text: `next_action: ${cfg.next}` });
}

// ============================================================
// MALFORMED 200
// ============================================================

async function runMalformedDemo() {
  const t = $("#malformed-trace");
  clearTrace(t);

  const idempotencyKey = "ik-" + Math.random().toString(36).slice(2, 10);
  trace(t,
    { cls: "dim", text: `> POST /refill_request  patient_id=p_jane  med_id=m1` },
    { cls: "dim", text: `  Idempotency-Key: ${idempotencyKey}` },
  );
  await sleep(400);
  trace(t, { cls: "warn", text: `  ← HTTP 200 OK, body: ""` });
  await sleep(400);
  trace(t,
    { cls: "key", text: `  ambiguous: did the refill go through?` },
    { cls: "dim", text: `  DO NOT retry blindly — same-key retry is safe IF server dedups, but...` },
    { cls: "dim", text: `  ...verify first against Refill__c.` },
  );
  await sleep(500);
  trace(t,
    { cls: "dim", text: `> SELECT Id, CreatedDate FROM Refill__c WHERE Patient__c=:pid AND Medication__c=:mid AND CreatedDate > NOW()-INTERVAL 60 SECOND` },
    { cls: "warn", text: `  ← 0 records` },
  );
  await sleep(400);
  trace(t,
    { cls: "key", text: `  not in SF → safe to retry once with same idempotency key` },
    { cls: "ok", text: `  agent says: "Let me double-check that went through."` },
    { cls: "ok", text: `  next_action: callback_queued (never claim success without verification)` },
  );
}

// ============================================================
// LOCKOUT DEMO
// ============================================================

const lockoutSession = {
  state: newVerifyState(),
  recordDob: new Date(1985, 5, 15),  // 1985-06-15
};

function renderLockoutState() {
  const s = lockoutSession.state;
  const locked = s.locked_until ? s.locked_until.toLocaleString() : "null";
  $("#lockout-state").textContent = `{ failed_attempts: ${s.failed_attempts}, locked_until: ${locked} }`;
}

function runLockoutAttempt() {
  const raw = $("#lockout-input").value;
  const r = $("#lockout-result");
  r.className = "agent-bubble";
  try {
    const ok = verifyDob(lockoutSession.state, raw, lockoutSession.recordDob, "en");
    if (ok) {
      r.textContent = "Thanks — you're verified. What medication do you need refilled?";
    } else {
      r.textContent = "That doesn't match what I have. Can you try again?";
      r.classList.add("warn");
    }
  } catch (e) {
    r.textContent = STRINGS.cant_verify;
    r.classList.add("danger");
  }
  renderLockoutState();
}

function resetLockout() {
  lockoutSession.state = newVerifyState();
  $("#lockout-input").value = "";
  const r = $("#lockout-result");
  r.textContent = "—";
  r.className = "agent-bubble";
  renderLockoutState();
}

// ============================================================
// EVENT WIRING
// ============================================================

document.addEventListener("DOMContentLoaded", () => {
  // Patient journey
  loadJourney("jane");
  $$(".patient-btn").forEach(b => b.addEventListener("click", () => loadJourney(b.dataset.patient)));
  $("#journey-reset").addEventListener("click", () => loadJourney(journey.patientKey));
  $("#step-1-go").addEventListener("click", runStep1);
  $("#step-2-go").addEventListener("click", runStep2);
  $("#step-3-go").addEventListener("click", runStep3);
  $("#step-4-go").addEventListener("click", runStep4);

  $$("#journey [data-fill]").forEach(b =>
    b.addEventListener("click", () => { $("#step-2-input").value = b.dataset.fill; })
  );
  $$("#journey [data-fill-med]").forEach(b =>
    b.addEventListener("click", () => { $("#step-3-input").value = b.dataset.fillMed; })
  );

  // Phone tool
  $("#phone-go").addEventListener("click", runPhone);
  $("#phone-input").addEventListener("keydown", e => { if (e.key === "Enter") runPhone(); });
  $$("#phone .chip").forEach(b =>
    b.addEventListener("click", () => { $("#phone-input").value = b.dataset.phone; runPhone(); })
  );

  // DOB tool
  $("#dob-go").addEventListener("click", runDobTool);
  $("#dob-input").addEventListener("keydown", e => { if (e.key === "Enter") runDobTool(); });
  $$("#dob .chip").forEach(b =>
    b.addEventListener("click", () => {
      $("#dob-input").value = b.dataset.dob;
      if (b.dataset.locale) $("#dob-locale").value = b.dataset.locale;
      runDobTool();
    })
  );

  // Fuzzy med
  renderFuzzyMeds();
  $("#fuzzy-go").addEventListener("click", runFuzzyTool);
  $("#fuzzy-input").addEventListener("keydown", e => { if (e.key === "Enter") runFuzzyTool(); });
  $$("#fuzzy .chip").forEach(b =>
    b.addEventListener("click", () => { $("#fuzzy-input").value = b.dataset.fuzzy; runFuzzyTool(); })
  );

  // Retry
  $("#retry-go").addEventListener("click", runRetryDemo);

  // Zero results
  $$(".zero-case").forEach(c => c.addEventListener("click", () => showZeroCase(c.dataset.cause)));

  // Malformed
  $("#malformed-go").addEventListener("click", runMalformedDemo);

  // Lockout
  renderLockoutState();
  $("#lockout-go").addEventListener("click", runLockoutAttempt);
  $("#lockout-reset").addEventListener("click", resetLockout);
  $("#lockout-input").addEventListener("keydown", e => { if (e.key === "Enter") runLockoutAttempt(); });
});
