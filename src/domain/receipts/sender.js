/* Authenticated Uber sender verification and anchored multilingual Gmail query.
 * Zero RegExp lookbehinds. */

export const GMAIL_QUERY =
  'from:@uber.com (subject:"trip with Uber" OR subject:"trip receipt" OR subject:"canceled trip" OR subject:"cancelled trip" OR subject:"Ride Receipt" OR subject:"course avec Uber" OR subject:"trajet avec Uber" OR subject:"viaje con Uber" OR subject:"Fahrt mit Uber" OR subject:"viagem com a Uber" OR subject:"رحلتك مع أوبر" OR subject:"رحلتك مع اوبر") -subject:Eats -subject:"Uber One"';

const DOMAIN_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

function isUberDomain(domain) {
  if (!domain) return false;
  const d = domain.toLowerCase().trim().replace(/\.$/, "");
  if (!DOMAIN_RE.test(d)) return false;
  return d === "uber.com" || d.endsWith(".uber.com");
}

/**
 * Strip RFC 5322 quoted display names and parenthetical comments linearly
 * so display-name spoofing ("noreply@uber.com" <evil@attacker.com>) cannot bypass domain checks.
 */
function stripQuotedAndComments(str) {
  let out = "";
  let inQuote = false;
  let commentDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuote) {
      if (ch === "\\" && i + 1 < str.length) {
        i++;
      } else if (ch === '"') {
        inQuote = false;
        out += " ";
      }
      continue;
    }
    if (commentDepth > 0) {
      if (ch === "\\" && i + 1 < str.length) i++;
      else if (ch === "(") commentDepth++;
      else if (ch === ")") {
        commentDepth--;
        if (commentDepth === 0) out += " ";
      }
      continue;
    }
    if (ch === '"') {
      inQuote = true;
    } else if (ch === "(") {
      commentDepth = 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Extract a single verified @uber.com email address from a From header, or null.
 * Rejects multiple senders, display-name spoofing, and lookalike domains.
 */
export function extractUberAddr(fromHeader) {
  if (!fromHeader || typeof fromHeader !== "string") return null;
  const cleaned = stripQuotedAndComments(fromHeader).trim();
  if (!cleaned || cleaned.includes(",")) return null;

  let candidate = "";
  const angleMatches = cleaned.match(/<[^<>]*>/g);
  if (angleMatches) {
    if (angleMatches.length !== 1) return null;
    candidate = angleMatches[0].slice(1, -1).trim();
  } else {
    // No angle brackets: entire cleaned token must be a single addr-spec.
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    const emailTokens = tokens.filter(t => t.includes("@"));
    if (emailTokens.length !== 1) return null;
    candidate = emailTokens[0];
  }

  if (!candidate || /\s/.test(candidate)) return null;
  const at = candidate.lastIndexOf("@");
  if (at <= 0 || at !== candidate.indexOf("@")) return null;

  const local = candidate.slice(0, at);
  const domain = candidate.slice(at + 1).toLowerCase();
  if (!local || !isUberDomain(domain)) return null;

  return `${local.toLowerCase()}@${domain}`;
}

export function isUberFrom(fromHeader) {
  return extractUberAddr(fromHeader) !== null;
}

function checkAuthHeaderValue(rawVal) {
  const val = String(rawVal || "").replace(/\s+/g, " ").toLowerCase();
  if (!val) return false;
  if (/\bdmarc\s*=\s*fail\b/.test(val)) return false;

  const clauses = val.split(";");
  for (let i = 0; i < clauses.length; i++) {
    const cl = clauses[i].trim();

    if (/\bdmarc\s*=\s*pass\b/.test(cl)) {
      const hf = /\bheader\.from\s*=\s*([^\s;()]+)/.exec(cl);
      if (!hf || isUberDomain(hf[1])) return true;
    }

    if (/\bdkim\s*=\s*pass\b/.test(cl)) {
      const hd = /\bheader\.d\s*=\s*([^\s;()]+)/.exec(cl);
      const hi = /\bheader\.i\s*=\s*[^\s;()]*@([^\s;()]+)/.exec(cl);
      if (hd) {
        if (isUberDomain(hd[1])) return true;
      } else if (hi) {
        if (isUberDomain(hi[1])) return true;
      } else {
        return true;
      }
    }

    if (/\bspf\s*=\s*pass\b/.test(cl)) {
      const mf = /\bsmtp\.mailfrom\s*=\s*(?:[^\s;()]*@)?([^\s;()]+)/.exec(cl);
      if (!mf || isUberDomain(mf[1])) return true;
    }
  }
  return false;
}

/**
 * Verify Gmail API headersList has exactly one @uber.com From header and, when the message
 * carries Authentication-Results, that DMARC / DKIM / SPF passes for uber.com.
 */
export function isAuthenticatedUberGmail(headersList) {
  if (!Array.isArray(headersList) || !headersList.length) return false;

  const fromVals = [];
  const authVals = [];
  for (let i = 0; i < headersList.length; i++) {
    const h = headersList[i];
    if (!h || typeof h.name !== "string") continue;
    const name = h.name.trim().toLowerCase();
    const val = typeof h.value === "string" ? h.value : "";
    if (name === "from") fromVals.push(val);
    else if (name === "authentication-results" || name === "arc-authentication-results") {
      authVals.push(val);
    }
  }

  if (fromVals.length !== 1 || !isUberFrom(fromVals[0])) return false;
  // Mail moved in from another mailbox, and some old receipts, carry no check results at all.
  // Then the From line is all we have, as before. Results that are present must pass.
  if (!authVals.length) return true;

  for (let i = 0; i < authVals.length; i++) {
    if (checkAuthHeaderValue(authVals[i])) return true;
  }
  return false;
}
