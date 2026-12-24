// The zero-key demo recognizes explicit labels; it is not a legal deadline calculator.
const DATE = /\b(?:\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b/gi;
const LABELS = {
  payment: "Payment Deadline",
  appeal: "Appeal / Objection Deadline",
  opt_out: "Non-Renewal / Opt-Out Deadline",
  response: "Stated Response Deadline"
};

const KIND = [
  ["opt_out", /\b(?:non[- ]renewal|opt[- ]out)\b/i],
  ["appeal", /\b(?:appeals?|objections?|einspruchs?(?:frist)?|widerspruchs?(?:frist)?)\b/i],
  ["payment", /\b(?:pay(?:ment)?|unpaid|zahlung(?:sfrist)?|fällig(?:keit)?|amount due)\b/i],
  ["response", /\b(?:respond|response|reply)\b/i]
];
const REFERENCE = /^(?:date(?: of issue)?|issue date|issued(?: on)?|notice date|date of notice|ausstellungsdatum|dated)\s*[:–-]?\s*$/i;
const DIRECT = /\b(?:deadline|due date|cut[- ]?off|frist|fälligkeit)\s*[:–-]?\s*$/i;
const BEFORE = /\b(?:by|before|until|no later than|not later than|bis(?: zum)?)\s*$/i;
const NON_ACTION = /\b(?:expires?|expiration|scheduled|effective|starts?|begins?|issued|dated|published)\s*(?:on|for|as of)?\s*$/i;

function kindIn(text) {
  return KIND.find(([, pattern]) => pattern.test(text))?.[0];
}

// ISO keys are used only for validation, sorting and deduplication; retain the
// source notation in the display and never calculate a date from a relative rule.
function dateKey(value) {
  if (typeof value !== "string" || !(value.match(DATE) || []).includes(value)) return null;
  let key = value;
  const dot = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (dot) key = `${dot[3]}-${dot[2].padStart(2, "0")}-${dot[1].padStart(2, "0")}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    const time = Date.parse(`${value} UTC`);
    if (!Number.isFinite(time)) return null;
    key = new Date(time).toISOString().slice(0, 10);
    if (+value.match(/\b\d{1,2}\b/)[0] !== +key.slice(8)) return null;
  }
  const time = Date.parse(key);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === key ? key : null;
}

function classify(prefix, suffix, heading) {
  prefix = prefix.trim();
  if (REFERENCE.test(prefix) || NON_ACTION.test(prefix)) return null;
  const kindAfter = kindIn(suffix.match(/^\s*\)?,?\s*(?:to|for)\s+([^.;]+)/i)?.[1] || "");
  if (DIRECT.test(prefix)) return kindIn(prefix) || kindAfter || heading || "response";
  if (BEFORE.test(prefix)) return kindIn(prefix) || kindAfter || heading || null;
  if (/^\s*\(\s*(?:payment|appeal|objection|opt[- ]out|response)\s+(?:deadline|due date)\s*\)/i.test(suffix)) {
    return kindIn(suffix);
  }
  return null;
}

export function extractDemoDates(documentText) {
  const deadlines = new Map();
  const references = new Map();
  let heading;
  for (const line of documentText.split(/\r?\n/)) {
    if (!line.trim()) {
      heading = undefined;
      continue;
    }
    if (/^[^:]{1,100}:\s*$/.test(line)) {
      heading = kindIn(line);
      continue;
    }
    // Split at clause/sentence boundaries, except punctuation inside dates.
    for (const clause of line.split(/;|[.!?]\s+|,\s*(?=(?:and\s+)?(?:payment|appeal|response|opt[- ]out|objection)\b)|\s+and\s+(?=(?:payment|appeal|respond|response|opt[- ]out|objection)\b)/i)) {
      const dates = [...clause.matchAll(DATE)];
      for (let i = 0; i < dates.length; i++) {
        const {0: date, index} = dates[i];
        const key = dateKey(date);
        if (!key) continue;
        const prev = dates[i - 1];
        const next = dates[i + 1];
        const prefix = clause.slice(prev ? prev.index + prev[0].length : 0, index);
        const suffix = clause.slice(index + date.length, next?.index);
        const kind = classify(prefix, suffix, heading);
        if (kind) {
          const id = `${kind}:${key}`;
          if (!deadlines.has(id)) deadlines.set(id, {date, kind, label: LABELS[kind], urgency: kind === "payment" ? "URGENT" : "IMPORTANT", key});
        } else if (!references.has(key)) {
          references.set(key, {date, label: REFERENCE.test(prefix.trim()) ? "Issue Date" : "Reference Date"});
        }
      }
    }
  }
  const actionableKeys = new Set([...deadlines.values()].map(({key}) => key));
  return {
    deadlines: [...deadlines.values()].sort((a, b) => a.key.localeCompare(b.key)).map(({key, ...entry}) => entry),
    referenceDates: [...references].filter(([key, entry]) => !actionableKeys.has(key) || entry.label === "Issue Date").map(([, entry]) => entry)
  };
}

export function selectDemoDeadline(deadlines, tone) {
  const preferred = tone === "extension_request" ? ["payment"]
    : tone === "clarification_inquiry" ? ["response", "payment"]
    : ["appeal", "opt_out"];
  for (const kind of preferred) {
    const match = deadlines.find((d) => d.kind === kind);
    if (match) return match.date;
  }
  // An unspecified deadline can be shown if it is the only one, but don't
  // substitute a payment deadline for an appeal or vice versa.
  return deadlines.length === 1 && deadlines[0].kind === "response" ? deadlines[0].date : null;
}

// Compare calendar days, not instants. No statutory deadline is inferred.
export function demoLocalDate(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function demoDeadlineStatus(date, today = demoLocalDate()) {
  const key = typeof date === "string" ? dateKey(date) : null;
  const current = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? dateKey(today) : null;
  if (!key || !current) return "unknown";
  return key < current ? "past" : key === current ? "today" : "future";
}
