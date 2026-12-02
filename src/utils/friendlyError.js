// Turns any thrown error into a short, plain-English message a non-technical user can act on.
// Messages our own code throws on purpose (e.g. "Holiday name is required.") pass through unchanged;
// database / network / code errors are replaced. Always console.error the raw error before calling this.

const RULES = [
  [/failed to fetch|networkerror|load failed|network request failed|err_internet|err_connection|econnrefused|enotfound/i,
    "Could not connect to the server. Please check your internet connection and try again."],
  [/timeout|timed out|etimedout/i,
    "The server took too long to reply. Please try again in a moment."],
  [/jwt expired|token expired|session.*expired|invalid jwt|\bjwt\b/i,
    "Your session has expired. Please log out and log in again."],
  [/row-level security|permission denied|not authorized|unauthorized|forbidden|\b(401|403)\b/i,
    "You don't have permission to do this. Please contact your admin."],
  [/duplicate key|already exists|unique constraint|\b23505\b/i,
    "This entry already exists. Please change the name or details and try again."],
  [/foreign key|violates.*constraint.*references|\b23503\b|still referenced/i,
    "This item is linked to other records, so it can't be changed or deleted right now. Remove the linked records first, then try again."],
  [/not-null|null value in column|\b23502\b/i,
    "Some required information is missing. Please fill in all required fields and try again."],
  [/invalid input syntax|invalid date|date\/time field value out of range|out of range|\b22P02\b|\b22007\b|\b22008\b/i,
    "Some information is in the wrong format. Please check dates, times and numbers, then try again."],
  [/value too long|\b22001\b/i,
    "Some text is too long. Please shorten it and try again."],
  [/pgrst116|no rows|not found|404/i,
    "This item could not be found. It may have been deleted. Please refresh the page."],
  [/payload too large|file too large|entity too large|\b413\b/i,
    "The file is too large. Please choose a smaller file."],
];

// Anything that looks like it came from a library, database or code bug rather than a person.
const TECHNICAL =
  /violates|constraint|duplicate key|relation |column |syntax|schema cache|pgrst|supabase|\brpc\b|typeerror|referenceerror|syntaxerror|cannot read|undefined|\bnull\b|json|unexpected token|http|status[: ]*\d|\b[45]\d\d\b|uuid|bigint|integer|timestamp|\bid is required|public url|jspdf|webgl|signature|local database|bucket|\bat \w+ \(|function |fetch|network|load failed|timeout|timed out|jwt|row-level|permission denied|econn|enotfound/i;

export function friendlyError(err, fallback = "Something went wrong. Please try again.") {
  const msg = String(err?.message ?? (typeof err === "string" ? err : "")).trim();
  const technical = !msg || msg.length > 160 || Boolean(err?.code) || TECHNICAL.test(msg);
  if (!technical) return msg;

  const raw = [err?.code, msg, err?.details, err?.hint].filter(Boolean).join(" ");
  for (const [pattern, message] of RULES) {
    if (pattern.test(raw)) return message;
  }
  return fallback;
}
