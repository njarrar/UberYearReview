/* Normalization, formatting, currency safety, place cleaning, and geospatial helpers.
 * Zero RegExp lookbehinds for Safari <16.4 compatibility. */

export const ISO_4217 = new Set([
  "AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN",
  "BAM", "BBD", "BDT", "BGN", "BHD", "BIF", "BMD", "BND", "BOB", "BRL",
  "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY",
  "COP", "CRC", "CUP", "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP",
  "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD",
  "GNF", "GTQ", "GYD", "HKD", "HNL", "HRK", "HTG", "HUF", "IDR", "ILS",
  "INR", "IQD", "IRR", "ISK", "JMD", "JOD", "JPY", "KES", "KGS", "KHR",
  "KMF", "KPW", "KRW", "KWD", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD",
  "LSL", "LYD", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU",
  "MUR", "MVR", "MWK", "MXN", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK",
  "NPR", "NZD", "OMR", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "PYG",
  "QAR", "RON", "RSD", "RUB", "RWF", "SAR", "SBD", "SCR", "SDG", "SEK",
  "SGD", "SHP", "SLE", "SLL", "SOS", "SRD", "SSP", "STN", "SYP", "SZL",
  "THB", "TJS", "TMT", "TND", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH",
  "UGX", "USD", "UYU", "UZS", "VES", "VND", "VUV", "WST", "XAF", "XCD",
  "XOF", "XPF", "YER", "ZAR", "ZMW", "ZWG", "ZWL"
]);

export const ZERO_DP = new Set([
  "BIF", "CLP", "COP", "DJF", "GNF", "HUF", "IDR", "ISK", "JPY", "KMF",
  "KRW", "MGA", "PYG", "RWF", "TWD", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"
]);

export const THREE_DP = new Set([
  "BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"
]);

const ESC_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

export function esc(s) {
  if (s === null || s === undefined) return "";
  return String(s).replace(/[&<>"']/g, ch => ESC_MAP[ch]);
}

export function safeCurrency(raw) {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return ISO_4217.has(code) ? code : null;
}

const MONEY_FMT_CACHE = new Map();

function getMoneyFormatter(code, dp) {
  const key = `${code || "_"}:${dp}`;
  let fmt = MONEY_FMT_CACHE.get(key);
  if (fmt) return fmt;
  try {
    fmt = code
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: code,
          minimumFractionDigits: dp,
          maximumFractionDigits: dp
        })
      : new Intl.NumberFormat("en-US", {
          minimumFractionDigits: dp,
          maximumFractionDigits: dp
        });
  } catch {
    fmt = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: dp,
      maximumFractionDigits: dp
    });
  }
  MONEY_FMT_CACHE.set(key, fmt);
  return fmt;
}

export function fmtMoney(v, cur, exact = false) {
  const num = Number.isFinite(Number(v)) ? Number(v) : 0;
  const code = safeCurrency(cur);
  let dp;
  if (typeof exact === "number" && Number.isFinite(exact)) {
    dp = code && ZERO_DP.has(code) ? 0 : Math.max(0, Math.min(3, Math.round(exact)));
  } else if (exact) {
    dp = code && ZERO_DP.has(code) ? 0 : code && THREE_DP.has(code) ? 3 : 2;
  } else {
    dp = 0;
  }
  return getMoneyFormatter(code, dp).format(num);
}

const N0_FMT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const N1_FMT = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function n0(v) {
  const num = Number(v);
  return N0_FMT.format(Number.isFinite(num) ? Math.round(num) : 0);
}

export function n1(v) {
  const num = Number(v);
  return N1_FMT.format(Number.isFinite(num) ? Math.round(num * 10) / 10 : 0);
}

export function pct(v) {
  const num = Number(v);
  return `${Math.round((Number.isFinite(num) ? num : 0) * 100)}%`;
}

export function dur(m) {
  const total = Math.max(0, Math.round(Number(m) || 0));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const rem = total % 60;
  return rem ? `${h} h ${rem} min` : `${h} h`;
}

export function plural(n, one, many = `${one}s`) {
  return Math.abs(Number(n)) === 1 ? one : many;
}

const AN_SILENT_H_RE = /^(?:honest|hour|heir|honor|honour)/i;
const A_CONSONANT_U_RE = /^(?:uni(?![nmd])|use|user|usu|util|euro|one|once|u\.s\.|uk\b)/i;
const AN_ACRONYM_RE = /^(?:F|H|L|M|N|R|S|X)[A-Z0-9]{1,}$/;

export function withArticle(word) {
  const clean = String(word || "").trim().replace(/^["'(\s]+/, "");
  if (!clean) return "a";
  const firstToken = clean.split(/\s+/)[0];
  if (AN_SILENT_H_RE.test(firstToken)) return "an";
  if (A_CONSONANT_U_RE.test(firstToken)) return "a";
  if (AN_ACRONYM_RE.test(firstToken)) return "an";
  return /^[aeiou]/i.test(firstToken) ? "an" : "a";
}

export function cleanProduct(p) {
  if (!p || typeof p !== "string") return "Unknown";
  const raw = p.trim().replace(/\s+/g, " ");
  if (!raw) return "Unknown";
  const low = raw.toLowerCase();
  if (/^(?:unknown|none|n\/a|null|-|details|trip)$/.test(low)) return "Unknown";

  if (/priority/.test(low)) return "UberX Priority";
  if (/\b(?:black|lux|premier|exec|berline|limo)\b|uberblack|uberlux|uberexec/.test(low)) return "Black";
  if (/\b(?:xl|suv|van|wav|access)\b|uberxl|ubervan/.test(low)) return "UberXL";
  if (/comfort|\bmid-?tier\b/.test(low)) return "Comfort";
  if (/\b(?:green|electric|ev|hybrid|tesla)\b|ubergreen|ubertesla/.test(low)) return "Green";
  if (/select/.test(low)) return "Select";
  if (/\b(?:pool|share)\b|uberpool|express\s*pool/.test(low)) return "UberPool";
  if (/^uber\s*x\b|^x$|uberx|\b(?:saver|wait\s*&\s*save|low\s*cost|ubergo|uberpop|uberpet|standard|economy|uber\s*go|uber\s*pop|uber\s*pet|uber\s*teen|uber\s*taxi|taxi)\b|^uber$/.test(low)) {
    return "UberX";
  }
  if (/reserve/.test(low)) return "Comfort";
  if (/^\d+$/.test(low)) return "Unknown";
  return "Unknown";
}

const EXCLUDED_TERMINAL_RE = /\b(?:grand\s+central|ferry|bus|cruise|train|rail|metro|coach|marine|freight|cargo|port\s+authority|container|oil|gas|truck|river|water)\s+terminal\b/gi;
const AIRPORT_WORD_RE = /airport|aeroporto|aeroport|aeropuerto|flughafen|luchthaven|vliegveld|flygplats|مطار|空港|机场|공항|\b(?:heathrow|gatwick|stansted|luton|o'hare|ohare|midway|laguardia|newark\s+liberty|schiphol|charles\s+de\s+gaulle|orly|barajas|el\s+prat|fiumicino|malpensa|linate|changi|narita|haneda|incheon|suvarnabhumi|king\s+khalid|king\s+abdulaziz|queen\s+alia|hamad\s+international|zayed\s+international|ben\s+gurion|pearson|sea-tac|seatac|love\s+field|reagan\s+national|dulles|logan|sky\s+harbor|harry\s+reid|mccarran|tullamarine|kingsford\s+smith|o\.r\.\s*tambo|jomo\s+kenyatta|murtala\s+muhammed)\b/i;
const AIRPORT_INTL_RE = /\bintl\b(?!\s+(?:district|market|plaza|house|school|hotel|bank|center|centre))/i;
const AIRPORT_IATA_RE = /\b(?:DXB|DWC|AUH|SHJ|RUH|JED|DMM|MED|DOH|AMM|CAI|HRG|SSH|BAH|KWI|MCT|BEY|CMN|TUN|ALG|LHR|LGW|STN|LTN|LCY|MAN|EDI|BHX|DUB|CDG|ORY|NCE|LYS|FRA|MUC|BER|DUS|HAM|AMS|BRU|ZRH|GVA|VIE|MXP|LIN|FCO|VCE|MAD|BCN|LIS|OPO|ATH|IST|SAW|ESB|CPH|ARN|OSL|HEL|WAW|PRG|BUD|OTP|JFK|LGA|EWR|SFO|OAK|SJC|LAX|BUR|SNA|ONT|SAN|SEA|PDX|ORD|MDW|DFW|DAL|IAH|HOU|AUS|ATL|BOS|DCA|IAD|BWI|PHL|MIA|FLL|MCO|TPA|DEN|PHX|LAS|SLC|MSP|DTW|CLT|BNA|RDU|MSY|HNL|YYZ|YVR|YUL|YYC|MEX|CUN|GDL|GRU|GIG|BOG|LIM|SCL|EZE|PTY|SIN|KUL|BKK|DMK|HKG|TPE|HND|NRT|KIX|ICN|GMP|PEK|PKX|PVG|SHA|CAN|SZX|DEL|BOM|BLR|MAA|HYD|CCU|KHI|LHE|ISB|MNL|CGK|DPS|SGN|HAN|SYD|MEL|BNE|PER|AKL|JNB|CPT|DUR|NBO|MBA|LOS|ABV|ACC|ADD|DAR|EBB|KGL|TLV)\b/;

export function isAirport(text) {
  if (!text || typeof text !== "string") return false;
  if (AIRPORT_WORD_RE.test(text)) return true;
  if (AIRPORT_IATA_RE.test(text)) return true;
  if (AIRPORT_INTL_RE.test(text)) return true;
  const cleaned = text.replace(EXCLUDED_TERMINAL_RE, " ");
  return /\bterminal\b/i.test(cleaned);
}

const RAW_COORDS_RE = /^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/;
const LEADING_UNIT_RE = /^(?:(?:apt|apartment|unit|suite|ste|flat|lot|no\.?)\s*[A-Za-z0-9-]+\s*,\s*|#[A-Za-z0-9-]+\s+)/i;
const LEADING_HOUSE_NUM_RE = /^(\d+(?:-\d+)?[A-Za-z]?)\s+(?=\S)/;
const ORDINAL_RE = /^\d+(?:st|nd|rd|th)$/i;
const TRAILING_UNIT_RE = /(?:,?\s+(?:apt|apartment|suite|ste|unit|flat|floor|fl)\.?|#)\s*[A-Za-z0-9-]+$/i;
const EURO_STREET_NUM_RE = /^(.+\b(?:str\.?|stra(?:ss|ß)e|allee|weg|platz|calle|avda\.?|avenida|via|viale|corso|piazza|rue|boulevard|blvd|avenue|straat|laan))\s+\d+(?:-\d+)?[a-z]?$/i;

export function stripStreetNumber(addr) {
  if (!addr || typeof addr !== "string") return "Unknown";
  let s = addr.trim().replace(/\s+/g, " ");
  if (!s || /^unknown$/i.test(s)) return "Unknown";
  if (RAW_COORDS_RE.test(s)) return "Pinned spot";

  let next = s.replace(LEADING_UNIT_RE, "").trim();
  const m = LEADING_HOUSE_NUM_RE.exec(next);
  if (m && !ORDINAL_RE.test(m[1])) {
    const rest = next.slice(m[0].length).trim();
    if (rest.length >= 2) next = rest;
  }

  const euro = EURO_STREET_NUM_RE.exec(next);
  if (euro && euro[1].trim().length >= 3) {
    next = euro[1].trim();
  }

  const withoutUnit = next.replace(TRAILING_UNIT_RE, "").trim();
  if (withoutUnit.length >= 2) next = withoutUnit;

  return next || s;
}

export function addrParts(addr) {
  if (!addr || typeof addr !== "string") return [];
  return addr
    .split(/,| - | \u2013 | \u2014 /)
    .map(x => x.trim())
    .filter(Boolean);
}

export function placeOf(addr) {
  if (!addr || typeof addr !== "string") return "Unknown";
  const parts = addrParts(addr);
  return parts.length ? parts[0] : "Unknown";
}

const TRAILING_ENTRANCE_RE = /(?:\s*[-,/(]\s*|\s+)(?:(?:main|north|south|east|west|front|side|rear|vip|valet|metro|mall|hotel|tower|gate|lobby)\s+entrance|entrance(?:\s+[A-Z0-9]+)?|pick-?up\s+(?:zone|point|area|lobby|curb)|drop-?off\s+(?:zone|point|area)|rideshare\s+pick-?up|uber\s+pick-?up|loading\s+zone|waiting\s+area|curbside|fountain\s+views|fashion\s+avenue|cinema\s+parking|valet\s+parking|parking\s+garage|departures\s+level|arrivals\s+level)\)?$/i;

export function canonicalPlace(label) {
  if (!label || typeof label !== "string") return "Unknown";
  const orig = label.trim().replace(/\s+/g, " ");
  if (!orig || /^unknown$/i.test(orig)) return "Unknown";

  let s = orig;
  if (/^the\s+/i.test(s) && s.length > 6) {
    const rest = s.slice(4).trim();
    if (rest.length >= 3) {
      s = /^[A-Z]/.test(orig) ? rest[0].toUpperCase() + rest.slice(1) : rest;
    }
  }

  for (let i = 0; i < 2; i++) {
    const stripped = s.replace(TRAILING_ENTRANCE_RE, "").replace(/[-,/\s]+$/, "").trim();
    if (stripped.length >= 3 && stripped !== s) {
      s = stripped;
    } else {
      break;
    }
  }

  return s || orig;
}

const COUNTRY_RE = /^(?:USA|US|U\.S\.A?\.|United States(?: of America)?|UK|U\.K\.|United Kingdom|Great Britain|England|Scotland|Wales|UAE|U\.A\.E\.|United Arab Emirates|Saudi Arabia|Kingdom of Saudi Arabia|KSA|Jordan|Egypt|Qatar|Kuwait|Bahrain|Oman|Lebanon|Morocco|Tunisia|Algeria|Iraq|France|Germany|Deutschland|Italy|Italia|Spain|Espa(?:ñ|n)a|Netherlands|Nederland|The Netherlands|Switzerland|Schweiz|Suisse|Belgium|Belgi(?:ë|e)|Belgique|Austria|(?:Ö|O)sterreich|Sweden|Sverige|Norway|Norge|Denmark|Danmark|Finland|Poland|Polska|Ireland|Portugal|Greece|Turkey|T(?:ü|u)rkiye|Czechia|Czech Republic|Hungary|Romania|Canada|Mexico|M(?:é|e)xico|Brazil|Brasil|Argentina|Chile|Colombia|Peru|Per(?:ú|u)|Ecuador|Uruguay|Panama|Costa Rica|Australia|New Zealand|Japan|Singapore|India|South Korea|Republic of Korea|China|Hong Kong|Taiwan|Thailand|Indonesia|Malaysia|Philippines|Vietnam|Pakistan|Bangladesh|South Africa|Kenya|Nigeria|Ghana|Ethiopia|Tanzania|Uganda|Rwanda|Israel|United Arab Emirates)$/i;

const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;
const CA_POSTCODE_RE = /\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/gi;
const REGION_CODE_RE = /^(?:NSW|VIC|QLD|TAS|ACT|WA|SA|NT|AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WV|WI|WY|DC|ON|QC|BC|AB|MB|SK|NS|NB|NL|PE|SP|RJ|MG|RS|PR|BA|DF|RM|TO|NA|FI|VE|BO|GE|CDMX)$/;

export function cityOf(addr) {
  if (!addr || typeof addr !== "string") return "Unknown";
  const trimmed = addr.trim();
  if (!trimmed || /^\d+$/.test(trimmed) || RAW_COORDS_RE.test(trimmed)) return "Unknown";

  const p = addrParts(trimmed);
  if (p.length < 2) return "Unknown";

  if (p.length >= 3 && COUNTRY_RE.test(p[p.length - 1])) {
    p.pop();
  }
  while (p.length >= 3 && /^[\d\s-]+$/.test(p[p.length - 1])) {
    p.pop();
  }

  for (let i = p.length - 1; i >= 1; i--) {
    let seg = p[i]
      .replace(UK_POSTCODE_RE, " ")
      .replace(CA_POSTCODE_RE, " ");

    const tokens = seg.split(/\s+/).filter(w => w && !/\d/.test(w));
    if (!tokens.length) continue;

    if (tokens.length === 1 && REGION_CODE_RE.test(tokens[0])) continue;
    if (tokens.length >= 2 && REGION_CODE_RE.test(tokens[tokens.length - 1])) {
      tokens.pop();
    }

    const bare = tokens.join(" ").trim();
    if (!bare || /^[A-Z]{2}$/.test(bare) || COUNTRY_RE.test(bare)) continue;
    return bare;
  }

  return "Unknown";
}

const CITY_IATA = Object.freeze({
  "seattle": "SEA",
  "bellevue": "SEA",
  "new york": "NYC",
  "new york city": "NYC",
  "manhattan": "NYC",
  "brooklyn": "NYC",
  "queens": "NYC",
  "los angeles": "LAX",
  "santa monica": "LAX",
  "beverly hills": "LAX",
  "san francisco": "SFO",
  "oakland": "OAK",
  "berkeley": "OAK",
  "san jose": "SJC",
  "palo alto": "SJC",
  "mountain view": "SJC",
  "sunnyvale": "SJC",
  "chicago": "CHI",
  "austin": "AUS",
  "boston": "BOS",
  "cambridge": "BOS",
  "washington": "WAS",
  "washington dc": "WAS",
  "miami": "MIA",
  "fort lauderdale": "FLL",
  "dallas": "DFW",
  "fort worth": "DFW",
  "houston": "HOU",
  "atlanta": "ATL",
  "denver": "DEN",
  "phoenix": "PHX",
  "scottsdale": "PHX",
  "las vegas": "LAS",
  "san diego": "SAN",
  "portland": "PDX",
  "philadelphia": "PHL",
  "minneapolis": "MSP",
  "detroit": "DTT",
  "nashville": "BNA",
  "new orleans": "MSY",
  "orlando": "MCO",
  "tampa": "TPA",
  "charlotte": "CLT",
  "salt lake city": "SLC",
  "honolulu": "HNL",
  "toronto": "YTO",
  "vancouver": "YVR",
  "montreal": "YMQ",
  "calgary": "YYC",
  "ottawa": "YOW",
  "dubai": "DXB",
  "abu dhabi": "AUH",
  "sharjah": "SHJ",
  "riyadh": "RUH",
  "jeddah": "JED",
  "dammam": "DMM",
  "doha": "DOH",
  "amman": "AMM",
  "cairo": "CAI",
  "giza": "CAI",
  "alexandria": "ALY",
  "kuwait": "KWI",
  "kuwait city": "KWI",
  "manama": "BAH",
  "muscat": "MCT",
  "beirut": "BEY",
  "casablanca": "CAS",
  "marrakech": "RAK",
  "rabat": "RBA",
  "tunis": "TUN",
  "algiers": "ALG",
  "tel aviv": "TLV",
  "jerusalem": "JRS",
  "london": "LDN",
  "hounslow": "LDN",
  "manchester": "MAN",
  "edinburgh": "EDI",
  "birmingham": "BHX",
  "dublin": "DUB",
  "paris": "PAR",
  "lyon": "LYS",
  "marseille": "MRS",
  "nice": "NCE",
  "berlin": "BER",
  "munich": "MUC",
  "munchen": "MUC",
  "frankfurt": "FRA",
  "hamburg": "HAM",
  "dusseldorf": "DUS",
  "cologne": "CGN",
  "amsterdam": "AMS",
  "rotterdam": "RTM",
  "brussels": "BRU",
  "bruxelles": "BRU",
  "zurich": "ZRH",
  "geneva": "GVA",
  "geneve": "GVA",
  "vienna": "VIE",
  "wien": "VIE",
  "milan": "MIL",
  "milano": "MIL",
  "rome": "ROM",
  "roma": "ROM",
  "venice": "VCE",
  "venezia": "VCE",
  "florence": "FLR",
  "firenze": "FLR",
  "madrid": "MAD",
  "barcelona": "BCN",
  "lisbon": "LIS",
  "lisboa": "LIS",
  "porto": "OPO",
  "athens": "ATH",
  "athens gr": "ATH",
  "lausanne": "GVA",
  "orange county": "SNA",
  "rhode island": "PVD",
  "johannesburg and pretoria": "JNB",
  "istanbul": "IST",
  "ankara": "ANK",
  "stockholm": "STO",
  "oslo": "OSL",
  "copenhagen": "CPH",
  "helsinki": "HEL",
  "warsaw": "WAW",
  "prague": "PRG",
  "praha": "PRG",
  "budapest": "BUD",
  "bucharest": "BUH",
  "nairobi": "NBO",
  "mombasa": "MBA",
  "johannesburg": "JNB",
  "pretoria": "PRY",
  "cape town": "CPT",
  "durban": "DUR",
  "lagos": "LOS",
  "abuja": "ABV",
  "accra": "ACC",
  "addis ababa": "ADD",
  "dar es salaam": "DAR",
  "kampala": "KLA",
  "kigali": "KGL",
  "tokyo": "TYO",
  "osaka": "OSA",
  "kyoto": "UKY",
  "seoul": "SEL",
  "singapore": "SIN",
  "hong kong": "HKG",
  "taipei": "TPE",
  "beijing": "BJS",
  "shanghai": "SHA",
  "shenzhen": "SZX",
  "guangzhou": "CAN",
  "bangkok": "BKK",
  "kuala lumpur": "KUL",
  "jakarta": "JKT",
  "denpasar": "DPS",
  "bali": "DPS",
  "manila": "MNL",
  "ho chi minh city": "SGN",
  "hanoi": "HAN",
  "delhi": "DEL",
  "new delhi": "DEL",
  "mumbai": "BOM",
  "bengaluru": "BLR",
  "bangalore": "BLR",
  "hyderabad": "HYD",
  "chennai": "MAA",
  "kolkata": "CCU",
  "karachi": "KHI",
  "lahore": "LHE",
  "islamabad": "ISB",
  "sydney": "SYD",
  "melbourne": "MEL",
  "brisbane": "BNE",
  "perth": "PER",
  "auckland": "AKL",
  "mexico city": "MEX",
  "ciudad de mexico": "MEX",
  "guadalajara": "GDL",
  "monterrey": "MTY",
  "cancun": "CUN",
  "sao paulo": "SAO",
  "rio de janeiro": "RIO",
  "brasilia": "BSB",
  "buenos aires": "BUE",
  "santiago": "SCL",
  "bogota": "BOG",
  "medellin": "MDE",
  "lima": "LIM",
  "panama city": "PTY"
});

export function cityToIata(city) {
  if (!city || typeof city !== "string") return "UNK";
  const norm = city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm || norm === "unknown") return "UNK";
  if (CITY_IATA[norm]) return CITY_IATA[norm];
  const letters = norm.replace(/\s+/g, "").toUpperCase();
  return (letters + "XXX").slice(0, 3);
}

const EARTH_RADIUS_MI = 3958.7613;

export function havMiles(a, b) {
  if (!a || !b) return 0;
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) {
    return 0;
  }
  const lat1 = Math.max(-90, Math.min(90, a.lat));
  const lat2 = Math.max(-90, Math.min(90, b.lat));
  const lng1 = Math.max(-180, Math.min(180, a.lng));
  const lng2 = Math.max(-180, Math.min(180, b.lng));

  const toRad = x => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = Math.min(
    1,
    Math.max(0, sinLat * sinLat + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLng * sinLng)
  );
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.sqrt(h));
}
