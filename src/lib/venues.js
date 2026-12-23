// Venue resolution: map the free-text venue string Google Scholar prints for a
// paper to its CCF tier and CORE rank.
//
// Design rules, in order of importance:
//   1. Precision over recall. A missing badge is better than a wrong one, so there
//      is NO substring fallback: a venue is matched only by (a) its canonical full
//      name or a curated alias, (b) a strong acronym signal, or (c) an unambiguous
//      prefix when Scholar truncated the name with "…". Ambiguity => no badge.
//   2. Conferences and journals are indexed separately, and the string's own
//      wording (proceedings/conference vs journal/transactions) decides which
//      index is consulted — "Machine learning, 555-610" is the journal, not ICML.
//   3. Every result says which rule matched, so the UI can show its provenance.
//
// Pure functions, no DOM / chrome.* (runs in the content script and under node).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.RolesRanks = root.RolesRanks || {}).venues = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------------------------------------------------------------- text utils

  const SPECIAL = { "ł": "l", "ø": "o", "đ": "d", "ß": "ss", "æ": "ae", "œ": "oe" };
  const foldSeen = new Map();          // (the same names and lines are folded again and again: each answer is kept)
  function fold(s) {
    const str = String(s == null ? "" : s);
    let r = foldSeen.get(str);
    if (r === undefined) {
      r = /[^\x00-\x7f]/.test(str) ? str.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[łøđßæœ]/gi, (c) => SPECIAL[c.toLowerCase()]) : str;          // (plain ASCII has nothing to fold)
      if (foldSeen.size > 20000) foldSeen.clear();
      foldSeen.set(str, r);
    }
    return r;
  }

  const STOP = new Set(["the", "of", "on", "in", "for", "and", "a", "an", "at", "to", "with", "by"]);
  // Words that say "this is a conference-like event" but are not part of its identity.
  const BOILER = new Set([
    "proceedings", "proceeding", "proc", "conference", "conferences", "conf", "symposium",
    "symposia", "symp", "workshop", "workshops", "meeting", "meetings", "congress",
    "colloquium", "annual", "international", "intl", "int", "joint", "edition",
    "volume", "vol", "part", "track", "session", "sessions", "ann", "annu", "biennial", "triennial",
    // (typos of "proceedings" that Scholar prints: "Procedings of the British Machine Vision Conference 2015", "Proceesings of the 9th Biennial Conference …")
    "procedings", "proceesings", "proceeedings", "proccedings", "proceedigs"
  ]);
  // Organisations that co-sponsor many events; never an identity on their own.
  const ORG = new Set(["ieee", "acm", "cvf", "cfv", "usenix", "ifip", "siam", "ieeeacm", "acmieee", "springer", "elsevier", "iapr", "wic", "edac", "esda", "eai", "sigchi",
    // ACM's special interest groups that sponsor many events and are the name of none ("ACM SIGPLAN International Conference on
    // Functional Programming" is "International Conference on Functional Programming" without them)
    "sigplan", "sigsoft", "sigact", "sigops", "sigarch", "sigsac", "sigda", "sigbed", "sigsim", "sigevo"]);
  const ORDINAL_WORDS = new Set([
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
    "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
    "eighteenth", "nineteenth", "twentieth", "thirtieth", "fortieth", "fiftieth", "twenty",
    "thirty", "forty", "fifty", "sixty"
  ]);
  // ISO-4 style abbreviations Scholar sometimes prints ("Commun. Acm", "IEEE Trans. …").
  const ISO = { trans: "transactions", transaction: "transactions", commun: "communications", lett: "letters", jour: "journal", j: "journal" };
  // British and American spellings are one word in a whole name ("Conceptual Modelling" is CORE's ER, "Conceptual Modeling" CCF's; VISSOFT's "Visualisation"): names are also indexed
  // and looked up in the American form. The start of a cut name keeps the spelling it has (the cut "Information Visualization Theory and …" is not CORE's "Visualisation Theory and Practice").
  const US = { modelling: "modeling", modelled: "modeled", labelling: "labeling", centre: "center", centres: "centers", behaviour: "behavior", behaviours: "behaviors", analyse: "analyze", analysed: "analyzed", catalogue: "catalog", defence: "defense" };
  const us = (t) => US[t] || t.replace(/isation(s?)$/, "ization$1");
  const TYPE_WORDS = ["symposium", "conference", "workshop", "meeting"];
  const EVENT_WORD = /\b(?:symposi(?:um|a)|conference|workshop|meeting|congress|colloquium|proc(?:eedings)?)\b/i;

  const noiseSeen = new Map();          // (a word's answer, kept: the same few thousand words are asked about again and again)
  const isNoiseToken = (t) => {
    let v = noiseSeen.get(t);
    if (v === undefined) {
      v = /^\d+$/.test(t) || /^\d+(st|nd|rd|th)$/.test(t) || ORDINAL_WORDS.has(t) || (t.length === 1 && t !== "a") ||
        /^(?:twenty|thirty|forty|fifty|sixty)(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)$/.test(t);          // ("TwentySecond": the IJCAI Organization's proceedings write the hyphen out)
      if (noiseSeen.size > 50000) noiseSeen.clear();
      noiseSeen.set(t, v);
    }
    return v;
  };
  // Authors often drop the "h" of an ordinal: "The Thirty-eight Conference on Neural Information Processing
  // Systems" (NeurIPS 2024 was the thirty-eighth). After a tens word, "eight" / "nine" / "nineth" is that ordinal.
  const TENS = new Set(["twenty", "thirty", "forty", "fifty", "sixty"]);
  const ORDINAL_TYPOS = new Set(["eight", "nine", "nineth"]);
  // ... and "41 st International Conference": the suffix of a numeral that was typed apart
  const ORDINAL_SUFFIX = new Set(["st", "nd", "rd", "th"]);
  const dropOrdinalTypos = (tokens) => tokens.filter((t, i) => !(ORDINAL_TYPOS.has(t) && TENS.has(tokens[i - 1])) && !(ORDINAL_SUFFIX.has(t) && /^\d+$/.test(tokens[i - 1] || "")));

  // Squash to a key where "S&P" and "SP" collide on purpose and spacing is irrelevant.
  const squash = (s) => fold(s).toLowerCase().replace(/[^a-z0-9]+/g, "");
  // "nsdi11" -> "nsdi", "sp05" -> "sp"; leaves "3dv" and "p2p" alone.
  // (a number glued to an acronym is an edition or a year: "FM8501: A Verified Microprocessor" is a book on a processor, not the conference FM)
  const stripDigits = (k) => (/^[a-z0-9]*[a-z](?:\d{1,3}|(?:19|20)\d{2})$/.test(k) ? k.replace(/\d+$/, "") : k);
  // A name as it is spelled, less what no venue's name rests on: years, ordinals, "Proceedings of the", "annual", the little words and what is in parentheses. Unlike the canonical
  // tokens it keeps "international", "ACM" and the event word: "Conference on Supercomputing" and "International Conference on Supercomputing" boil down to one key, not to one name.
  const literalKey = (text) => fold(text).toLowerCase().replace(/\([^()]*\)/g, " ").split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t) && !/^(?:proc(?:eedings?)?|ann(?:ual|u)?|biennial|triennial)$/.test(t) && !isNoiseToken(t)).join(" ");
  const uniq = (list) => Array.from(new Set(list));
  // one acronym is the other, begins or ends with it, or is it with a letter lost, added, changed or out of its place ("ASPEC" for APSEC, "MEMCODE" for MEMOCODE)
  const slipOf = (a, b) => {
    if (!a || !b) return false;
    const [s, l] = a.length < b.length ? [a, b] : [b, a];
    if (a === b || (s.length > 2 && (l.startsWith(s) || l.endsWith(s))) || (a.length > 3 && [...a].sort().join("") === [...b].sort().join(""))) return true;
    if (s.length < 5 || l.length - s.length > 1) return false;          // (not below five letters: ICCI is not ICOCI)
    let i = 0, j = 0;
    while (i < s.length && s[i] === l[i]) i++;
    while (j < s.length - i && s[s.length - 1 - j] === l[l.length - 1 - j]) j++;
    return l.length - i - j <= 1;
  };

  // Canonical token list of a venue name. `mode`:
  //   "full"  — keeps organisation words (IEEE/ACM/…),
  //   "noOrg" — drops them,
  //   "noAcr" — also drops all-caps tokens listed in `known` (acronyms of real venues,
  //             the "2020 CHI Conference on Human Factors…" case).
  // The lower-case words of a text, before any mode's filter: what canonTokens and canonTokensKeepStops share. Kept per text — the same names and lines are read in
  // several modes, and the index of some 3,000 names is built on every profile page. (Never handed out as such: each caller gets a filtered copy.)
  const baseSeen = new Map();
  function baseTokens(s) {
    let t = baseSeen.get(s);
    if (!t) {
      t = dropOrdinalTypos(fold(s).replace(/&/g, " and ").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean)).map((w) => ISO[w] || w);
      if (baseSeen.size > 20000) baseSeen.clear();
      baseSeen.set(s, t);
    }
    return t;
  }
  // (behind an event word and a connective an acronym is the subject's, not the venue's: "International Conference on AI and Software Engineering" is not the one on Software Engineering)
  const OF_SUBJECT = /\b(?:conference|conf|symposium|workshop|congress|colloquium|meeting|forum|summit|journal|transactions)\b.*\b(?:on|in|of|for|and|with)\s+$/i;
  function canonTokens(s, mode, known) {
    let base;
    if (mode === "noAcr" && known) {
      // (an acronym with its year jammed on — "TCC2020 International Colloquium on Automata, Languages, and Programming" — is the acronym as well)
      base = baseTokens(fold(s).replace(/&/g, " and ").replace(/\b[A-Z][A-Z0-9]{1,9}\b/g, (m, at, all) => ((known.has(m.toLowerCase()) || known.has(m.toLowerCase().replace(/(?:19|20)\d{2}$|\d{2}$/, ""))) && !OF_SUBJECT.test(all.slice(0, at)) ? " " : m)));
    } else base = baseTokens(s);
    const out = base.filter((t) => !STOP.has(t) && !BOILER.has(t) && !isNoiseToken(t) && !(mode !== "full" && ORG.has(t)));
    // an organisation named twice is named once ("2015 IEEE/ACM 37th IEEE International Conference on Software Engineering")
    return mode === "full" ? out.filter((t, i) => !ORG.has(t) || out.indexOf(t) === i) : out;
  }

  // Like canonTokens but keeps connectives ("in", "and", "of"): used where the exact
  // connective after a truncated prefix matters ("Information processing in …").
  function canonTokensKeepStops(s, mode) {
    return baseTokens(s).filter((t) => !BOILER.has(t) && !isNoiseToken(t) && !(mode !== "full" && ORG.has(t)));
  }

  // The words of a name in their order with everything that varies from edition to edition taken out (proceedings, the,
  // annual, ordinals, years, organisations) but the event words and connectives kept: "annual international symposium on
  // computer" → [international symposium on computer]. Lets a lone common content word ("… symposium on computer …") borrow
  // its meaning from the words in front of it.
  const SEQ_DROP = new Set(["the", "proceedings", "proceeding", "proc", "annual", "ann"]);
  function rawSeq(s) {
    return fold(s).replace(/&/g, " and ").toLowerCase().replace(/\b(?:proceedings?|proc)\b\.?\s*(?:of\b)?/g, " ").split(/[^a-z0-9]+/)
      .filter((w) => w && !SEQ_DROP.has(w) && !isNoiseToken(w) && !ORG.has(w)).map((w) => ISO[w] || w);
  }

  // The key of a curated start (aliases.js `starts`): the event words in order, whether the start says "annual" (rawSeq drops the word;
  // RECOMB's "Annual International Conference on Computational …" is not COLING's "International Conference on Computational …"), and
  // the sponsors it names (the IEEE's "International Conference on Computational …" is not COLING either; rawSeq drops them too).
  const startKey = (text) => rawSeq(text).join(" ") + (/\bannual\b/i.test(text) ? "|annual" : "") +
    fold(text).toLowerCase().split(/[^a-z0-9]+/).filter((t) => ORG.has(t) && t !== "springer" && t !== "elsevier").sort().map((t) => "|" + t).join("");

  // -------------------------------------------------------------- input cleanup

  // what stands in the parenthesis after a volume as its issue: "(3)", "(1-3)", "(SI)", "(S1)", "(Suppl 1)", "(Nov)" — not a note ("(Best Paper Award)", "(Oral)") and not a year
  const ISSUE_BODY = "(?:\\d{1,3}(?:\\s*[-–/]\\s*\\d{1,3})?(?:(?!(?:st|nd|rd|th)\\b)[A-Za-z]{1,3}\\d{0,2})?|[A-Za-z]{1,3}\\d{0,2}|suppl(?:ement)?[\\s_.]*[^)]{0,6}|pt\\.?\\s*[A-Za-z\\d]+|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?)";
  const ISSUE_ONLY = new RegExp("^\\s*(?:" + ISSUE_BODY + "|(?!(?:19|20)\\d{2}\\b)\\d{4})\\s*$", "i");          // (Nature's issues have four digits: "521 (7553)")
  const ISSUE_AFTER = new RegExp("^\\d{1,3}\\s*\\(\\s*" + ISSUE_BODY + "\\s*\\)", "i");

  // (the whole word: "Marketing" and "Decision" are not months — "Journal of Marketing" was read as "Journal of" and then as the Journal of the ACM)
  const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  const PAGES = "(?:\\d+\\s*pp\\.?|[A-Za-z]{0,3}\\d+[A-Za-z]{0,3}|[a-z]{2,6}\\d{3,7}|(?:i{2,3}|iv|vi{0,3}|ix|xi{0,3}|xiv|xv|xvi{0,3}|xix|xx|xxi{0,3}))(?:\\s*[-–−]+\\s*(?:[A-Za-z]{0,3}\\d+[A-Za-z]{0,3}|es))?";          // (also IEEE Xplore's "4 pp.", the article numbers of Oxford's journals — "btac817", "bbab315" — and the Roman page numbers of the front matter: "vi")

  // NeurIPS's "Datasets and Benchmarks Track" papers are NeurIPS papers: the phrase (and its "(Round 2)", "Track on …",
  // "Datasets; Benchmarks" spellings) is not part of the venue's identity, so it is dropped before matching. Whether the
  // raw string names a workshop is judged on the raw string, so "… Workshop on Datasets and Benchmarks" stays unbadged.
  const DB_PHRASE = "(?:track\\s+on\\s+)?(?:datasets?\\s*(?:and|&|;)\\s*benchmarks?|d\\s?&\\s?b)(?:\\s+track)?(?:\\s*[(,]?\\s*round\\s*\\d\\s*\\)?)?";
  const DB_PAREN = new RegExp("\\(\\s*" + DB_PHRASE + "\\s*\\)", "gi");
  const DB_TAIL = new RegExp("[\\s,;:–-]*\\b" + DB_PHRASE + "(?=\\s*(?:[,;:.)]|$|\\d))", "gi");

  // The number an ordinal names: "14th", "Fourteenth", "Twenty-first" → 14, 14, 21; null for none (an edition read after a volume's number, in prepare())
  const ORDINAL_UNITS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
    fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50 };
  const ORDINAL_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
  function ordinalIn(text) {
    const m = /\b(\d{1,3})(?:st|nd|rd|th)\b|\b(?:(twenty|thirty|forty|fifty|sixty)[\s-]?)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth)\b/i.exec(text);
    if (!m) return null;
    return m[1] ? +m[1] : (m[2] ? ORDINAL_TENS[m[2].toLowerCase()] : 0) + ORDINAL_UNITS[m[3].toLowerCase()];
  }

  // Reduce a raw Scholar venue field to
  //   { name, plain, withParens, truncated, hasVolume, hasIssue, viaSeries }          (hasIssue: "12 (3)" — a journal's volume and issue; viaSeries: the string was a volume's title in a publisher's series)
  // name       the venue words with volume/pages/year tails removed (parentheses kept)
  // plain      name with parenthetical content removed (used for name matching)
  // withParens name before tail removal, parentheses kept (used for acronym extraction)
  // "International Conference on Machine Learning, Lille, France", "European Conference on Computer Vision, Munich, Germany, September 2018": where an event was held. Only up to a country
  // (or a state of the USA) of this list: words after a comma go on with the subject otherwise ("International Conference on Computer Vision, Image and Deep Learning"). Not Las Vegas: the WorldComp events are held there every year under bare
  // names ("International Conference on Data Mining", DMIN)
  const COUNTRY = "USA|U\\.S\\.A\\.?|United States(?: of America)?|UK|U\\.K\\.|United Kingdom|England|Scotland|Wales|Ireland|France|Germany|Italy|Spain|Portugal|Greece|Austria|Switzerland|Belgium|(?:The )?Netherlands|Luxembourg|Denmark|Sweden|Norway|Finland|Iceland|Poland|Czech Republic|Czechia|Slovakia|Slovenia|Hungary|Romania|Bulgaria|Croatia|Serbia|Estonia|Latvia|Lithuania|Ukraine|Russia|Turkey|Cyprus|Malta|Israel|Egypt|Morocco|Tunisia|South Africa|Kenya|Rwanda|Ethiopia|Qatar|UAE|U\\.A\\.E\\.|United Arab Emirates|Saudi Arabia|India|Sri Lanka|Nepal|Bangladesh|Pakistan|China|P\\.? ?R\\.? ?China|Hong Kong|Macau|Macao|Taiwan|Japan|Korea|South Korea|Republic of Korea|Singapore|Malaysia|Thailand|Vietnam|Viet Nam|Indonesia|(?:The )?Philippines|Australia|New Zealand|Canada|Mexico|Puerto Rico|Dominican Republic|Colombia|Ecuador|Peru|Chile|Argentina|Uruguay|Brazil|Alabama|Alaska|Arizona|California|Colorado|Connecticut|Florida|Georgia|Hawaii|Illinois|Indiana|Louisiana|Maryland|Massachusetts|Michigan|Minnesota|Nevada|New Jersey|New Mexico|New York|North Carolina|Ohio|Oregon|Pennsylvania|Tennessee|Texas|Utah|Virginia|Washington|Wisconsin|British Columbia|Ontario|Quebec";
  // (a city: one to four words without digits or double capitals, none of them a subject's: "Computer Vision, Deep Learning, China" has no city)
  const CITY = "(?![^,]*\\b(?:Learning|Process(?:ing|es)|Comput(?:ing|ers?)|Systems?|Security|Networks?|Networking|Vision|Engineering|Technolog(?:y|ies)|Sciences?|Applications?|Robotics|Automation|Control|Communications?|Recognition|Intelligence|Data|Graphics|Management|Education|Analy(?:sis|tics)|Mining|Software|Imaging|Multimedia|Electronics|Informatics|Information|Modell?ing|Simulation|Design|Theory|Methods)\\b)[A-Z][^\\s,A-Z0-9]+(?:-[A-Z][^\\s,A-Z0-9]+)*(?: (?:de|del|da|do|la|los|of|the|[A-Z][^\\s,A-Z0-9]+)){0,3}";
  const PLACE_TAIL = new RegExp(`^(.*\\b(?:Conference|Symposium|Workshop|Congress)\\b[^,…]*(?:,[^,…]*)*?),\\s*(?!Las Vegas)(?:${CITY},\\s*(?:[A-Z]{2,3},\\s*)?)?(?:${COUNTRY})\\b\\.?(?=$|[,.;(])(?![^]*\\b(?:Conference|Symposium|Workshop|Congress|Proceedings of|Companion|Track)\\b)(?![^]*\\b(?!PMLR|JMLR|LNCS)[A-Z]{2,}[A-Za-z]*[ '’-]*\\d)[^…]*$`);
  // what may follow an event's whole name after a comma: the place or the date. Anything else goes on with the name
  const PLACE_OR_DATE = new RegExp(`^,\\s+(?:(?:${CITY},\\s*(?:[A-Z]{2,3},\\s*)?)?(?:${COUNTRY})\\b|${MONTH}\\.? \\d|(?:19|20)\\d{2}\\b)`);
  const SIGGRAPH_NOTE = new RegExp(`^${CITY},\\s*(?:[A-Z]{2}\\b|${COUNTRY})`);          // (where a year's SIGGRAPH was)
  function prepare(raw) {
    // (whitespace is collapsed first: a long run of spaces in front of a pattern would otherwise make the scan quadratic; and a venue is not longer than a thousand characters
    // — a longer text is cut, for the same reason: a run of commas in front of a pattern costs time in proportion to the square of its length)
    let s = fold(String(raw == null ? "" : raw).slice(0, 1000)).replace(/\s+/g, " ").trim().replace(/^((?:19|20)\d{2})(?=(?:IEEE|ACM)\b)/, "$1 ").replace(/\b(of|the)(\d{1,3}(?:st|nd|rd|th))\b/gi, "$1 $2").replace(DB_PAREN, " ").replace(DB_TAIL, " ").replace(/[\s,;:–-]*\bgeneral track\b/gi, " ").replace(/\s+/g, " ").trim();
    // "[arXiv preprint arXiv:2305.1]" / "(arXiv:…)" annotations some owners append
    s = s.replace(/\[[^\]]*\]?/g, " ").replace(/\((?:[^()]*arxiv[^()]*)\)?/gi, " ");
    let truncated = /…|\.{3}/.test(s);
    if (truncated) s = s.split(/…|\.{3}/)[0];
    s = s.replace(/\s+/g, " ").trim();
    s = s.replace(/^(?:Conference record of (?:the )?|Digest of papers\.? (?=\S))/i, "Proceedings of the ").replace(/\b(Conference|Symposium|Workshop) on(?=[A-Z][a-z])/, "$1 on ").replace(/\s+(?:on )?CD-?ROM$/i, "").replace(/\b(Conference|Symposium) Record(?=\.? *$|[.,] |\s*\()/i, "$1").replace(PLACE_TAIL, "$1");
    // "Proceedings of the... International Conference on Machine Learning. International Conference on Machine Learning 97": PubMed's titles name the conference a second time
    for (const m of CONF_SIGNAL.test(s) ? [...s.matchAll(/\.\s+|\//g)].slice(0, 6) : []) {
      const [first, again] = [s.slice(0, m.index), s.slice(m.index + m[0].length)].map((x) => canonTokens(x.replace(/\s+\d[\d\s(),–-]*$/, ""), "noOrg").join(" "));
      if (again && CONF_SIGNAL.test(s.slice(m.index)) && (first === again || (again.includes(" ") && first.endsWith(` ${again}`) && /^[A-Z][A-Za-z]{1,9}: /.test(s) && !first.slice(0, -again.length - 1).includes(" ")))) { s = first === again ? s.slice(0, m.index) : s.slice(m.index + m[0].length); break; }
    }
    // "2013 IEEE RO-MAN", "Proceedings of 2013 ASP-DAC": a year in front of nothing but an acronym is the year behind it ("RO-MAN 2013"), the form every rule below knows
    s = s.replace(/^((?:Proceedings|Proc\.?)(?: of)?(?: the)? )?((?:19|20)\d{2}) ((?:(?:IEEE|ACM|IFIP|AAAI|USENIX|IAPR|EAI|IEEE\/ACM|ACM\/IEEE|IEEE\/CVF|IEEE\/RSJ|IEEE\/IFIP) )*)((?=[a-z]*[A-Z][A-Za-z0-9+/-]*[A-Z])[A-Za-z][A-Za-z0-9]*(?:[-/+][A-Za-z0-9]+)*)(?=$|\s*[,(]| Conference$)/, (m, of = "", year, org, name) => (NO_ACRONYM.test(name) || ORG.has(name.toLowerCase().replace(/\W/g, "")) ? m : `${of}${org}${name} ${year}`));
    // Springer's proceedings volumes numbered in Roman: "Algorithmic Foundations of Robotics X: Proceedings of the Tenth Workshop on …", "… IX: Selected Contributions of the Ninth …" — the volume and
    // its description are no part of the name (only where the colon is followed by what the volume holds: "Circuits and Systems I: Regular Papers" is a journal's own title)
    let viaSeries = false;          // (the name is a volume's title: a book of proceedings, a conference's — never a journal of that title)
    s = s.replace(/^(.{6,}?)\s+(?:[IVXL]{1,5})\s*:\s*(?:Selected|Proceedings|The\s+(?:\d+(?:st|nd|rd|th)|[A-Z][a-z]+(?:th|st|nd|rd))\b)\b.*$/, (m, name) => { viaSeries = true; truncated = false; return name; });          // (what is cut off is the description of the volume)
    // ... and in figures, where the number is the edition the words after it name: "Artificial Life 14: Proceedings of the Fourteenth International Conference on …" is ALIFE's
    // book, not the journal Artificial Life. A number that names no such edition is a journal's volume: "Bioinformatics 21: Proceedings of ISMB 2005" is the journal
    s = s.replace(/^(.{6,}?)\s+(\d{1,3})\s*:\s*((?:selected|proceedings|the)\b.*)$/i, (m, name, num, rest) => {
      if (ordinalIn(rest.split(/\s+/).slice(0, 6).join(" ")) !== +num) return m;
      viaSeries = true; truncated = false; return name;
    });
    // Springer's books of an event's proceedings titled by its subject, then the event: "Machine Learning: ECML-95", "Machine Learning–ECML-93", "Machine Learning (ECML-95)" —
    // the title is no journal. Only an acronym in capitals with its year ("ECML-95", "CSCW'24", "ECML 2004"; not behind a title that says it is a journal's:
    // "Journal of Machine Learning Research: JMLR 2019"), and not an acronym of the title itself ("World Wide Web: WWW'19"). The colon and dash forms are read as
    // "Machine Learning (ECML-95)", the form whose acronym is that venue's only where the title fits it ("Electron Cyclotron … (EC-15)" is no EC)
    {
      const book = /^([A-Za-z][A-Za-z ,&'’]{2,}?(?:[a-z]|[A-Z](?=\s*[:(]|\s[–—-])))\s*(:|\s?[–—-]\s?|\()\s*([A-Z][A-Z&]{1,9}(?:(?:[-–]|\s?['’])\d{2}|(?<=:\s*[A-Z&]+)[-– ](?:19|20)\d{2}))\b/.exec(s);
      const initials = book ? book[1].split(/[\s-]+/).filter((w) => /^[A-Z]/.test(w)).map((w) => w[0]).join("").toUpperCase() : "";
      // (a title that is itself an event's name — "International Workshop on … (BSN'06)", "… Conference on Neural Networks (ICNN'96)" — is read as it is)
      // (and a title of two words at least: one word — "Bioinformatics: AAAI-05" — is too little to say whether the acronym's venue fits it)
      if (book && initials !== book[3].replace(/[^A-Z&].*$/, "") && !/\b(?:journal|transactions|letters|magazine|review|bulletin)\b/i.test(book[1]) && !CONF_SIGNAL.test(book[1]) && contentWords(book[1]).length >= 2) {
        viaSeries = true;
        if (book[2] !== "(") s = `${book[1].trim()} (${book[3]})${s.slice(book.index + book[0].length)}`;
      }
    }
    // ACM's series form with the word before the dash cut off: "SIGGRAPH Asia 2018 Technical Papers on - SIGGRAPH Asia '18" — the acronym after the dash only repeats the title
    s = s.replace(/\s+on\s*[-–—]\s*[A-Za-z][A-Za-z0-9 ]{1,24}\s*['’]\s?\d{2}\s*$/i, "");
    // "Theory of Cryptography - Lecture Notes in Computer Science, 2005": the series of the publisher is no part of the venue's name
    s = s.replace(/^(.{6,}?)\s*[-–—]\s*(?:Lecture Notes in (?:Computer Science|Artificial Intelligence|Bioinformatics|Business Information Processing|Networks and Systems)|Communications in Computer and Information Science|Studies in Computational Intelligence|Advances in Intelligent Systems and Computing)\b.*$/i, (m, name) => { viaSeries = true; return name; });
    // The IEEE's Systems, Man and Cybernetics journal in its parts (until 2012): "Part B (Cybernetics)", "Part B", "-Part A: Systems and Humans" are read as "Part A: Systems and Humans" — the parts
    // are different journals today (A is Systems, B Cybernetics, C has no successor in the lists), and the letters alone would be noise
    s = s.replace(/(Systems,?\s+Man,?\s+(?:and\s+)?Cybernetics)\s*[,–-]?\s*Part\s*([ABC])\b(?:\s*:\s*[A-Za-z ,&]{3,40}?(?=\s*(?:\d|,|$|\.|…))|\s*,\s*(?:Cybernetics|Systems and Humans|Applications and Reviews)\b|\s*\([^()]*\))?/i, (m, head, part) => head + ", Part " + part.toUpperCase() + ": " + ({ A: "Systems and Humans", B: "Cybernetics", C: "Applications and Reviews" })[part.toUpperCase()]);
    // The inverted title Scholar prints for many older IEEE and ACM journals: "Computers, IEEE Transactions on 60 (3), 386-399, 2011" is "IEEE Transactions on Computers"
    // ("Selected Areas in Communications, IEEE Journal on": "IEEE Journal on Selected Areas in Communications"). The form is fixed, so it is read back before anything else.
    s = s.replace(/^(.{2,80}?),\s*((?:IEEE|ACM)(?:\/(?:IEEE|ACM))?\s+(?:Transactions|Journal|Letters|Magazine)\s+on)\b(.*)$/i, "$2 $1$3");
    // IEEE Xplore's inverted title: "Computer Vision and Pattern Recognition, 2006 IEEE Computer Society Conference on" is the "IEEE Computer Society Conference on Computer Vision and
    // Pattern Recognition". Scholar's cut may stop among the sponsors ("… 2006 IEEE Computer Society …", "… 2016 IEEE 35th Annual …"): what is left of the form says it is a conference of the IEEE.
    let inventedEvent = false;          // (the event word of the rewrite below is a guess: it says "a conference of the IEEE", not which kind)
    if (truncated) s = s.replace(/^(.{6,}?),\s*(?:19|20)\d{2}\.?\s+(?:the\s+)?(?:\d+(?:st|nd|rd|th)\s+)?(?:ACM\/)?IEEE(?:\s+Computer\s+Society)?(?:\s+\d+(?:st|nd|rd|th))?(?:\s+(?:Annual|International|Joint))*$/i, (m, name) => { inventedEvent = true; return "IEEE Conference on " + name; });
    // IEEE Xplore's citation form: "IEEE Visualization, 2002. VIS 2002., 355-362, 2002" — the name, its year, then the event's own
    // acronym and year. Read as "IEEE Visualization (VIS)", the form the rules below know. (A cut-off line may end on the acronym: "…, 2003. ISESE …", "…, 2009. RTCSA'09 …".)
    s = s.replace(/^(.{6,}?),\s*(?:19|20)\d{2}\.\s+(?:([A-Z][A-Za-z0-9&]{1,9})\s*['’]?\s*(?:\d{2}|(?:19|20)\d{2})\.|([A-Z][A-Z0-9&]{1,9})(?:\s*['’]?\s*(?:\d{2}|(?:19|20)\d{2}))?$)/, (m, name, acr, cutAcr) => acr || (truncated && cutAcr) ? name + " (" + (acr || cutAcr) + ")" : m);
    const withParens = s;
    let hasVolume = false, hasIssue = false;
    const finalYear = (/\b((?:19|20)\d{2})\s*$/.exec(s) || [])[1];
    for (let changed = true, guard = 0; changed && guard < 8; guard++) {
      const before = s;
      s = s.replace(/\s*,\s*(?:19|20)\d{2}\s*$/, "");                       // ", 2014"
      s = s.replace(/\s*,?\s*\bPMLR\b\s*\d*\s*[:,]?\s*(?:\d+\s*[-–]\s*\d+)?\s*$/i, "");   // ", PMLR 235:12345-12367" (the proceedings series, not a venue)
      s = s.replace(new RegExp("\\s*,\\s*(?:(?:[Pp]p?\\.|[Pp]ages?)\\s*)?" + PAGES + "\\s*$"), "");        // ", 611-626" / ", 79" / ", pp. 1-18" / ", Pages 1–10"
      s = s.replace(/\s*(?:,|[–-]|\()\s*(?:early access|in press|accepted|just accepted|to appear|forthcoming|published online|online(?: first| ahead of print)?|epub(?: ahead of print)?|ahead of print|preprint)\s*\)?\s*$/i, "");   // (the state of an article: "…, early access", "(in press)")
      s = s.replace(/\s*,\s*(?:article|art\.?|paper|no\.?|number)\b\.?(?:\s*(?:no\.?|number|id))?\s*[:#]?\s*[A-Za-z]{0,2}\d*[A-Za-z]{0,2}\s*$/i, "");   // ", Article No.: 137" / ", article 75" / ", Art. no. 12" / ", No. 3" (an article number, not a page)
      s = s.replace(/\s*,\s*\d+\s*:\s*\d+\s*-\s*\d+\s*$/, "");              // ", 3: 1-3: 19"
      { const vol = /\s+\d+\s*\(([^)]*)\)?\s*$/.exec(s); if (vol) { hasVolume = true; if (ISSUE_ONLY.test(vol[1])) hasIssue = true; } }
      s = s.replace(/\s+\d+\s*\([^)]*\)?\s*$/, "");                         // " 42 (3)" / " 8 (4"
      s = s.replace(/\s*[,:]?\s*\b(?:volume|vol\.?)\s*\d+.*$/i, "");        // "Volume 1 (Long Papers)"
      s = s.replace(/\s+\d{1,3}\s*:.*$/, "");                               // "… Systems 15: Proceedings"
      s = s.replace(new RegExp("\\s*,?\\s*\\b" + MONTH + "\\b\\.?\\s*(?:19|20)\\d{2}\\s*$", "i"), "");   // ", December 2012"
      s = s.replace(new RegExp("\\s*,?\\s*\\b" + MONTH + "\\b\\.?\\s*(?:\\d{1,2}\\s*[-–]\\s*\\d{1,2})?\\s*$", "i"), "");
      changed = s !== before;
    }
    // a bare trailing volume number: "ISCA 12", "NDSS 5", "Nature 521" — unless it is the edition of the year the line ends with ("Graphics interface 98, 43-50, 1998", "USENIX Security 22, …, 2022")
    { const num = /\s+(\d{1,3})\s*$/.exec(s); if (num) { if (!(finalYear && num[1].length === 2 && +num[1] === +finalYear.slice(2))) hasVolume = true; s = s.replace(/\s+\d{1,3}\s*$/, ""); } }
    s = s.replace(/\s+(?:19|20)\d{2}\s*$/, "").replace(/[\s,;:.-]+$/, "").trim();   // "ISCA 2014"
    // an unclosed "(OSDI" at the very end still counts as acronym text, but is not name text
    const plain = s.replace(/\([^()]*\)?/g, " ").replace(/\s+/g, " ").trim();
    return { name: s, plain, withParens, truncated, hasVolume, hasIssue, viaSeries, inventedEvent, year: +((/\b(?:19[5-9]\d|20[0-3]\d)\b/.exec(String(raw == null ? "" : raw).slice(0, 1000)) || [])[0] || 0) };
  }

  // ------------------------------------------------------- type & track signals

  const CONF_SIGNAL = /\b(?:proceedings?|proc|conference|conf|symposium|symposia|symp|workshop|meeting|congress|colloquium|summit|advances in)\b/i;
  const JOURNAL_SIGNAL = /\b(?:journal|transactions?|trans|letters?|reviews?|magazine|bulletin|annals?|archives|news(?:letter)?|quarterly|surveys?|reports?)\b|^communications of\b/i;
  // The journals literally titled "Proceedings of the IEEE" / "…National Academy of Sciences" — but not
  // "Proceedings of the IEEE Conference on …".
  const JOURNAL_PROCEEDINGS = /^proceedings of the (?:ieee|national academy of sciences)$/i;

  // The magazines of the special interest groups carry the group's acronym: "ACM SIGMOD Record", "SIGKDD Explorations",
  // "ACM SIGPLAN Notices", "SIGIR Forum", "SIGecom Exchanges" — periodicals, not the conferences SIGMOD, KDD, PLDI, SIGIR.
  const SIG_MAGAZINE = /\bsig[a-z]{2,10}\b(?:\s+[a-z]+){0,4}?\s+(?:rec(?:ord)?|explor(?:ations?)?|notices|forum|exchanges?|digest|newsl(?:etter)?|inroads)\b/i;

  // 'C' | 'J' | null (unknown: consult journals first, then conferences).
  // A volume number alone proves nothing ("ISCA 2014 42 (3)" is a conference).
  // (two journals are the proceedings of a conference and nothing else, as PVLDB is, but do not say "proceedings")
  const CONFERENCE_JOURNAL = /^(?:IACR )?transactions on (?:cryptographic hardware and embedded systems|symmetric cryptology)\b/i;
  function typeHint(name) {
    if (CONFERENCE_JOURNAL.test(name)) return "C";
    if (JOURNAL_PROCEEDINGS.test(name) || SIG_MAGAZINE.test(fold(name))) return "J";
    const c = CONF_SIGNAL.test(name), j = JOURNAL_SIGNAL.test(name);
    if (c && !j) return "C";
    if (j && !c) return "J";
    if (c && j) return /^(?:proceedings|advances)/i.test(name) ? "C" : "J";
    return null;
  }

  // Secondary tracks of a main conference: not the main proceedings, so no badge —
  // unless the venue's OWN official name contains the word (IWQoS, HotNets, …).
  const SECONDARY = /\b(?:workshops?|companion(?<!\ban? (?:[a-z]+ )?companion)|demos?|demonstrations?|doctoral|tutorials?(?<!\bsurveys (?:and|&) tutorials)|courses?|posters?|adjunct|findings|extended abstracts?|conference abstracts|abstracts and applications|book of abstracts|abstract book|abstracts(?=\s*(?:,|$))|talks|sketches|emerging technologies(?<!\b(?:conference|symposium|congress|expo|journal|transactions) (?:on|of|in) (?:[^:(.]* (?:and|&|in|for|on) )?emerging technologies)(?! for the 21st century)|late[- ]breaking|short papers?(?<!\blong (?:and|&) short papers?)|interactive presentation sessions?|industr(?:y|ial) (?:track|papers)|shared tasks?|generation challenges|project notes|animation catalog|student (?:abstracts?|research|sessions?)|work[- ]in[- ]progress|symposium series(?! on computational intelligence)|(?:spring|summer|fall|autumn|winter) symposi(?:um|a)|tiny papers?|summits?|blog ?posts?|competition track|creative ai(?: track)?|sister conferences?|journal[- ](?:tracks?|first)|supplement(?:al)? (?:volume|proceedings)|(?:computer )?animation festival|art gallery|electronic theat(?:er|re)|educators? program|real-time live|vr village|appy hour|production sessions?|technical briefs?|arts, media,? (?:and )?humanities|new ideas and emerging results|classes|panels|studio|labs|immersive pavilion|(?<=(?:19|20)\d\d )satellite|satellite(?= (?:events?|workshops?|symposi(?:um|a)|meetings?|sessions?|seminars?|tutorials?)\b)|srw|software engineering in (?:practice|society)|(?<=software engineering[:,-]? )software engineering education and training|seip|icse[- ]?(?:seis|seet|nier)|future of software engineering|ph\.? ?d\.? (?:symposium|forum)|conference summary|addendum|visual proceedings)\b/i;          // (SIGGRAPH's programs: classes, panels, studio, labs, the Immersive Pavilion; a satellite event; NAACL's SRW; ICSE's own volumes beside its technical track: in practice (SEIP), in society (SEIS), education (SEET), new ideas (NIER); OOPSLA's Addendum, CHI's Conference Summary)
  // (Not where the word belongs to the name: a satellite in orbit, "A Companion to Digital Humanities", the journal Communications Surveys & Tutorials, "Conference on Engineering and Emerging Technologies", the IEEE's SSCI, whose
  // "Symposium Series" is one event. The look-behinds stand after their word, so that they are tried only where it occurs.)
  // Every secondary-track word of the string, in order, each once ("Workshop … Posters" has two): a venue whose own name holds one of them is not held to that one only.
  function secondaryWords(raw) {
    const text = fold(raw), words = [];
    const re = new RegExp(SECONDARY.source, "gi");
    for (let m; (m = re.exec(text)); ) {
      // (as the box that says why a venue has no rank words it: one word in the singular — "workshop", "finding" — a phrase as printed — "emerging technologies", "extended abstracts")
      const said = m[0].toLowerCase(), w = /[\s-]/.test(said) ? said : said.replace(/([^se])s$/, "$1");
      if (!words.some((x) => wordsOf(x).join(" ") === wordsOf(w).join(" "))) words.push(w);
    }
    // "OM@ ISWC 2288", "NLP-DBPEDIA@ ISWC": a workshop co-located with the conference named after the @ (CEUR-WS proceedings)
    // (a workshop at a venue: "TrustML@ICLR", "TrustML @ ICLR 2022", and the venue first: "NeurIPS 2022 @ SyntheticData4ML" — not Learning @ Scale's "L@S")
    if (!words.length && (/\b[A-Za-z0-9-]+\s?@\s?[A-Z]{3,}[A-Z0-9]*\b/.test(text) || /\b(?=[A-Za-z]*[A-Z][A-Za-z]*[A-Z])[A-Za-z]{3,}(?:\s*'?\d{2,4})?\s?@\s?[A-Za-z]/.test(text))) words.push("workshop");
    return words;
  }
  const secondaryWord = (raw) => secondaryWords(raw)[0] || null;

  const ratingOf = (e) => (e.src === "ccf" ? e.tier : e.rank);

  // the words of a name that are not connectives ("of", "on", "and" …)
  const contentWords = (text) => fold(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));

  // ----------------------------------------------------------------- indexing

  // Build lookup structures from the bundled datasets.
  //   ccf:     [{ kind:'C'|'J', tier:'A'|'B'|'C', abbr, name, area?, dblp? }]
  //   core:    [{ acronym, name, rank }]            (conferences only)
  //   aliases: [{ ccf?: "ABBR", core?: "ACRONYM", kind?: 'C'|'J', names: [..] }]
  function buildIndex({ ccf = [], core = [], aliases = [] } = {}) {
    const sources = { ccf: { C: newSide(), J: newSide() }, core: { C: newSide() } };
    const byRef = { ccf: new Map(), core: new Map() }; // "kind|key" -> entry[]
    const known = new Set();                           // every abbreviation key, for noAcr
    // the name keys each venue has from its names that do not say "Joint" (a string that does not say it reaches a venue whose names do only through these)
    const jointFreeKeys = new Map();
    // each anchored venue's numbering (aliases.js `edition`): list|acronym → [a year, the edition held that year, every how many years]
    const editions = new Map();
    const jointFree = (e) => jointFreeKeys.get(e) || new Set();
    // the same for a name for whole strings only (aliases.js `exact`) that says what kind of event it is: the forms only such names have, and those that another name of the venue has too
    const eventKeys = new Map(), subjectKeys = new Map();
    const needsEvent = (e, key) => !!(eventKeys.get(e) || subjectKeys).has(key) && !(subjectKeys.get(e) || eventKeys).has(key);

    function newSide() {
      // `bare`: the names that are nothing but their own content words ("Pacific Graphics", "NIPS"), not what is left of a longer
      // official name once its boilerplate is dropped ("IEEE International Conference on Data Mining" → "data mining")
      return { names: new Map(), volumeNames: new Map(), uncutNames: new Map(), literalNames: new Map(), bare: new Map(), abbrs: new Map(), weakAbbrs: new Map(), bags: new Map(), starts: new Map(), all: [], first: { full: new Map(), noOrg: new Map() } };
    }
    const push = (map, key, entry) => {
      if (!key) return;
      const list = map.get(key);
      if (!list) map.set(key, [entry]); else if (!list.includes(entry)) list.push(entry);
    };

    function register(src, kind, entry, names, abbrs, curated, noPrefix, fullOnly, volumeOnly, uncutOnly) {
      const side = sources[src][kind];
      if (!side) return;
      if (!side.all.includes(entry)) side.all.push(entry);
      for (const n of names) {
        // "(was NIPS)" style parentheticals become acronym aliases, not name text
        const paren = /\(([^()]{2,30})\)/.exec(n);
        if (paren && /\bwas\b|\baka\b|formerly/i.test(paren[1])) {
          const a = squash(paren[1].replace(/\b(?:was|aka|formerly)\b/gi, ""));
          if (a) { push(side.abbrs, a, entry); known.add(a); }
        }
        const plain = n.replace(/\([^()]*\)/g, " ");
        // token forms are computed once here, not on every lookup
        const form = {
          full: canonTokens(plain, "full"), noOrg: canonTokens(plain, "noOrg"),
          kfull: canonTokensKeepStops(plain, "full"), knoOrg: canonTokensKeepStops(plain, "noOrg"),
          seq: rawSeq(plain), raw: n,
          // a name that says "joint" is what a string that says it too reads as; a string that does not is not it (the forms a venue is printed in
          // without the word — AAMAS's proceedings, UbiComp's older names — are aliases of their own)
          needsJoint: /\bjoint\b/i.test(plain),
          noPrefix: !!noPrefix          // a curated name for whole strings only: the start of a cut-off string is never read as it
        };
        if (!form.needsJoint) {
          if (!jointFreeKeys.has(entry)) jointFreeKeys.set(entry, new Set());
          for (const t of [form.full, form.noOrg]) if (t.length) { jointFreeKeys.get(entry).add(t.join(" ")); jointFreeKeys.get(entry).add(t.map(us).join(" ")); }
        }
        { const map = noPrefix && EVENT_WORD.test(plain) ? eventKeys : subjectKeys;
          if (!map.has(entry)) map.set(entry, new Set());
          for (const t of [form.full, form.noOrg]) if (t.length) { map.get(entry).add(t.join(" ")); map.get(entry).add(t.map(us).join(" ")); } }
        if (volumeOnly) {          // (a title that is also a field: it counts for a line with a volume, a journal's — never as a start, never bare)
          push(side.volumeNames, form.full.join(" "), entry);
          continue;
        }
        if (uncutOnly) {          // (a name that is only read whole, with its organisation, in a string that Scholar did not cut off — never as a start, never bare)
          push(side.uncutNames, form.full.join(" "), entry);
          continue;
        }
        for (const mode of fullOnly ? ["full"] : ["full", "noOrg"]) {          // (a name whose organisation is part of what it says — "USENIX ATC" — is not also the bare acronym, "ATC")
          const t = form[mode];
          if (t.length) { push(side.names, t.join(" "), entry); push(side.names, t.map(us).join(" "), entry); push(side.first[mode], t[0], { entry, form }); }
        }
        if (form.full.length && form.full.length === contentWords(plain).length) { push(side.bare, form.full.join(" "), entry); push(side.bare, form.full.map(us).join(" "), entry); }
        // order-insensitive key for journals ("…, IEEE Transactions on")
        const bag = form.noOrg;
        if (kind === "J" && bag.length >= 3) push(side.bags, uniq(bag).sort().join(" "), entry);
      }
      for (const a of abbrs) { const k = squash(a); push(side.abbrs, k, entry); if (k.length >= 2) known.add(k); }
    }

    for (const v of ccf) {
      const former = v.former || {};
      const names = [v.name, ...(former.name ? [former.name] : [])];
      const abbrs = [...(v.abbr ? [v.abbr] : []), ...(former.abbr ? [former.abbr] : [])];
      const entry = { src: "ccf", kind: v.kind, tier: v.tier, abbr: v.abbr || "", name: v.name, area: v.area || "", dblp: v.dblp || "", extra: names.slice(), also: [] };
      register("ccf", v.kind, entry, names, abbrs);
      push(byRef.ccf, v.kind + "|" + squash(v.abbr || v.name), entry);
    }
    for (const v of core) {
      const entry = { src: "core", kind: "C", rank: v.rank, abbr: v.acronym, name: v.name, extra: [v.name], also: [] };
      register("core", "C", entry, [v.name], [v.acronym]);
      push(byRef.core, "C|" + squash(v.acronym), entry);
    }
    const shadow = new Map();   // acronym key -> [required word | null, …]
    const shadowTexts = [];          // [{ text, not }]: words that only an unranked event's name has
    const shadowNames = new Map();   // { since, not } of the name, as it is spelled (`literalKey`), of an unranked event whose words are a ranked venue's: "ACM Symposium on Applied Computing" is not CORE's Applied Computing Conference
    for (const a of aliases) for (const x of a.shadow || []) {
      if (x && x.name) { shadowNames.set(literalKey(x.name), { since: x.since || 0, not: x.not || "", whole: !!x.whole }); continue; }
      if (x && x.text) { shadowTexts.push(x); continue; }
      const k = squash(typeof x === "string" ? x : x.acronym); if (!shadow.has(k)) shadow.set(k, []); shadow.get(k).push(typeof x === "string" ? null : String(x.with).toLowerCase());
    }
    // the rows of one list that an alias entry points at
    const rowsOf = (a, src) => {
      const kind = src === "core" ? "C" : a.kind || "C", rating = src === "core" ? a.coreRank : a.ccfTier, name = src === "core" ? a.coreName : a.ccfName;
      return (a[src] && byRef[src].get(kind + "|" + squash(a[src])) || []).filter((e) => (!rating || ratingOf(e) === rating) && (!name || e.name === name));
    };
    for (const a of aliases) {
      for (const src of ["ccf", "core"]) {
        const kind = src === "core" ? "C" : a.kind || "C";
        for (const entry of rowsOf(a, src)) {
          entry.extra.push(...(a.names || []));
          register(src, kind, entry, a.names || [], a.abbrs || [], true);
          if (a.exact) { entry.extra.push(...a.exact); register(src, kind, entry, a.exact, [], true, true); }
          if (a.fullOnly) { entry.extra.push(...a.fullOnly); register(src, kind, entry, a.fullOnly, [], true, false, true); }
          if (a.volume) { entry.extra.push(...a.volume); register(src, kind, entry, a.volume, [], true, false, false, true); }
          if (a.uncut) { entry.extra.push(...a.uncut); register(src, kind, entry, a.uncut, [], true, false, false, false, true); }
          for (const x of a.literal || []) { const n = x.name || x; entry.extra.push(n); sources[src][kind].literalNames.set(literalKey(n), { entry, before: x.before || Infinity }); }
          if (a.also) entry.also.push(...a.also);
          if (a.renamed) entry.renamed = true;
          if (a.trackVolume) entry.trackVolume = true;          // (its second volume holds posters, panels, workshops or demos: see resolveUncached)
          if (a.volumeYear) entry.volumeYear = a.volumeYear;          // (a journal's volume of a year: see resolveUncached)
          if (a.reach) entry.reach = [].concat(a.reach).map((w) => String(w).toLowerCase());          // (the words, any of them, a cut line's start must reach to be this venue, as written — "its" too: see the prefix rule)
          if (a.edition) editions.set(src + "|" + squash(entry.abbr || entry.name), a.edition);          // (the list's name is a name it had: its "Workshop" says nothing about the venue of today)
          if (a.former) { entry.former = (entry.former || []).concat(a.former); register(src, kind, entry, a.former, [], true); }          // (found by name; not part of its wording — `extra` — so "Workshop" in them is no type clash)
          for (const x of a.volumeAcronyms || []) push(sources[src][kind].weakAbbrs, squash(x), entry);          // (only after a volume's title that shares its words)
          if (a.noBareAcronym) {            // the acronym says nothing without the name: ACM's SAC is not Selected Areas in Cryptography
            const side = sources[src][kind], k = squash(entry.abbr), list = side.abbrs.get(k);
            if (list) { const rest = list.filter((e) => e !== entry); if (rest.length) side.abbrs.set(k, rest); else side.abbrs.delete(k); push(side.weakAbbrs, k, entry); }
          }
          for (const st of a.starts || []) push(sources[src][kind].starts, startKey(st), entry);
        }
      }
    }
    // CCF and CORE rows that are one venue — the alias table says so (SIGKDD / KDD), or the two lists give the same acronym and mostly the same words: a string that one list's
    // wording found brings the other list's row too ("ACM Conference on Designing Interactive Systems" is CCF's "ACM SIGCHI Conference on Designing Interactive Systems" and CORE's
    // "Designing Interactive Systems" alike). Two rows of one acronym that are two venues (FSE: Foundations of Software Engineering, Fast Software Encryption) share too few words.
    const stem = (w) => w.replace(/(?:ings|ing|ed)$/, "").replace(/([^s])s$/, "$1").replace(/(.)\1+/g, "$1");
    const wordsOf = (e) => new Set(e.extra.flatMap((n) => canonTokens(n.replace(/\([^()]*\)/g, " "), "noOrg")).map(stem));
    const sameWords = (x, y) => {
      const a = wordsOf(x), b = wordsOf(y), shared = [...a].filter((w) => b.has(w)).length;
      if (!a.size || !b.size) return false;
      return (shared >= 2 && shared >= 0.6 * Math.min(a.size, b.size)) || (shared === a.size && shared === b.size);          // (a name of one word each — MICRO, ACM MM, VIS — is the same word)
    };
    const partners = new Map();          // row -> its rows in the other list
    const link = (x, y) => { push(partners, x, y); push(partners, y, x); };
    const coreByAcronym = new Map();
    for (const y of sources.core.C.all) push(coreByAcronym, squash(y.abbr), y);
    for (const x of sources.ccf.C.all) for (const y of coreByAcronym.get(squash(x.abbr)) || []) if (sameWords(x, y)) link(x, y);
    for (const a of aliases) {
      if (!a.ccf || !a.core || (a.kind && a.kind !== "C")) continue;
      for (const x of rowsOf(a, "ccf")) for (const y of rowsOf(a, "core")) link(x, y);
    }
    // how many venues use each word anywhere in their names: a lone visible word is only a usable prefix
    // when it is rare ("architectural" → ASPLOS), never when it is common ("computer", "principles")
    const df = new Map();
    for (const side of [sources.ccf.C, sources.ccf.J, sources.core.C]) {
      for (const entry of side.all) {
        const words = new Set();
        for (const n of entry.extra) for (const w of canonTokens(n.replace(/\([^()]*\)/g, " "), "full")) words.add(w);
        for (const w of words) df.set(w, (df.get(w) || 0) + 1);
      }
    }
    // CCF and CORE rows that the alias table says are one venue under two acronyms
    const pairs = new Set();
    for (const a of aliases) if (a.ccf && a.core) pairs.add(squash(a.ccf) + "|" + squash(a.core));
    const sameVenue = (ccfAbbr, coreAbbr) => pairs.has(squash(ccfAbbr) + "|" + squash(coreAbbr));
    const titles = (field) => new Set(aliases.flatMap((a) => a[field] || []).map(periodicalKey)), periodicals = titles("periodicals"), issued = titles("issued");
    return { sources, known, df, sameVenue, shadow, shadowNames, shadowTexts, partners, jointFree, needsEvent, editions, periodicals, issued };
  }

  // ---------------------------------------------------------------- matching

  const hasWord = (e, w) => e.extra.some((n) => new RegExp("\\b" + w + "(?:s|es)?\\b", "i").test(n));          // ("Workshops" is "Workshop")

  // Of entries that share a canonical key, the one whose own name uses the most of the string's
  // boilerplate words (forum, international, symposium …) — or null when none stands out.
  function pickByBoiler(entries, plain) {
    const words = new Set(fold(plain).toLowerCase().split(/[^a-z0-9]+/).filter((w) => BOILER.has(w)));
    const score = (e) => {
      let n = 0;
      for (const name of e.extra) for (const w of new Set(fold(name).toLowerCase().split(/[^a-z0-9]+/))) if (words.has(w)) n++;
      return n;
    };
    const scored = entries.map((e) => ({ e, s: score(e) })).sort((a, b) => b.s - a.s);
    return scored[0].s > scored[1].s ? scored[0].e : null;
  }

  // Pick one entry out of the hits for a key. Hits that all carry the same rating are
  // interchangeable for the badge; otherwise the event-type word in the raw string
  // (symposium vs conference vs workshop) may break the tie. Else: ambiguous.
  // `strict` (the prefix rule): several different venues that merely share a rating are ambiguous too — the badge would be
  // right, but its tooltip would name a venue that may not be the one. Two rows of the same venue are not different venues.
  const venueKey = (e) => e.src + "|" + e.kind + "|" + squash(e.abbr || e.name);
  let ties = 0;          // how often decide() took the first of venues that only share a rating: a result that rests on it names a rating, not a venue (matchSource says so: `tied`)
  function decide(list, rawWords, strict, picks) {
    if (!list || !list.length) return null;
    const u = uniq(list);
    if (u.length === 1) return u[0];
    // (what the string says about the venue itself breaks a tie among venues whose names boil down to one key: the acronym it names, then the name it spells whole)
    if (picks) for (const pick of picks) { const one = u.filter(pick); if (one.length === 1) return one[0]; }
    const tie = (l) => {
      if (uniq(l.map(venueKey)).length > 1) { if (strict) return "ambiguous"; ties++; }
      return l[0];
    };
    if (rawWords.length) {
      const f = u.filter((e) => rawWords.every((w) => hasWord(e, w)));
      if (f.length === 1) return f[0];
      if (f.length > 1 && uniq(f.map(ratingOf)).length === 1) return tie(f);
    }
    return uniq(u.map(ratingOf)).length === 1 && uniq(u.map((e) => e.kind)).length === 1 ? tie(u) : "ambiguous";
  }

  // Strings that are a publisher, not a venue: the ACL Anthology's publisher is printed as the venue of papers from
  // ACL, NAACL, EMNLP, CoNLL and their workshops alike; AAAI Press publishes AAAI, ICWSM, HCOMP, ICAPS, KR …; so the bare
  // string says nothing about which conference it was (the same name with an acronym — "(ACL 2016)" — still does).
  const PUBLISHERS = new Set(["associationforcomputationallinguistics", "aaaipress", "nipsfoundation", "neuralinformationprocessingsystemsfoundation"]);
  const isPublisher = (p) => PUBLISHERS.has(squash(p.name).replace(/^the/, ""));

  // "ACM CCS 2023", "IEEE/ACM ASE 2023": the organisation words in front are not part of the acronym.
  const ORG_LEAD = /^(?:(?:ieee|acm|usenix|ifip|siam|cvf)(?:\s*[\/-]\s*(?:ieee|acm|usenix|ifip|siam|cvf))*\s+)+(?=[A-Za-z0-9])/i;

  // A country in parentheses after an acronym says it is another edition or another event ("HPCA (China)" is the Chinese conference on
  // High Performance Computing and Applications, not the architecture symposium)
  const PLACED = /\(\s*(?:China|USA|U\.S\.A?\.?|UK|Japan|Korea|India|Germany|France|Canada|Australia|Singapore|Taiwan|Hong Kong|Europe|Asia)\s*\)/i;

  // Acronyms that are also plain English words (or a journal's whole name): written in capitals they are the venue ("FAST", "DATE"), written as a word they are
  // not — "Crisis" is a psychology journal, "Spin" and "Image" are journals, "Fast" is a word, not the Conference on File and Storage Technologies
  const ENGLISH_ACRONYMS = new Set(["fast", "cluster", "group", "wine", "spin", "paste", "image", "mass", "networking", "middleware", "models", "informs",
    "acta", "wise", "cases", "assets", "forte", "crisis", "compass", "time", "chase", "onward", "raid", "pets", "scam", "ease", "concur", "colt",
    "mabs", "cloud", "ideas", "seams", "forum", "micro", "science", "cognition", "networks", "metrics", "security", "learning", "robotics", "vision", "language", "data"]);

  // All-caps / camel-case acronym signals present in the string, strongest first.
  // an acronym with its year written against it: "ASE'19", "CC'19", "ICLR2020", "ICML24" — an event, as with a space (two letters and a two-digit year without an apostrophe — "SC18", "CC19" — are left to the other rules: "DS 75" is a report)
  const GLUED_APOS = /['’]\d{2}:?$/, GLUED_JAM = /^(?=.*[A-Z])(?:([A-Za-z&]{3,10})(?:\d{2}|(?:19|20)\d{2})|([A-Za-z&]{2})(?:19|20)\d{2}):?$/;          // (a colon may follow: "EUROCRYPT2019: Annual International Conference …")
  const unglue = (w) => w.replace(GLUED_APOS, "").replace(GLUED_JAM, "$1$2");
  const glued = (w) => GLUED_APOS.test(w) || GLUED_JAM.test(w);
  function acronymSignals(p) {
    const out = [];
    const keys = (txt) => {
      const k = squash(txt);
      // (a number glued to an acronym is an edition or a year — "SIGCOMM98", "KR'96" — but one digit after two letters is not: "WG2" is no WG)
      const s = stripDigits(k);
      const digitsOk = s.length >= 3 || k.length - s.length >= 2;
      return k.length >= 2 ? uniq([k, digitsOk ? s : k]).filter((x) => x.length >= 2 && !ORG.has(x)) : [];
    };
    // (ICML), (NSDI 11), (USENIX Security 21), (EMNLP-IJCNLP), (S&P'05), unclosed "(OSDI"
    const reParen = /\(([^()]*)(?:\)|$)/g;
    // (a part of "(EMNLP-IJCNLP)" is an acronym of a joint event, so it may name a conference — but "(WF-IoT)" is not the
    // journal IoT: parts are looked up among conferences only)
    for (let m; (m = reParen.exec(p.withParens.replace(SIG_CHAIN, " "))); ) {
      const g = m[1], parts = g.split(/[-–/,;]+/);
      // (a place in the parenthesis — "(Cambridge, Mass.)", "(College Park, Md.)" — is no acronym: the abbreviation of a state, written as a word, not in capitals)
      const PLACE_ABBR = /^(?:Mass|Md|Mich|Minn|Miss|Mo|Mont|Penn|Pa|Ill|Ind|Calif|Cal|Conn|Del|Fla|Ga|Ariz|Ark|Colo|Kan|Kans|Ky|La|Me|Neb|Nev|Okla|Ore|Tenn|Tex|Va|Vt|Wash|Wis|Wyo)\.?$/;
      for (const part of parts) if (!(PLACE_ABBR.test(part.trim()) && part.trim() !== part.trim().toUpperCase())) for (const k of keys(part.replace(/'?\d{2,4}$/, ""))) out.push({ key: k, kind: "paren", part: parts.length > 1, raw: part.replace(/'?\d{2,4}$/, "").trim() });
      for (const k of keys(g)) out.push({ key: k, kind: "paren", raw: g.trim() });
    }
    const placed = PLACED.test(p.withParens);
    // leading acronym: "ISCA 2014", "MICRO 2017", "ACL 2015 Proceedings of …", "NDSS 5", "HPCA-16 2010 …"
    // ("Proceedings ASE 2000. Fifteenth IEEE International Conference on Automated …": the proceedings' own title word is not the venue)
    const head0 = p.withParens.replace(/^[\s,]+/, "").replace(/^(?:proceedings?|proc\.?)(?:\s+of)?\s+(?:the\s+)?(?=[A-Z][A-Za-z0-9&'’-]{1,14}[\s,]+(?:'?\d{2,4}\b|\d+(?:st|nd|rd|th)\b))/i, "");
    const head = head0.replace(ORG_LEAD, "");
    const first = unglue(head.split(/[\s,]+/)[0] || "");          // ("ASE'19", "ICLR2020": the acronym, then its year written without a space — the same event as "ASE '19" and "ASE 2019")
    const rest = head.slice(first.length).replace(/^[\s,]+/, "");
    const looksAcr = /^[A-Za-z][A-Za-z0-9&'’\/-]{1,14}$/.test(first) &&
      (/[A-Z].*[A-Z]/.test(first) || first === first.toUpperCase() || /^[A-Z][a-z]+[A-Z]/.test(first));
    // ("HCI International" is a conference of its own — not the journal HCI — although "international" is a noise word)
    const restNoise = canonTokens(rest, "full").length === 0 && !/^international\b/i.test(rest);
    // (after a two-letter acronym a bare two-digit number is not a year: "DS 75-4" is a Design Society report, not the conference DS)
    // (a page range after a longer acronym is read as the event's too — "AAMAS, 1-10, 2016", "CSCW, 1-25, 2017": a ten-page conference paper starts on page 1 — as "AAMAS, 11-20, 2016" always was;
    // but only weakly: the abbreviation of a journal that no conference shares — "TPAMI, 1-14, 2020" — is the journal's, see `resolve`)
    const numberAfter = first.length <= 2 ? /^(?:'\d{2}\b|(?:19|20)\d{2}\b|\d+(?:st|nd|rd|th)\b)/ : /^(?:'?\d{2,4}\b(?!\s*-\s*\d+\b)|\d+(?:st|nd|rd|th)\b)/;
    const pagesAfter = first.length > 2 && (/^\d{1,5}\s*-\s*\d{1,5}\b/.test(rest) || /^(?:article|art\.?|paper)\s*(?:no\.?)?\s*[:#]?\s*\d+\b/i.test(rest));          // (an article number is read like pages: "CSCW, Article 12, 2017")
    const yearAfter = numberAfter.test(rest) || pagesAfter, weak = !numberAfter.test(rest) && pagesAfter;
    if (!placed && looksAcr && (restNoise || yearAfter)) {
      // "USENIX ATC 2007": with its organisation first ("usenixatc" is the venue; "atc" alone is a trusted-computing conference)
      const org = head0.length > head.length ? head0.slice(0, head0.length - head.length).trim().split(/[\s/-]+/).filter(Boolean) : [];
      // ("IEEE MICRO 15 (1)": a volume and an issue, not the 15th MICRO — the abbreviation of a journal may stand there, a conference's does not: "ACM TKDD 6 (1)"; "CCS 21 (2021)", "KDD 2019 (note)" have none)
      const issue = ISSUE_AFTER.test(rest);
      if (org.length === 1) for (const k of keys(org[0] + first)) out.push({ key: k, kind: "lead", event: yearAfter && !issue, weak, issue });
      for (const k of keys(first)) out.push({ key: k, kind: "lead", event: yearAfter && !issue, weak, issue, raw: first });
    }
    // the ACM Digital Library's own citation form: "SC18: International Conference for …", "ICSE '06: Proceedings of …", "CHI'09:" —
    // an acronym, a two-digit year and a colon name the event whatever follows
    const acmDl = /^([A-Za-z][A-Za-z0-9&\/]{1,9})(\s*['’]?\s*)\d{2}\s*:/.exec(head);
    // (a two-letter acronym needs the apostrophe or no space before the number: "CHI '09:", "SC18:" — "DS 30: Proceedings of DESIGN 2002" is the Design Society's report series)
    // ("ICSE2019:" — the expression takes the century into the acronym, "ICSE20"; "C&C2019:" would pass the guard that tells it from "CC" with it)
    const acmAcr = acmDl && (acmDl[2] === "" && acmDl[1].length > 3 && /(?:19|20)$/.test(acmDl[1]) ? acmDl[1].slice(0, -2) : acmDl[1]);
    if (acmDl && /[A-Z]/.test(acmAcr) && !/^[A-Za-z]+(?!19|20)\d{4}\s*:/.test(head) && !(acmAcr.length <= 2 && /\s/.test(acmDl[2]) && !/['’]/.test(acmDl[2]))) for (const k of keys(acmAcr)) out.push({ key: k, kind: "lead", event: true, raw: acmAcr });
    // a one-word venue equal to an acronym: "Ndss", "Osdi 8 (4), 7, 2008", "ICLR" (with its year glued on, "ICLR2020", the lead rule above has read it; a title-cased one — "Ijcai15", "Nips2016" — is not the shape of an acronym there, and stays here)
    // (so does the acronym behind its sponsor, "IEEE Globecom 2010", "Proc. ACM Mobicom, 2005" — not with an issue: "IEEE Micro 26 (1)" is a magazine)
    const sponsored = p.hasIssue ? p.plain : p.plain.replace(/^(?:proceedings?|proc\.?)\s+(?:of\s+)?(?:the\s+)?(?=(?:ieee|acm|usenix)\b)/i, "").replace(/^(?:ieee|acm|usenix|ieee\s*\/\s*acm|acm\s*\/\s*ieee)\s+(?=\S+$)/i, "");
    const words = sponsored.split(/\s+/).filter(Boolean);
    if (!placed && words.length === 1 && (/^[A-Za-z][A-Za-z0-9&'’-]{3,14}$/.test(words[0]) || (glued(words[0]) && /^[A-Za-z][A-Za-z0-9&'’-]{3,14}$/.test(unglue(words[0])))) && !(glued(words[0]) && ((a) => /[A-Z].*[A-Z]/.test(a) || a === a.toUpperCase() || /^[A-Z][a-z]+[A-Z]/.test(a))(unglue(words[0]))) && !(ENGLISH_ACRONYMS.has(unglue(words[0]).toLowerCase()) && words[0] !== words[0].toUpperCase())) for (const k of keys(words[0])) out.push({ key: k, kind: "lead", event: glued(words[0]), weak: glued(words[0]), raw: unglue(words[0]) });
    return out;
  }

  // "ACL-08: HLT", "NDSS'05", "SIGCOMM'98": acronym glued to a year, or a long all-caps token.
  // "ACM SIGMOD-SIGACT-SIGART" names a joint symposium (PODS), not SIGMOD, and "ACM SIGGRAPH/Eurographics" one on
  // graphics hardware or animation, not SIGGRAPH itself: a joint-sponsor chain carries no acronym of its own.
  // (and so does "Eurographics/ACM SIGGRAPH Symposium on Geometry Processing": the sponsors in front of the event, not the event).
  const SIG_CHAIN = /\bSIG[A-Za-z]+(?:\s*[-–/]\s*(?:SIG[A-Za-z]+|Eurographics|EUROGRAPHICS))+|\b(?:Eurographics|EUROGRAPHICS)\s*[-–/]\s*(?:(?:ACM|IEEE)\s+)?SIG[A-Za-z]+/g;

  function embeddedSignals(p) {
    const out = [];
    if (PLACED.test(p.withParens)) return out;
    const text = fold(p.withParens).replace(SIG_CHAIN, " ");
    for (const m of text.matchAll(/\b([A-Z][A-Za-z]{2,10})[-–']\s?(\d{2,4})\b/g)) out.push({ key: m[1].toLowerCase(), kind: "embedded", raw: m[1] });
    // ("ICME2000", "ICIP98": IEEE Xplore glues the year to the acronym — "… on Multimedia and Expo. ICME2000")
    // (not after "@" or a hyphen: "BEA@ACL2023", "FTL-IJCAI21" are workshops of the venue, not the venue)
    for (const m of text.matchAll(/\b[A-Z][A-Z0-9]{3,11}\b/g)) for (const key of uniq([m[0].toLowerCase(), /[@-]$/.test(text.slice(Math.max(0, m.index - 1), m.index)) ? "" : stripDigits(m[0].toLowerCase())].filter(Boolean))) out.push({ key, kind: "embedded", raw: m[0] });
    for (const m of text.matchAll(/\b[Ss]ig[a-z]{3,9}\b/g)) out.push({ key: m[0].toLowerCase(), kind: "embedded" });     // "SIGgraph", "siggraph": Scholar re-cases some strings
    // "SC'05: Proceedings of the 2005 …": a short acronym, a two-digit year and a colon
    for (const m of text.matchAll(/\b([A-Z]{2,10})['’]\d{2}\s*:/g)) out.push({ key: m[1].toLowerCase(), kind: "embedded" });
    return out.filter((s) => !ORG.has(s.key));
  }

  // Springer's title of a volume: "<title>: <ordinal> <region> Conference <on its subject>, <acronym> <year>, <place> …" → { title, subject, acronym, parts, event }, null for another shape.
  // `parts`: the acronyms of a joint event ("International Joint Conference, APWeb-WAIM 2025"); without "Joint" a double acronym is one event's ("HCI-KDD", "Sensor-KDD" are workshops).
  // `event`: the words from the colon to the year. Not where the workshops are several ("FC 2019 International Workshops"): they are held at the conference.
  // The subject may hold commas ("on Industrial, Engineering and Other Applications of …, IEA/AIE 2006"), then only an acronym of two capitals or more ends it.
  const VOLUME_FORM = (() => {
    const event = "(?:(?:[A-Z][A-Za-z0-9.&/'’-]*|[0-9][A-Za-z0-9./-]*,?|of|and|on|the|in|for|&)\\s+){0,14}(?:Conferences?|Congress|Symposium|Workshop|Colloquium|Meeting)\\b";
    const acronym = "([A-Z][A-Za-z0-9&*]*(?:[-/+][A-Za-z][A-Za-z0-9]*)*?)", year = "(?:(?:\\s+-?|\\s?['’]\\s?|-)((?:19|20)\\d{2}|\\d{2})\\b|\\s…)", capitals = "(?=[A-Za-z]*[A-Z][A-Za-z0-9*+/&-]*[A-Z])";
    return [`([^,:]*?)(?:,\\s*|\\s+(?=[A-Z][a-z]*[A-Z]))`, `(\\s+(?:on|of|in|for)\\b(?:(?!\\bheld\\b)[^:])*?),\\s*${capitals}`].map((subject) => new RegExp(`^(.{3,220}):\\s*(${event}${subject}${acronym}${year})`));
  })();
  const NO_ACRONYM = /^(?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|fall|winter|proceedings|part|volume|vol|usa|uk|uae|frg|gdr|ussr|prc)$/i;
  function volumeForm(text) {
    const m = text.includes(":") && (VOLUME_FORM[0].exec(text) || VOLUME_FORM[1].exec(text));
    if (!m || NO_ACRONYM.test(m[4]) || (m[5].length === 2 && !/['’-]\s?\d{2}$/.test(m[2]))) return null;
    return { title: m[1], subject: m[3], acronym: m[4], parts: /[-/&+]/.test(m[4]) && /\bjoint\b/i.test(m[2]) ? m[4].split(/[-/&+]/).filter((x) => x.length > 2).map(squash) : [], event: m[2] };
  }

  // Springer's older titles have the acronym in front of the colon, or inside the event: "Cryptographic Hardware and Embedded Systems - CHES 2006: 8th International Workshop, Yokohama, …",
  // "Model Checking Software: 13th International SPIN Workshop, Vienna, …". For the four conferences that were workshops themselves (all that 117,000 real titles have) such
  // a workshop is the event of that acronym → the acronym's key, null for any other: "Computer Security – ESORICS 2019: 5th International Workshop on …" is a workshop held there.
  const WERE_WORKSHOPS = new Set(["ches", "eurocrypt", "pkc", "spin"]);
  const NUMBERED = "(?:\\d{1,2}(?:st|nd|rd|th)|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth)\\s+", CAPITALS = "([A-Z][A-Za-z]*[A-Z][A-Za-z]*)";
  const OWN_WORKSHOP = [
    `^[^:]{3,220}?(?:\\s*-{1,2}\\s*|,\\s*)${CAPITALS}\\s?'?\\s?(?:(?:19|20)\\d{2}|\\d{2})\\s*:\\s*(?:${NUMBERED}(?:(?:Annual|International|European)\\s+){0,2}Workshop\\b(?!\\s+(?:and|at|&)(?:\\s|$))|Workshop on the Theory and Applications? of Cryptographic Techniques\\b)`,
    `^[^:]{3,220}:\\s*${NUMBERED}International\\s+${CAPITALS}\\s+Workshop\\b(?!\\s+(?:and|at|&|on|of|for)(?:\\s|$))`
  ].map((x) => new RegExp(x));
  const ownWorkshop = (text) => { const m = OWN_WORKSHOP[0].exec(text) || OWN_WORKSHOP[1].exec(text); const k = m && !/\b(?:conjunction|co-?located|held (?:at|with))\b/i.test(text) ? squash(m[1]) : ""; return WERE_WORKSHOPS.has(k) ? k : null; };

  // the title of a journal, whole or abbreviated: "International Journal of …", "J. …", "Bulletin of …", "Jurnal …"
  const PERIODICAL_TITLE = /^\W*(?:(?:the|international|int\.?|ieee|acm|ieee\/acm)\s+)*(?:journal\s+(?:of|on|for)\b|j\.\s|(?:transactions|trans\.?|bulletin|bull\.?)\s+(?:of|on)\b|jurnal\b)/i;
  // a word and its abbreviation, or another form of it: the same first letters, or some of its letters in their order from the first to the last ("mgmt", "management")
  function sameWord(a, b) {
    const n = Math.min(a.length, b.length, 5);
    if (n > 2 && a.slice(0, n) === b.slice(0, n)) return true;
    if (a[0] !== b[0] || a.length > 5 || a.at(-1) !== b.at(-1)) return false;
    let i = 0;
    for (const c of b) if (c === a[i]) i++;
    return i === a.length;
  }

  // the words of a venue's names (and aliases), organisations and event words left out
  const vocabOf = (entry) => entry.vocab || (entry.vocab = new Set(entry.extra.flatMap((n) => canonTokens(n.replace(/\([^()]*\)/g, " "), "noOrg"))));

  // Resolve against one source (ccf | core). Returns { entry, rule } | null.
  // What one list makes of a string: { entry, rule, tied }, null when nothing; `tied`: the entry was taken from venues that share a rating, the first of them
  function matchSource(idx, src, p, hint, known) {
    const before = ties, r = matchSourceIn(idx, src, p, hint, known);
    // The acronym in the title of a Springer volume is the event's own: a venue found by the title in front of it that never had that acronym is another one on the same subject —
    // "Multi-Agent Systems: 22nd European Conference, EUMAS 2025" is not AAMAS, whose name boils down to the title
    const volume = r && r.rule !== "acronym" && volumeForm(fold(p.withParens));
    if (volume) {
      const row = Object.getPrototypeOf(r.entry) === Object.prototype ? r.entry : Object.getPrototypeOf(r.entry), side = idx.sources[src][row.kind];
      const has = (x) => [side.abbrs, side.weakAbbrs].some((m) => (m.get(x) || []).includes(row));
      if (![squash(volume.acronym), stripDigits(squash(volume.acronym)), ...volume.acronym.split(/[-/&+*]/).map(squash)].some(has)) return null;
    }
    // A journal found by its abbreviation alone, where the string spells out what the abbreviation stands for: "Journal of Diversity Management (JDM)" is not the Journal of Database Management
    if (r && r.rule === "acronym" && r.entry.kind === "J") {
      const own = squash(r.entry.abbr || ""), m = /^(.*?)\s*\(\s*([^()]*[A-Za-z]{2}[^()]*)\)/.exec(p.withParens);
      const spelled = m && (squash(m[2]) === own ? m[1] : squash(m[1]) === own ? m[2] : null);
      // (only a journal's title says so, not a note — "TPAMI (extension of ICCV 2019)" — and its words may be cut: "IEEE J. Sel. Areas Commun. (JSAC)", "Journal of AI Research (JAIR)")
      if (spelled && PERIODICAL_TITLE.test(fold(spelled))) {
        const vocab = r.entry.extra.flatMap((n) => canonTokens(n, "noOrg"));
        if (canonTokens(spelled, "noOrg").some((w) => w.length > 2 && !vocab.some((v) => sameWord(w, v)))) return null;
      }
    }
    // ... and so is the acronym of a book of proceedings: "Artificial Intelligence in Education: Proceedings of the 16th IMCL Conference" is not AIED, "Foundations of Intelligent
    // Systems: Proceedings of the Eighth International Conference on …, Shenzhen, China, Nov 2013 (ISKE 2013)" not ISMIS
    const book = r && !volume && r.rule !== "acronym" && BOOK_FORM.exec(fold(p.withParens));
    if (book) {
      const named = [...book[1].matchAll(BOOK_ACRONYM)].map((m) => m[1] || m[2]).filter((a) => !ORG.has(a.toLowerCase()) && !NO_ACRONYM.test(a));
      const row = Object.getPrototypeOf(r.entry) === Object.prototype ? r.entry : Object.getPrototypeOf(r.entry), side = idx.sources[src][row.kind];
      if (named.length && !named.some((a) => [side.abbrs, side.weakAbbrs].some((map) => [squash(a), ...a.split(/[-/&+*]/).map(squash)].some((k) => (map.get(k) || []).includes(row))))) return null;
    }
    if (r) r.tied = ties !== before;
    return r;
  }
  // "<title>: Proceedings of the 16th IMCL Conference …", "<title>: Proceedings of the … Conference on …, <place> (ISKE 2013)": the event, and the acronyms it gives itself
  const BOOK_FORM = /^.{6,160}?:\s*(?:Selected |Revised )?(?:Papers (?:of|from)|Proceedings (?:of|from))\s+(.*(?:Conference|Symposium|Workshop|Congress).*)$/;
  const BOOK_ACRONYM = /\b([A-Z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*(?:[-/][A-Z][A-Za-z0-9]*)*)[ -](?:International )?(?:Conference|Symposium|Workshop|Congress)\b|\(([A-Z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*(?:[-/][A-Z][A-Za-z0-9]*)*)[ '-]*(?:19|20)?\d{2}\)/g;
  // does the string hold words that only an unranked event's name, or a companion volume's title, has (aliases.js `shadow`, `text`)?
  const saysShadowText = (idx, text) => { const said = fold(text).toLowerCase(); return idx.shadowTexts.some((x) => said.includes(x.text) && !(x.not && said.includes(x.not))); };

  function matchSourceIn(idx, src, p, hint, known) {
    if (isPublisher(p)) return null;
    // an unranked event named by its own acronym (aliases.js `shadow`)
    const shadowed = (key) => (idx.shadow.get(key) || []).some((w) => !w || fold(p.withParens).toLowerCase().includes(w));
    if (idx.shadow.size && [...acronymSignals(p), ...embeddedSignals(p)].some((x) => shadowed(x.key))) return null;
    // ... and one inside the name, between its first words and its event word: "2012 9th International ISC Conference on Information Security and Cryptology" is the Iranian
    // ISCISC, whose name is Inscrypt's with "ISC" in it. (For a shadow only, which can take a badge away and never give one: an acronym there is no signal of what the event is.)
    if (idx.shadow.size && [...p.withParens.matchAll(/\b(?:International|Annual|Joint|National|Regional)\s+([A-Z][A-Z0-9]{1,9})\s+(?:Conference|Symposium|Workshop|Congress)\b/g)].some((m) => shadowed(squash(m[1])))) return null;
    if (saysShadowText(idx, p.withParens)) return null;
    if (idx.shadowNames.size) { const x = idx.shadowNames.get(literalKey(p.plain)); if (x && !(x.whole && p.truncated) && x.since <= (p.year || 0) && !(x.not && fold(p.withParens).toLowerCase().includes(x.not))) return null; }          // (an unranked event of the name the string spells: "ACM Conference on Computer Graphics and Interactive Techniques" is not the journal "Proceedings of the ACM on …", whose words boil down to the same)
    // (a volume's title in a publisher's series — "Machine Learning - Lecture Notes in Computer Science" — is a book of proceedings, not the journal of that title: the conferences only, and the
    // bare-name guard below still holds, as it does for a string whose type is not known)
    const kinds = p.viaSeries ? (hint === "J" ? [] : ["C"]) : hint ? [hint] : ["J", "C"];          // (a volume of a publisher's series is never the journal, whatever its title says: "Journal of Cryptology - Lecture Notes in Computer Science")
    const sides = kinds.map((k) => idx.sources[src][k]).filter(Boolean);
    if (!sides.length) return null;
    const rawWords = TYPE_WORDS.filter((w) => new RegExp("\\b" + w + "s?\\b", "i").test(p.plain));
    // The acronyms the string names for its event. After the title, set off by a colon, a comma or a dash and followed by its year or nothing ("…, ECML 2005", "…, AAAI 2019", "…, SDM 2019" —
    // not when the string is all capitals, where every word looks like one); and the acronym in a parenthesis or in front of the event word ("(ICS)", "EC '09: Proceedings of …").
    const postTags = [];
    if (/[a-z]{2}/.test(p.withParens)) for (const m of p.withParens.matchAll(/[:;,–—-]\s*([A-Z][A-Z0-9&]{2,9})(?:\s*['’]?\d{2,4})?\s*(?=[,:;.]|$)/g)) postTags.push({ key: squash(m[1]), raw: m[1] });
    const sayKeys = new Set([...acronymSignals(p).filter((sig) => (sig.kind === "lead" && sig.event) || sig.kind === "paren").map((sig) => sig.key), ...postTags.map((t) => t.key)]);
    // venues that share an acronym are told apart by the sponsor the string names: "IFIP SEC 2019" is IFIP's, not the ACM/IEEE Symposium on Edge Computing, whose acronym is the same
    const sponsorsHere = [...ORG].filter((o) => /^[a-z]+$/.test(o) && new RegExp("\\b" + o + "\\b", "i").test(fold(p.withParens)));
    const sponsored = (e) => sponsorsHere.length > 0 && sponsorsHere.every((o) => e.extra.some((n) => new RegExp("\\b" + o + "\\b", "i").test(fold(n))));
    const firstHit = (getter) => {
      for (const side of sides) {
        const d = decide(getter(side), rawWords, false, [sponsored]);
        if (d === "ambiguous") return "ambiguous";
        if (d) return d;
      }
      return null;
    };


    // Springer's series form: "Advances in Cryptology–ASIACRYPT 2009", "Algorithms–ESA 2012: 19th Annual European Symposium, …".
    // The acronym after the dash names the event, whatever series name goes before it ("Advances in Cryptology" is CRYPTO's series
    // title too, but this is not CRYPTO).
    // (the same series, as Springer's colon form prints it: "Theory of Cryptography: 18th International Conference, TCC 2020, Durham, NC …" — the acronym
    // comes after the ordinal and the event word, and may be three letters; the series title shares a word with the venue's name or it proves nothing)
    const colonForm = volumeForm(fold(p.withParens));
    const dashForm = colonForm ? null : /[a-z0-9)] ?[–—−-]{1,2} ?([A-Z][A-Z0-9]{1,9}(?:[-/][A-Z0-9]{1,6})?|[A-Z][a-z0-9]*[A-Z][A-Za-z0-9]{0,9})(?:\s+(?:19|20)\d{2}\b|\s?['’]\d{2}\b|\s9\d(?=:))/.exec(fold(p.withParens));
    const series = dashForm || (colonForm && { 1: colonForm.acronym, index: colonForm.title.length - 1 });
    if (series) {
      const k = squash(series[1]);
      if (idx.shadow.size && shadowed(k)) return null;          // (the acronym of Springer's series form names an unranked event too: "Supercomputing: 29th International Conference, ISC 2014" is not the Information Security Conference)
      const title = canonTokens(fold(p.withParens).slice(0, series.index + 1), "noOrg");
      // The colon form says the subject twice, in the title and after "Conference on". Where not one of those words is in any name of the venue that has the acronym, it is another
      // event with the same letters: "Social Robotics: 14th International Conference, ICSR 2022" is not Software Reuse, "Health Information Science: …, HIS 2024" not Hybrid Intelligent Systems.
      const subject = series === dashForm ? null : [...title, ...canonTokens(colonForm.subject, "noOrg")];
      // A book series of conferences, so only the conference list answers (a journal that happens to share the acronym — "Security and
      // Communication Networks" for SCN, "World Wide Web" for WWW — is not what a series title announces), and only one venue: two that
      // share the acronym are no answer. An acronym that proves nothing on its own is evidence after a dash and in front of a year only
      // when the series title shares a word with the venue's name ("Selected Areas in Cryptography–SAC 2013", not "Applied Computing–SAC").
      for (const side of hint === "J" ? sides : sides.filter((s) => s === idx.sources[src].C)) {
        // (a joint event has the acronyms of both: "ICSOC-ServiceWave 2009")
        const strong = side.abbrs.get(k) || (colonForm && uniq(colonForm.parts.flatMap((x) => side.abbrs.get(x) || []))) || null;
        let list = strong || (side.weakAbbrs.get(k) || []).filter((e) => title.filter((w) => vocabOf(e).has(w)).length * 3 >= (k.length > 2 ? 1 : title.length * 2)) || side.abbrs.get(stripDigits(k));
        // (venues that share the acronym are told apart by the series' title, which names the venue: the one whose words it holds most — "Fast Software Encryption:
        // 23rd International Conference, FSE 2016" is not Foundations of Software Engineering, though its word "Conference" says so)
        if (list && list.length > 1 && title.length >= 2) {
          const score = (e) => title.filter((w) => vocabOf(e).has(w)).length, best = Math.max(...list.map(score));
          if (best > 0) { const top = list.filter((e) => score(e) === best); if (top.length < list.length) list = top; }
        }
        const d = decide(list && list.length ? list : side.abbrs.get(stripDigits(k)), rawWords, true);
        if (d === "ambiguous") break;
        if (d && subject && subject.length && !subject.some((w) => vocabOf(d).has(w))) return null;
        // (a title that is the name of an event of its own — "American Control Conference - ACC'95" — names the acronym of that event: ACC is not CORE's Applied Computing Conference;
        // a series title says no event, and an ACM title that says one says the venue's own words: "… Conference on Programming language design and implementation - PLDI '02")
        if (d && title.length >= 2 && /\b(?:conference|symposium|symposia|workshop|congress|colloquium|meeting)\b/i.test(fold(p.withParens).slice(0, series.index + 1)) && !title.some((w) => vocabOf(d).has(w))) break;
        if (d) return { entry: d, rule: "acronym" };
      }
    }

    // R1/R2: canonical name (curated aliases are indexed as names too). A truncated
    // string only gets the strict variant — weaker variants collide too easily.
    // A volume number with no conference wording ("Information Fusion 50") is a journal:
    // do not name-match it to a conference of the same name.
    const nameSides = !hint && p.hasVolume ? sides.filter((side) => side === idx.sources[src].J) : sides;
    const literal = literalKey(p.plain);
    // (the acronym the string names for its event — "(ICS)", "EC '09: …", "…, SDM 2019" — is the venue that has it; the name the string spells whole is the venue, unless the string names
    // an acronym of another venue: "Human-Computer Interaction (CHI)" is no journal)
    const named = (e) => sayKeys.has(squash(e.abbr || ""));
    const spells = (e) => !!literal && e.extra.some((n) => literalKey(n) === literal) && ![...sayKeys].some((k) => idx.known.has(k) && k !== squash(e.abbr || ""));
    const nameHit = (getter) => {
      const hits = [];
      for (const side of nameSides) {
        const d = decide(getter(side), rawWords, false, [named, spells]);
        if (d === "ambiguous") return "ambiguous";
        if (d) hits.push(d);
      }
      // a journal and a conference can share a canonical key ("Computer Graphics Forum" / "Computer
      // Graphics International"): the boilerplate word the string keeps (forum / international) says which
      if (hits.length > 1) {
        const pick = pickByBoiler(hits, p.plain);
        if (pick) return pick;
        // a journal and a conference of one name ("Computational Visual Media"): the acronym the string names ("… (CVM)") is the conference's
        const named = acronymSignals(p).filter((sig) => sig.kind === "paren" || (sig.kind === "lead" && sig.event));
        const byAcronym = hits.filter((h) => named.some((sig) => squash(h.abbr) === sig.key));
        if (byAcronym.length === 1) return byAcronym[0];
      }
      return hits[0] || null;
    };
    // is the string's whole name (organisations included) one of the forms of this venue's names?
    const exactForm = (hit, tokens, key) => sides.some((side) => (side.first.full.get(tokens[0]) || []).some(({ entry, form }) => entry === hit && form.full.join(" ") === key));
    // the string says "symposium" and this venue's names say "conference" (and never "symposium"), or the like
    // (the names the venue had count for the string's event word, not against it: "Workshop" in them is no clash with a string that says "Workshop")
    const formerOf = (e) => Object.getPrototypeOf(e).former || e.former || [];
    const hasWordAny = (e, w) => hasWord(e, w) || formerOf(e).some((n) => new RegExp("\\b" + w + "(?:s|es)?\\b", "i").test(n));
    const typeClash = (entry) => rawWords.some((w) => !hasWordAny(entry, w)) && TYPE_WORDS.some((w) => !rawWords.includes(w) && hasWord(entry, w));
    // does another venue's name begin with these words, go on ("… Distributed Computing" → "… Distributed Computing Systems")
    // and use the string's own event word ("conference") where the hit does not (the symposium DISC)?
    const continuesBeyond = (sidesNow, mode, tokens, hit) => {
      if (!rawWords.length || rawWords.every((w) => hasWord(hit, w))) return false;
      // (the forms are indexed with and without organisation words; "noAcr" tokens are compared with the latter)
      const m = mode === "noAcr" ? "noOrg" : mode;
      return sidesNow.some((side) => (side.first[m].get(tokens[0]) || []).some(({ entry, form }) => {
        const t = form[m];
        return entry !== hit && t.length > tokens.length && tokens.every((w, i) => t[i] === w) && rawWords.every((w) => hasWord(entry, w));
      }));
    };
    // "… Computer graphics and …": cut after a connective, so the name goes on — what is visible equals no complete
    // name (it is not CGI; it is SIGGRAPH's "… on Computer Graphics and Interactive Techniques"); only the prefix rule may speak
    const danglingStop = p.truncated && (() => { const k = canonTokensKeepStops(p.plain, "full"); return k.length > 0 && STOP.has(k[k.length - 1]); })();
    // a venue that is only a publisher ("ACM, 2011", "IEEE") is a book or report, not "Journal of the ACM"; with the years, ordinals and the cut taken out too
    // ("2019 IEEE", "2023 IEEE 39th …": Scholar's cut-off form of a conference of the IEEE) it still says no more than the publisher —
    // only the two journals titled "Proceedings of the IEEE" / "…National Academy of Sciences" name themselves by it
    // (the journal's own line is short, with a volume: a cut "Proceedings of the IEEE …" is the start of a conference's — CVPR, ICCV …)
    const publisherOnly = ORG.has(squash(p.plain)) || (!(JOURNAL_PROCEEDINGS.test(p.plain.trim()) && (!p.truncated || p.hasVolume)) && (() => { const k = canonTokens(p.plain, "full"); return k.length > 0 && k.every((t) => ORG.has(t)); })());
    // a cut-off string that ends in the acronym of a real venue ("Medical Image Computing and Computer Assisted Intervention− MICCAI
    // 2017 …", Springer's series form) has said its whole name before the acronym: the variant without acronyms may speak too
    const endsInAcronym = p.truncated && (() => {
      const w = fold(p.plain).split(/[^A-Za-z0-9&]+/).filter(Boolean).pop() || "";
      return /^[A-Z][A-Z0-9&]{1,9}$/.test(w) && idx.known.has(w.toLowerCase());
    })();
    const modes = danglingStop || publisherOnly ? [] : p.truncated ? (endsInAcronym ? ["full", "noAcr"] : ["full"]) : ["full", "noOrg", "noAcr"];
    // One or two plain words, no organisation and no conference wording ("Data mining", "Software engineering"): a field or a
    // book, not the conference whose official name merely boils down to them. Only a name that really is those words counts
    // (a curated alias such as "Pacific Graphics", a journal called "Machine Learning").
    const plainWords = contentWords(p.plain);
    const bareString = !hint && plainWords.length <= 2 && !plainWords.some((w) => ORG.has(w)) && plainWords.length === canonTokens(p.plain, "full").length;
    // the acronym a string names for its event — it opens with it ("AAAI'17: …", "SDM 2019 …") or puts it in a parenthesis ("(AAAI-07)", "(ISSTA)") — is the venue's: a name hit
    // that is another venue's, whose own acronym the string does not say ("… Conference on Artificial Intelligence (AAAI-07)" boils down to IJCAI's name), disagrees with it.
    // (the acronyms of other venues that the string only holds — "2025 USENIX Annual Technical Conference (ATC'25)" — are told by the hit's own being in it)
    const ownersOf = (a) => sides.flatMap((side) => [...(side.abbrs.get(a) || []), ...(side.weakAbbrs.get(a) || [])]);
    // (the venues of both lists that have this acronym: a string that names the acronym of a conference only the other list has is not the journal of this list that has the same words)
    const ownersInBoth = (a) => Object.keys(idx.sources).flatMap((sn) => Object.keys(idx.sources[sn]).flatMap((kd) => [...(idx.sources[sn][kd].abbrs.get(a) || []), ...(idx.sources[sn][kd].weakAbbrs.get(a) || [])]));
    const wordsHere = new Set(fold(p.withParens).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
    // ... and a hit whose whole name stands in the string is the venue the string says ("… USENIX Conference on Security Symposium (SEC'17)": the organisation and the name are there)
    const wholeName = (hit) => hit.extra.some((n) => { const w = fold(n.replace(/\([^()]*\)/g, " ")).toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && !STOP.has(x)); return w.length >= 2 && w.every((x) => wordsHere.has(x)); });
    const dashLead = /^([A-Za-z][A-Za-z0-9&/]{1,9})-(?:\d{4}|\d{2})\s*:/.exec(p.plain);          // ("SDM-19: …": AAAI's and others' own form; it vetoes, it does not name the event)
    // the string carries the venue's own acronym as a word
    // (a venue whose acronym is an English word — IFIP's "Networking" — has its acronym in the string only where it is written in capitals: "Networking Conference (WCNC)" says WCNC)
    const saysOwnAcronym = (hit) => {
      const own = squash(hit.abbr || "");
      return own.length >= 2 && (ENGLISH_ACRONYMS.has(own) ? new RegExp("\\b" + own.toUpperCase() + "\\b").test(p.withParens) : wordsHere.has(own) || wordsHere.has(stripDigits(own)));
    };
    // (the venue is not the hit, nor the hit's row in the other list)
    const another = (hit, e) => e !== hit && !(e.src !== hit.src && (squash(e.abbr || "") === squash(hit.abbr || "") || (hit.src === "ccf" ? idx.sameVenue(hit.abbr, e.abbr) : idx.sameVenue(e.abbr, hit.abbr))));
    // (the one acronym in the string's parenthesis is not this venue's, not even with a slip in it: another event with the same words — the "International Conference on Virtual Reality (ICVR)" is not
    // the IEEE's VR, the "Asia-Pacific Conference on Software Engineering, Social Network Analysis and Intelligent Computing (SSAIC)" not APSEC. The acronyms a venue had before are in aliases.js, `also`)
    const strangerSaid = (hit) => {
      if (hit.kind === "J" || !hit.abbr) return false;
      const said = [...p.withParens.matchAll(/\(\s*([A-Za-z][A-Za-z&+-]{1,14})(?:\s*['’]?\s*(?:\d{4}|\d{2}))?\s*\)/g)].map((m) => m[1]).filter((w) => /[A-Z][^A-Z]*[A-Z]/.test(w) && !ORG.has(squash(w)));
      if (said.length !== 1) return false;
      const key = squash(said[0]);
      if (key.length < 3 || ownersInBoth(key).some((e) => !another(hit, e))) return false;
      return ![hit.abbr, ...hit.also].some((a) => slipOf(key, stripDigits(squash(a || ""))));
    };
    const acronymAgrees = (hit) => {
      if (saysOwnAcronym(hit)) return true;
      if (strangerSaid(hit)) return false;
      const named = acronymSignals(p).filter((sig) => (sig.kind === "lead" && sig.event) || sig.kind === "paren");
      if (dashLead) named.push({ key: squash(dashLead[1]) });
      // (an acronym in capitals after the title — "Machine Learning: ECML 2005" — names the event too: the words in front are the series' title, not ICML's)
      // (not the host of a workshop: "ICSE Workshop on Modeling in Software Engineering" is MISE's, whose name says "ICSE" in front of its own event word)
      // (in a string that is all capitals every word looks like an acronym: there the capitals say nothing)
      if (/[a-z]{2}/.test(p.withParens)) for (const sig of embeddedSignals(p)) if (sig.raw && /^[A-Z]{4,}\d*$/.test(sig.raw) && !named.some((x) => x.key === sig.key) && !new RegExp("\\b" + sig.raw + "\\b['’]?\\d*\\s+(?:\\w+\\s+)?(?:workshops?|symposium|symposia|conference|colloquium|meeting|congress)\\b", "i").test(p.withParens)) named.push({ key: sig.key });
      const post = postTags.filter((t) => t.raw !== hit.abbr);          // (after the title: "…: ECML 2005", "…, ICML 2019", "…, SDM 2019"; the hit's own acronym as it is printed is no rival: "… - C&C '05")
      const owned = named.filter((sig) => ownersOf(sig.key).length);
      // (the hit's whole name stands in the string: it is the venue the string says — unless the acronym the string names is another venue's, of either list, whose name stands there too:
      // "International Wireless Communications and Mobile Computing (IWCMC)" is the conference, not the journal that has the same words; the event word and the sponsors are no part of
      // that name — Crossref prints the conference without its "Conference")
      const hereTokens = new Set(canonTokens(p.plain, "noOrg", idx.known));
      const saysName = (e) => e.extra.some((n) => { const t = canonTokens(n.replace(/\([^()]*\)/g, " "), "noOrg", idx.known); return t.length >= 2 && t.every((w) => hereTokens.has(w)); });
      const rivalNamed = named.some((sig) => ownersInBoth(sig.key).some((e) => another(hit, e) && saysName(e)));
      // (an acronym in capitals after the title that is another venue's says the event outright, whatever words of the title are the hit's own: "Data Mining and Knowledge Discovery: PAKDD 2005" is not the journal)
      const postRival = post.some((sig) => ownersInBoth(sig.key).some((e) => another(hit, e)));
      if (wholeName(hit) && !rivalNamed && !postRival) return true;
      return owned.length ? owned.some((sig) => ownersOf(sig.key).includes(hit)) : !(rivalNamed || postRival);
    };
    const rareEventHere = ((/\b(colloquium|congress|forum|summit)\b/i.exec(p.plain) || [])[1] || "").toLowerCase();
    const rawTokensHaveOrg = canonTokens(p.plain, "full").some((w) => ORG.has(w));
    // a name's shape: its words in order, without the sponsors, "proceedings", "the", "annual", "international", editions and years ("conference on multimedia")
    const shape = (s) => fold(String(s)).toLowerCase().replace(/\([^()]*\)/g, " ").replace(/\b\d+(?:st|nd|rd|th)?\b/g, " ").replace(/[^a-z\s]/g, " ").split(/\s+/)
      .filter((w) => w && !ORG.has(w) && !/^(?:proceedings?|proc|of|the|annual|international|intl|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[a-z]+teenth|twentieth|thirtieth|fortieth|fiftieth|twenty|thirty|forty|fifty)$/.test(w)).map(us).join(" ");
    const shapeHere = shape(p.plain);
    const intlJournalWithoutIntl = (e) => e.kind === "J" && /^(?:the\s+)?international\s+journal\b/i.test(e.name) && !/\b(?:international|intl|int)\b/i.test(p.plain);
    // (and the other way round: "International Journal of Machine Learning Research" is not JMLR, "International Journal of Computer Science and Technology" not
    // JCST — a string that says "International Journal" or "Int. J." is not a journal none of whose names says "International")
    const plainJournalForIntl = (e) => e.kind === "J" && /\b(?:international|intl|int)\.?\s+(?:journal|j)\b/i.test(p.plain) && ![e.name, ...e.extra].some((n) => /\b(?:international|intl)\b/i.test(n));
    // ("Frontiers in Computer Science" is Frontiers Media's open-access journal, not Higher Education Press's Frontiers of Computer Science, CCF's FCS: in a
    // journal's "Frontiers" title "in" and "of" are no small words — a string that says "Frontiers in" is not a journal whose names all say "Frontiers of"; a
    // conference's are: ICFHR is "Frontiers in" or "of Handwriting Recognition" alike)
    const frontiersInForOf = (e) => e.kind === "J" && /\bfrontiers\s+in\b/i.test(p.plain) && [e.name, ...e.extra].some((n) => /\bfrontiers\s+of\b/i.test(n)) && ![e.name, ...e.extra].some((n) => /\bfrontiers\s+in\b/i.test(n));
    // (SIAM's journals are "Journal on …": "Journal of Computing" (2009–12) is not SIAM's Journal on Computing, Hindawi's "Journal of Discrete Mathematics" not SIAM's on it —
    // unless the line names the journal's own acronym: "INFORMS: Journal of Computing" is INFORMS's Journal on Computing misprinted)
    const ofForOn = (e) => e.kind === "J" && !saysOwnAcronym(e) && /\bjournal\s+of\b/i.test(p.plain) && !/\bjournal\s+on\b/i.test(p.plain) && [e.name, ...e.extra].some((n) => /\bjournal\s+on\b/i.test(n)) && ![e.name, ...e.extra].some((n) => /\bjournal\s+of\b/i.test(n));
    const otherJournal = (e) => intlJournalWithoutIntl(e) || plainJournalForIntl(e) || frontiersInForOf(e) || ofForOn(e);
    // ("AAAI-23: Thirty-Seventh AAAI Conference on Artificial Intelligence": the acronym in front says the event, and says it again inside the name — the venue's own name has it once)
    const nameBody = (() => {
      const m = /^([A-Za-z][A-Za-z0-9&/]{1,9})\s*['’-]?\s*(?:\d{4}|\d{2})\s*:\s*(.+)$/.exec(p.plain);
      return m && new RegExp("\\b" + m[1].replace(/[^A-Za-z0-9]/g, "") + "\\b", "i").test(m[2]) ? m[2] : p.plain;
    })();
    const seen = new Set();
    let clashing = null;           // the string's whole name is a venue's, with another event word ("Symposium" for a Conference): only if nothing better turns up
    // the series form names its event by the acronym after the dash: when that acronym is a known one and the rule above did not take it
    // (a journal's, or two venues', or a weak one), the name read without it is a guess
    const seriesAcronymKnown = !!series && idx.known.has(squash(series[1]));
    for (const mode of modes) {
      if (mode === "noAcr" && seriesAcronymKnown) continue;
      const tokens = canonTokens(nameBody, mode, idx.known);
      // organisation words / acronyms carry identity ("Communications of the ACM" is not
      // "Communications"): a weakened variant must still be at least two words long
      if (!tokens.length || (mode !== "full" && tokens.length < 2)) continue;
      const key = tokens.join(" "), ukey = tokens.map(us).join(" ");
      if (seen.has(key)) continue;
      seen.add(key);
      let d = nameHit((side) => {
        // (a name that counts only word for word, aliases.js `literal`; with a year after which it is another venue's too, only in a line of an earlier one)
        const said = p.truncated ? null : side.literalNames.get(literal);
        if (said && (said.before === Infinity || (p.year && p.year < said.before))) return [said.entry];
        const base = (bareString ? side.bare : side.names).get(ukey), more = p.hasVolume ? side.volumeNames.get(ukey) : null, whole = p.truncated ? null : side.uncutNames.get(ukey);
        return more || whole ? [...(base || []), ...(more || []), ...(whole || [])] : base;
      });
      // "Human-Computer Interaction 23 (1), 47-99, 2008": two journals boil down to these words ("Proceedings of the ACM on Human-Computer Interaction" is the other) and the string is
      // nothing but them, with a volume: it is the journal whose whole name they are
      if (d === "ambiguous" && p.hasVolume && !bareString && plainWords.length === canonTokens(p.plain, "full").length) d = nameHit((side) => side.bare.get(ukey));
      if (d === "ambiguous") return null;
      // ("AAAI'17: Proceedings of the Thirty-First AAAI Conference on Artificial Intelligence" boils down, once its acronyms are taken out, to the words of IJCAI's name)
      if (d && !acronymAgrees(d)) continue;
      // ("Journal of Knowledge Management" is Emerald's, not IGI's International Journal of Knowledge Management; Scholar prints a journal's whole title, so a
      // journal whose name begins "International Journal" is not met without the word — "Int." and "Intl" count as the word)
      if (d && d !== "ambiguous" && otherJournal(d)) continue;
      // (a string that says "Joint" is not a venue whose names never do: the "Joint Symposium on Parallel Processing" of Japan is neither ICPP nor IPDPS)
      if (d && d !== "ambiguous" && /\bjoint\b/i.test(p.plain) && !hasWord(d, "joint")) continue;
      // (a name that is one word once its sponsor is dropped — IFIP's "Networking Conference", IEEE's "Visualization Conference" — is not met by an event of another
      // shape without the sponsor or the acronym: "International Conference on Networking" is ICN, "International Conference Visualisation" London's VIZ. An event of the
      // name's own shape is the venue ("international conference on Multimedia" is ACM's title for MM, "International Symposium on Multimedia" IEEE's ISM), and a string
      // with no event word is the venue's short name ("Proceedings Visualization'93")
      if (d && d !== "ambiguous" && tokens.length === 1 && rawWords.length && !rawTokensHaveOrg && !saysOwnAcronym(d) && ![d.name, ...d.extra, ...formerOf(d)].some((n) => shape(n) === shapeHere)) continue;
      // (an IEEE region's conference is that region's: "IEEE Region 5 Conference" is not TENCON, Region 10's)
      if (d && d !== "ambiguous" && /\bregion\s+\d+/i.test(p.plain) && [d.name, ...d.extra].some((n) => /\bregion\s+\d+/i.test(n)) && ![d.name, ...d.extra].some((n) => (/\bregion\s+(\d+)/i.exec(n) || [])[1] === (/\bregion\s+(\d+)/i.exec(p.plain) || [])[1])) continue;
      // (a congress, a colloquium, a forum or a summit is an event of its own kind — Scholar swaps conference, symposium and workshop, not these, as the cut-name rule
      // knows too: "IEEE International Congress on Big Data" is the BigData Congress, not IEEE BigData; "International Congress on Image and Signal Processing" is CISP)
      if (d && d !== "ambiguous" && rareEventHere && !hasWordAny(d, rareEventHere)) continue;
      // (and the other way round: a string that does not say "Joint" is not a venue only whose names that do boil down to its words — "Annual conference on artificial
      // intelligence" (KI 2010) is not IJCAI, "International Conference on Biometrics (ICB)" not IJCB; a venue's names without the word still find it)
      if (d && d !== "ambiguous" && !/\bjoint\b/i.test(p.plain) && hasWord(d, "joint") && !idx.jointFree(d).has(ukey) && !idx.jointFree(d).has(key) && !saysOwnAcronym(d)) continue;          // (its own acronym in the string says it: "Artificial Intelligence: IJCAI 2005")
      // (a subject is not the event that an `exact` name says: "Multimedia Information Retrieval" and "Data Communications" are books and fields, "Conference on Multimedia Information Retrieval" is ICMR)
      if (d && d !== "ambiguous" && !EVENT_WORD.test(p.plain) && (idx.needsEvent(d, key) || idx.needsEvent(d, ukey)) && !saysOwnAcronym(d)) continue;
      // ("Journal" alone is not "Journal of the ACM": a one-word string only meets a journal's name that is that one word whole, not the rest of a name that lost its organisation)
      if (d && d !== "ambiguous" && d.kind === "J" && tokens.length < 2 && !d.extra.some((n) => canonTokens(n.replace(/\([^()]*\)/g, " "), "full").join(" ") === key)) continue;
      // ("International Security" is a political-science journal, not the USENIX Security Symposium: one content word with "international" or "annual"
      // in front and no event word at all names a field, whatever one-word form a venue's name boils down to)
      if (d && mode === "full" && tokens.length === 1 && !rawWords.length && /\b(?:international|intl|annual)\b/i.test(p.plain) && !hasWord(d, "international") && !hasWord(d, "annual")) continue;
      // A name read without its organisation or acronym (the venue's own forms are indexed that way too) is weaker evidence: "ACM
      // symposium on Cloud computing" is not the IEEE conference on Cloud Computing (CORE lists only that one) — the string's event
      // word must not contradict the venue's own
      if (d && typeClash(d)) {
        // ("IEEE International Symposium on Neural Networks" boils down to the words of the IEEE Joint Conference on them, but the
        // symposium ISNN says "symposium" itself — which the looser variants find)
        if (mode === "full" && exactForm(d, tokens, key) && !clashing) clashing = { d, mode, tokens };
        continue;
      }
      // Scholar cut the name right here ("… Conference on Distributed Computing …") and the string says "conference" while this
      // venue is a symposium: a venue whose longer name goes on the same way and does say "conference" is the better reading —
      // the prefix rule below decides between them
      if (d && p.truncated && continuesBeyond(sides, mode, tokens, d)) continue;
      if (d) return { entry: d, rule: "name", weak: mode !== "full" };          // (weak: read once the organisation or an acronym of the string was left out)
    }

    // (not for an event word the rewrite of an inverted title made up: "Software Engineering, 2010 IEEE 32nd …" is no more the IEEE Software Engineering Workshop than the conference)
    if (clashing && !p.inventedEvent && !(p.truncated && continuesBeyond(sides, clashing.mode, clashing.tokens, clashing.d))) return { entry: clashing.d, rule: "name", clashed: true };          // (clashed: the event word of the string is not the venue's — a weak whole name)

    // R2b: same words, different order (journals: "Audio, Speech, and Language Processing, IEEE Transactions on")
    if (!p.truncated) {
      const bag = canonTokens(p.plain, "noOrg");
      if (bag.length >= 3) {
        const bkey = uniq(bag).sort().join(" ");
        const d = nameHit((side) => side.bags && side.bags.get(bkey));
        if (d && d !== "ambiguous" && !otherJournal(d) && acronymAgrees(d)) return { entry: d, rule: "name" };
      }
    }

    // R3: acronym signals
    const signals = acronymSignals(p);
    const confSide = idx.sources[src].C;
    const spelledEvent = /\b(?:symposium|symposia|conference|workshop|congress|colloquium|meeting)\b/i.test(p.plain);
    // "Conference on Supercomputing (SC)" is SC; "USDOE Office of Science (SC)" is not: a one- to three-letter acronym in a parenthesis
    // only counts when at least half of what else the string says is among the venue's own words (a "Working Conference …" or a
    // stray "15 pp." may add a few of its own)
    const ownWordShare = (entry, words) => words.filter((w) => vocabOf(entry).has(w)).length * 2 >= words.length;
    const ownWordsOnly = (entry) => ownWordShare(entry, canonTokens(p.plain, "noOrg"));
    // A string whose parenthesis names another event by an acronym of its own — "ACM SIGIR International Conference on Theory of Information Retrieval (ICTIR)" — is not
    // the venue whose sponsor's name or acronym stands in front ("SIGIR"): unless the parenthesis holds an acronym of the venue itself
    const parenContradicts = (entry) => {
      if (!spelledEvent) return false;
      for (const m of p.withParens.matchAll(/\(([A-Z][A-Za-z0-9&/-]{2,14})(?:\s*['’]?\d{2,4})?\)/g)) {
        const P = m[1];
        if ((P.match(/[A-Z]/g) || []).length < 2) continue;
        const parts = P.split(/[-/]/).filter(Boolean).concat([P]);
        if (!parts.some((x) => sides.some((side) => (side.abbrs.get(squash(x)) || []).includes(entry) || (side.weakAbbrs.get(squash(x)) || []).includes(entry)))) return true;
      }
      return false;
    };
    // two venues share the acronym ("FSE": the Foundations of Software Engineering and Fast Software Encryption): the words of the string that are not the acronym say which —
    // the one whose own words they all are ("Proceedings of the ACM on Software Engineering 1 (FSE)")
    const byContext = (key) => {
      const words = canonTokens(p.plain, "noOrg", idx.known).filter((w) => w !== key && w !== stripDigits(key));
      if (words.length < 2) return "ambiguous";
      const covering = uniq(sides.flatMap((side) => side.abbrs.get(key) || [])).filter((e) => words.every((w) => vocabOf(e).has(w)));
      return covering.length === 1 ? covering[0] : "ambiguous";
    };
    // an acronym in a parenthesis after a name of its own — "International Conference on Electronics, Computers and Artificial Intelligence (ECAI)", "Innovations in Power and Advanced Computing
    // Technologies (i-PACT)" — is the acronym of another event unless more than half of the words in front of the parenthesis are the venue's own; abbreviations with a full stop
    // ("Des.", "Autom.") count by their start; endings and doubled letters are no difference; the same venue of the other list lends its words too
    const jointEvent = (part, raw) => {          // (not for a joint event, "(EMNLP-IJCNLP)", "(DASC/PiCom/CBDCom)": two or more of the parts look like acronyms; "(i-PACT)" has one)
      if (!part || !raw) return false;
      const inside = (p.withParens.match(/\(([^()]*)\)/g) || []).find((x) => x.includes(raw));
      return !!inside && inside.slice(1, -1).split(/[-–/,;]+/).map((x) => x.trim().replace(/['’]?\d{2,4}$/, "")).filter((x) => x.length >= 2 && (x.match(/[A-Z]/g) || []).length >= 2).length >= 2;
    };
    const parenNameIsAnotherVenueOf = (raw, key, d, fallback) => {
      if (!d || d === "ambiguous") return false;
      const open = raw ? p.withParens.search(new RegExp("\\(\\s*" + raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))) : -1;
      if (open < 0 && !fallback) return false;                                        // (an acronym that stands in no parenthesis is not this case)
      const before = (open > 0 ? p.withParens.slice(0, open) : p.withParens.split("(")[0]).split(")").pop();          // (the name of this parenthesis: after an earlier one — "… (CSE) and … Ubiquitous Computing (EUC)")
      if (/(?:^|[^\d])\d{1,3}\s*$/.test(before)) return false;          // (a volume in front of the parenthesis: a journal's line with its track — "Proceedings of the ACM on Programming Languages 3 (POPL)"; a year is no volume: "… Counseling 2019 (ISGC 2019)")
      const words = canonTokens(before, "noOrg", idx.known).filter((w) => w !== key && w !== stripDigits(key));
      if (words.length < 2) return false;
      const dotted = new Set((before.match(/[A-Za-z]{2,}\./g) || []).map((x) => squash(x)));
      const owners = [d, ...Object.keys(idx.sources).flatMap((sn) => Object.keys(idx.sources[sn]).flatMap((kd) => (idx.sources[sn][kd].abbrs.get(key) || []).filter((e) => e.src !== d.src && (String(e.abbr).toLowerCase() === String(d.abbr).toLowerCase() || (d.src === "ccf" ? idx.sameVenue(d.abbr, e.abbr) : idx.sameVenue(e.abbr, d.abbr)))))) ];
      const own = words.filter((w) => owners.some((e) => vocabOf(e).has(w) || [...vocabOf(e)].some((v) => stemOf(v) === stemOf(w) || (dotted.has(w) && v.startsWith(w))))).length;
      if (own * 2 <= words.length) return true;
      // the venue's own name begins the words and they go on with "and" and more words, with nothing to set the rest off: "International Conference on Image Processing and Robotics (ICIP)"
      // is another event's name, not IEEE's ICIP (a theme after a colon, a dash or a full stop — "… Software Engineering: Software Engineering in Practice (ICSE-SEIP)" — is a subtitle)
      const text = fold(before);
      const runsOn = (e) => e.extra.some((n) => {
        const t = canonTokens(n.replace(/\([^()]*\)/g, " "), "noOrg", idx.known);
        return t.length >= 2 && words.length > t.length && t.every((w, i) => words[i] === w) && new RegExp("(?:\\band|&)\\s+" + words[t.length].replace(/[^a-z0-9]/g, "") + "\\b", "i").test(text);
      });
      return !/[:;]|\s[–—-]\s|\.\s/.test(before) && owners.some(runsOn);
    };
    // the acronym as printed names its own venue: "C&C" is Creativity and Cognition, not Compiler Construction ("CC") — unless the lists say the two spellings are one venue ("S&P", "SP")
    const rawNamesVenue = (raw, k, d) => {
      if (!raw || raw.includes("&") === (d.abbr || "").includes("&")) return true;          // (only an ampersand set the two apart: "ASP-DAC" and "ASPDAC" are one venue)
      const exact = Object.keys(idx.sources).flatMap((sn) => Object.keys(idx.sources[sn]).flatMap((kd) => (idx.sources[sn][kd].abbrs.get(k) || []).filter((e) => String(e.abbr).toLowerCase() === raw.replace(/['’]?\d+:?$/, "").toLowerCase())));
      return !exact.length || exact.some((e) => e === d || e.abbr === d.abbr || (e.src !== d.src && (d.src === "ccf" ? idx.sameVenue(d.abbr, e.abbr) : idx.sameVenue(e.abbr, d.abbr))));
    };
    for (const { key, part, kind, issue, raw } of signals) {
      if (issue && !(idx.sources[src].J && idx.sources[src].J.abbrs.has(key))) continue;
      // (the venue whose acronym is spelled as the string spells it comes first: "CC 2019" is Compiler Construction, not "C&C", which squashes alike)
      const exactHere = raw && !part ? uniq(sides.flatMap((side) => (side.abbrs.get(key) || []).filter((e) => e.abbr === raw))) : [];
      let d = exactHere.length === 1 ? exactHere[0] : part ? (confSide && sides.includes(confSide) ? decide(confSide.abbrs.get(key), rawWords) : null) : firstHit((side) => side.abbrs.get(key));
      if (d === "ambiguous" && !part) d = byContext(key);
      // (a parenthesised acronym after a name that is another venue's: two or more other words, none of them this venue's own — see the
      // buried acronyms below — in a string that spells out an event; a journal's abbreviated name before its track, "Proc. ACM Program. Lang. 6 (POPL)", does not)
      const nameIsAnotherVenues = kind === "paren" && spelledEvent && d && d !== "ambiguous" && (() => {
        const others = canonTokens(p.plain, "noOrg", idx.known).filter((w) => w !== key && w !== stripDigits(key));
        return others.length >= 2 && !others.some((w) => vocabOf(d).has(w));
      })();
      // (an acronym in front of a name that says what the event is about — "ITS '14: ACM International Conference on Interactive Tabletops and Surfaces" — is that venue's only if its
      // own words are among them: not CORE's ITS, the Intelligent Tutoring Systems; a theme or a note after the name — "DiGRA 2007 Conference: Situated Play" — is no name)
      const subjectIsAnotherVenues = kind === "lead" && d && d !== "ambiguous" && (() => {
        const m = /\b(?:conference|symposium|symposia|workshop|congress|colloquium|meeting)\s+(?:on|of|for)\s+(?:the\s+)?([^,:;(]+)/i.exec(p.plain);
        // (a name that ends with its event word — "ACE '17: Proceedings of the Nineteenth Australasian Computing Education Conference" — says what it is about before it)
        const m2 = !m && /^(?:.*?:\s*)?(.+?)\s+(?:conference|symposium|symposia|workshop|congress|colloquium|meeting)\b/i.exec(p.plain);
        const subject = m ? canonTokens(m[1], "noOrg", idx.known).filter((w) => w !== key && w !== stripDigits(key)) : m2 ? canonTokens(m2[1], "noOrg", idx.known).filter((w) => w !== key && w !== stripDigits(key)) : [];
        // (the same venue in the other list — CCF lists RAID under its old name, CORE under the new one — not another venue that squashes to the same acronym: "C&C" is not "CC")
        const owners = [d, ...Object.keys(idx.sources).flatMap((sn) => Object.keys(idx.sources[sn]).flatMap((kd) => (idx.sources[sn][kd].abbrs.get(key) || []).filter((e) => e.src !== d.src && (String(e.abbr).toLowerCase() === String(d.abbr).toLowerCase() || (d.src === "ccf" ? idx.sameVenue(d.abbr, e.abbr) : idx.sameVenue(e.abbr, d.abbr))))))];
        return subject.length >= 2 && !subject.some((w) => owners.some((e) => vocabOf(e).has(w)));
      })();
      // (a parenthesised acronym after a name of its own — "International Conference on Electronics, Computers and Artificial Intelligence (ECAI)", "Innovations in Power and Advanced Computing
      // Technologies (i-PACT)" — is the acronym of another event unless more than half of the words in front of the parenthesis are the venue's own; abbreviations with a full stop
      // ("Des.", "Autom.") count by their start; the same venue of the other list lends its words too)
      const parenNameIsAnotherVenue = kind === "paren" && !jointEvent(part, raw) && parenNameIsAnotherVenueOf(raw, key, d, true);
      if (d && d !== "ambiguous" && !nameIsAnotherVenues && !parenNameIsAnotherVenue && !subjectIsAnotherVenues && rawNamesVenue(raw, key, d) && !(kind === "paren" && key.length <= 3 && !ownWordsOnly(d)) && !(kind !== "paren" && parenContradicts(d))) return { entry: d, rule: "acronym" };
    }
    // Acronym buried in a sentence: only when little else is said ("… SIGCOMM 2008 conference on
    // Data communication"), and never for journals — otherwise "NIPS-2010 deep learning and
    // unsupervised feature learning" workshops would inherit NeurIPS.
    // ("Nijmegen: ICIS" is a place and a publisher — an institute's report series — not the conference called ICIS)
    const placeAndPublisher = /^[A-Z][A-Za-z.'’-]+(?: [A-Z][A-Za-z.'’-]+){0,2}:\s/.test(p.plain) && !CONF_SIGNAL.test(p.plain);
    if (hint !== "J" && !placeAndPublisher) {
      const content = canonTokens(p.plain, "noOrg", idx.known);
      const room = CONF_SIGNAL.test(p.plain) ? 3 : 1;   // a bare "IEEE INFOCOM" says little else
      // what the event is about, in the string's own words: "… International Conference on Theory of Information Retrieval" — three words or more, one of them not the venue's own, are the
      // name of another event under the sponsor's acronym (ACM SIGIR's ICTIR is no SIGIR), where the same words beside the acronym ("IEEE INFOCOM 2016 - … Conference on Computer Communications") are its own
      const subject = (() => { const m = /\b(?:conference|symposium|symposia|workshop|congress|colloquium|meeting)\s+(?:on|of|for)\s+(?:the\s+)?([^,:;(.…]+)/i.exec(fold(p.plain)); return m ? canonTokens(m[1], "noOrg") : []; })();
      const subjectIsNotOwn = (d, key) => { const words = subject.filter((w) => w !== key); if (words.length < 3) return false; const own = new Set([...vocabOf(d)].map(stemOf)); return words.some((w) => !own.has(stemOf(w))); };          // (the acronym itself, "… Computer Design ICCD'93", is no word of the subject)
      for (const { key, raw } of embeddedSignals(p)) {
        const hits = confSide && confSide.abbrs.get(key);
        const left = content.filter((t) => t !== key && t !== String(raw || "").toLowerCase());          // (the acronym, with its year glued on or not)
        if (p.hasIssue && !CONF_SIGNAL.test(p.plain) && !left.length && !idx.sources.ccf.J.abbrs.has(key)) continue;          // (nothing but an acronym and a volume with an issue — "IEEE MICRO 15 (1)" — is a periodical's title, not an event)
        if (hits && left.length <= room) {
          const d = decide(hits, rawWords);
          // Scholar cut the name after the acronym and the words that did get through are not the venue's own ("ACM SIGCSE conference on
          // Innovation and …" is ITiCSE, not the SIGCSE symposium): the name goes on, so the prefix rule below may read it
          // Two or more other words, none of them the venue's own, are the name of something else: "International Symposium on Wearable Computers
          // (ISWC)" is not the Semantic Web conference of that acronym (a single stray word — "ACL-08: HLT", "VLDB Endowment" — proves nothing)
          // (a line that ends in a volume and an issue is a journal's unless what stands beside the acronym is the venue's own: "PLOS Biology 3 (9)" is not the workshop PLOS, "VLDB Endowment 8 (7)" is VLDB)
          // (and one word will do where the event word is not the venue's either: "ACM SIGGRAPH symposium on Videogames" is Sandbox, SIGGRAPH is no symposium)
          const sponsorOnly = d && d !== "ambiguous" && typeClash(d) && subject.filter((w) => w !== key).some((w) => !new Set([...vocabOf(d)].map(stemOf)).has(stemOf(w)));
          const foreign = d && d !== "ambiguous" && (sponsorOnly || (spelledEvent && left.length >= 2 && !left.some((w) => vocabOf(d).has(w))) || (d && d !== "ambiguous" && subjectIsNotOwn(d, key)) || namedElsewhere(key, left, d) || parenNameIsAnotherVenueOf(raw, key, d, false) || (p.hasIssue && !CONF_SIGNAL.test(p.plain) && left.length >= 1 && !left.every((w) => vocabOf(d).has(w))));          // (no entry to judge — "ambiguous", or none — is no foreign one)
          if (d && d !== "ambiguous" && !foreign && rawNamesVenue(raw, key, d) && !parenContradicts(d) && !(p.truncated && !left.every((w) => vocabOf(d).has(w)))) return { entry: d, rule: "acronym" };
        }
      }
    }

    // the acronym and what is left of the string begin a name that is another venue's, in either list ("ACM SIGGRAPH Asia 7 (2)": SIGGRAPH Asia is not SIGGRAPH)
    function namedElsewhere(key, left, hit) {
      if (!left.length) return false;
      for (const srcName of Object.keys(idx.sources)) for (const kind of Object.keys(idx.sources[srcName])) {
        for (const { entry, form } of idx.sources[srcName][kind].first.noOrg.get(key) || []) {
          if (entry === hit || squash(entry.abbr || "") === squash(hit.abbr || "")) continue;
          const rem = form.noOrg.slice(1);
          if (rem.length && (left.slice(0, rem.length).join(" ") === rem.join(" ") || rem.slice(0, left.length).join(" ") === left.join(" "))) return true;
        }
      }
      return false;
    }

    // R4: Scholar cut the name short with "…": accept a unique entry that begins with what is left.
    const R = canonTokens(p.plain, "full");
    const visibleWords = p.plain.split(/\s+/).filter(Boolean).length;
    const visibleContent = R.filter((t) => !ORG.has(t)).length;          // (the words of the visible start that are no sponsor: "… IFIP/IEEE International Conference on …" shows none)
    const visibleRaw = new Set(fold(p.plain).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));          // (every word of it as written, for aliases.js `reach`)
    if (p.truncated && R.length >= 1 && (R.length >= 3 || visibleWords >= 6)) {
      // a start the curators read as one venue although others begin the same way (aliases.js `starts`)
      const named = firstHit((side) => side.starts.get(startKey(p.plain)));
      if (named && named !== "ambiguous") return { entry: named, rule: "prefix" };
      const rawOrgWords = fold(p.plain).toLowerCase().split(/[^a-z0-9]+/).filter((t) => ORG.has(t));
      const rawHasOrg = rawOrgWords.length > 0;
      // The loose pass leaves the organisations out on both sides, so "ACM SIGSAC Workshop on Programming Languages and …" reads like
      // the SIGOPS workshop (PLOS). A special interest group that the venue's names never mention is the string's own, and the two
      // common words left are not enough: a rare one (the way "Architectural …" is ASPLOS) must carry the claim.
      const sigWords = rawOrgWords.filter((t) => /^sig/.test(t));
      // a colloquium, a congress or a forum is not a "Conference on …" that merely begins with the same words (CISSE is not ICISSP); the
      // ordinary event words are left out here — Scholar swaps conference, symposium and workshop for one another more than it should
      const rareEvent = ((/\b(colloquium|congress|forum|summit)\b/i.exec(p.plain) || [])[1] || "").toLowerCase();
      const sigContradicts = (entry) => sigWords.some((s) => !entry.extra.some((n) => fold(n).toLowerCase().includes(s)));
      // if Scholar cut the name right after a connective, that connective must agree
      const rawKeep = canonTokensKeepStops(p.plain, "full");
      const trailingStops = [];
      for (let i = rawKeep.length - 1; i >= 0 && STOP.has(rawKeep[i]); i--) trailingStops.unshift(rawKeep[i]);
      // The candidates are the venues, seen through the names that begin with what is visible: the event words and "annual" of a name
      // that did not match (a historical alias, the other list's wording) say nothing about this string.
      const through = (found, short) => Array.from(found, ([entry, names]) => Object.create(entry, { extra: { value: names }, short: { value: !!short } }));
      const prefixPass = (mode, listSides = sides) => {
        const Rm = canonTokens(p.plain, mode);
        const found = new Map(), jointOnly = new Set(), short = new Map();
        // One content word says too little ("… the IEEE Computer and …" is INFOCOM, not CCS; "Principles of …"
        // is PODC, PODS or POPL) unless the word is rare among venue names ("Architectural …" is ASPLOS).
        if (!Rm.length || (Rm.length < 2 && (idx.df.get(Rm[0]) || 0) > 5)) return [];
        for (const side of listSides) {
          for (const { entry, form } of side.first[mode].get(Rm[0]) || []) {
            const t = form[mode];
            // an entry whose whole name is what is visible is a candidate too: "… International Conference on
            // Software Engineering 1 …" is ICSE as much as it begins SEKE ("… and Knowledge Engineering")
            if (form.noPrefix || !(t.length >= Rm.length && Rm.every((w, i) => t[i] === w))) continue;
            const jointLacking = joint ? !hasWord(entry, "joint") : form.needsJoint;
            if (joint && jointLacking) continue;
            if (rareEvent && !hasWord(entry, rareEvent)) continue;
            if (mode === "noOrg" && sigWords.length && sigContradicts(entry) && !Rm.some((w) => (idx.df.get(w) || 0) <= 5)) continue;
            if (trailingStops.length) {
              const ts = form[mode === "full" ? "kfull" : "knoOrg"];
              const at = ts.findIndex((w, i) => !STOP.has(w) && ts.filter((x, j) => j <= i && !STOP.has(x)).length === Rm.length);
              if (at < 0 || trailingStops.some((w, k) => ts[at + 1 + k] !== w)) continue;
            }
            // (a start that stops before the word that tells this venue from the many that begin the same way — "… Conference on Computational Intelligence and …" —
            // is any of them: aliases.js `reach`. The venue stays a rival, as a "Joint" one does: a start it shares is claimed by none. Only a venue the start fits
            // otherwise: one whose event word or connective the string contradicts is no rival — "… Symposium on Software Engineering for …" is SEAMS, not CSEET's start)
            if (entry.reach && !entry.reach.some((w) => visibleRaw.has(w))) { short.set(entry, [...(short.get(entry) || []), form.raw]); continue; }
            if (jointLacking) { jointOnly.add(entry); continue; }          // (a name that fits but says "Joint", which the string does not: a rival, never the answer)
            found.set(entry, [...(found.get(entry) || []), form.raw]);
          }
        }
        // (a start that a "Joint" venue's name begins too, which the string is not — it does not say "Joint" — is a start other venues share: claimed by none.
        // "… International Conference on Natural Language …" begins IJCNLP's name as much as INLG's, and ICON's, which no list has)
        if ([...jointOnly].some((e) => !found.has(e))) return [];
        // (… and so is one a venue's name begins before its `reach` word: a rival, to the other list's reading too, that the choice below may pass over for a venue
        // whose event words the string has — "… Annual Meeting of the Special Interest Group on …" is SIGdial, whatever SIGMOD's name begins — but never picks)
        return through(found).concat(through([...short].filter(([e]) => !found.has(e)), true));
      };
      // strict pass first (organisation words must agree), then a looser one without them
      // "annual" in the string is an event word too: when several venues begin with what is left, only those that call
      // themselves annual stay ("Annual International Conference on the Theory and Applications of …" is EUROCRYPT, not SAT)
      const annual = /\bannual\b/i.test(p.plain);
      // "Annual Joint Conference of the IEEE Computer and …" is INFOCOM, not the IEEE Computer and Information Technology
      // conference: "joint" says what kind of event it is, so a venue that never calls itself joint is not a candidate for it
      // (and INFOCOM's curated "Annual Joint Conference of the IEEE Computer and Communications Societies" is not one for
      // "IEEE … Conference on Computer and …")
      const joint = /\bjoint\b/i.test(p.plain);
      const decideHere = (list) => {
        let x = decide(list, rawWords, true);
        // (the annual narrowing keeps a rival that stops short of its `reach` word: it cannot be told from the "annual" one, so it stays in the way — "7th Annual … Conference on
        // Computer Science …" is no CSL badge while FedCSIS's start fits it too)
        if (x === "ambiguous" && annual) { const only = list.filter((e) => e.short || hasWord(e, "annual")); if (only.some((e) => !e.short)) x = decide(only, rawWords, true); }
        return x && x.short ? "ambiguous" : x;
      };
      const readBy = (listSides) => {
        let x = decideHere(prefixPass(rawHasOrg ? "full" : "noOrg", listSides));
        if (!x && rawHasOrg) x = decideHere(prefixPass("noOrg", listSides));
        return x;
      };
      let d = readBy(sides);
      // The other list reads the same visible words too: a venue that only this list has is not "the only one" they fit.
      // Another venue there, or several, and nothing is claimed (an agreeing reading, or none at all, leaves the claim alone).
      const otherSides = kinds.map((k) => idx.sources[src === "ccf" ? "core" : "ccf"][k]).filter(Boolean);
      const sameAs = (a, b) => squash(a.abbr || a.name) === squash(b.abbr || b.name) || (a.src === "ccf" ? idx.sameVenue(a.abbr, b.abbr) : idx.sameVenue(b.abbr, a.abbr));
      if (d && d !== "ambiguous") {
        const rival = readBy(otherSides);
        // (a rival whose event word is not the string's — a symposium for a "Conference on …" — is no other reading of it: where the visible start says what the event is about,
        // in two words at least; a cut that shows the sponsors and the event words only — "… IFIP/IEEE International Conference on …" — fits any of their venues)
        if (rival === "ambiguous" || (rival && !sameAs(d, rival) && !(typeClash(rival) && visibleContent >= 2))) d = null;
      }
      // nothing usable because one common word is all that is left ("… annual international symposium on computer …" is ISCA, not
      // the IEEE Computer Security Foundations Symposium): the event words before it must begin one venue's name, in that order
      if (!d) {
        const seq = rawSeq(p.plain);
        if (seq.length >= 4) {
          // `wide`: the other list's reading also sees the names that do not begin with an organisation where the string's first word is one
          // ("ACM … Distributed Computing …" has the IEEE's DCOSS as a rival too); the claim itself is only ever made from the first-word bucket
          const seqCandidates = (listSides, wide) => {
            const found = new Map();
            const Rno = canonTokens(p.plain, "noOrg");
            for (const side of listSides) {
              for (const { entry, form } of [...(side.first.full.get(R[0]) || []), ...(wide && Rno.length ? side.first.noOrg.get(Rno[0]) || [] : [])]) {
                // (the bucket is the string's first word, an organisation when it begins with one: "ACM/IEEE …" is not the ACM's CIKM, and
                // "ACM SIGPLAN …" is not the ACM/IEEE ICSE — every organisation the string names must be among the form's own)
                if (!form.noPrefix && form.seq.length >= seq.length && seq.every((w, i) => form.seq[i] === w) && !(joint ? !hasWord(entry, "joint") : form.needsJoint) &&
                  R.every((w) => !ORG.has(w) || form.full.includes(w))) found.set(entry, [...(found.get(entry) || []), form.raw]);          // (a venue whose `reach` word is not visible is a candidate here too: a rival, never the answer — below)
              }
            }
            let list = through(found);
            // ISCA calls itself the annual symposium, IFIP Performance does not
            if (list.length > 1 && annual) list = list.filter((e) => hasWord(e, "annual"));
            return list;
          };
          const cands = seqCandidates(sides);
          d = cands.length === 1 && !(cands[0].reach && !cands[0].reach.some((w) => visibleRaw.has(w))) ? cands[0] : null;      // one venue, not "same rating, pick any": the tooltip names it (and not one whose `reach` word the start stops before)
          // The other list reads the same words too: a venue that only one list has is not "the only one" it fits ("… Conference on
          // Computational …" is COLING to CCF, but CORE also has ICCSA, ICCCI …). Unless it is the same venue, nothing is claimed.
          if (d) {
            const other = src === "ccf" ? "core" : "ccf";
            const rivals = seqCandidates(kinds.map((k) => idx.sources[other][k]).filter(Boolean), true);
            const same = (a, b) => squash(a.abbr || a.name) === squash(b.abbr || b.name) || (a.src === "ccf" ? idx.sameVenue(a.abbr, b.abbr) : idx.sameVenue(b.abbr, a.abbr));
            if (rivals.some((r) => !same(d, r))) d = null;
          }
        }
      }
      // The cut came inside a parenthesis that names the event ("IEEE Symposium on Information Visualization (InfoVis' 99 …"): a venue that is
      // not called that is not it, however well its name begins the same way
      if (d && d !== "ambiguous") {
        const open = /\(\s*([A-Za-z][A-Za-z0-9&-]{2,11})\b[^)]*$/.exec(p.withParens);
        const named = open && squash(open[1]);
        if (named && named !== squash(d.abbr) && stripDigits(named) !== squash(d.abbr) && !idx.sameVenue(named, squash(d.abbr))) return null;
        return { entry: d, rule: "prefix" };
      }
      return null;
    }

    // R5: the string is a known name plus a subtitle ("…: Human Language Technologies")
    if (R.length >= 3) {
      const found = [];
      // where the visible words of the known name end, in the text: what follows must be a subtitle — set off by a colon, a dash, a comma, a full stop or a parenthesis — and not words that
      // go on with the name ("… Interactive Techniques in Australasia and South East Asia" is GRAPHITE, "… Information Retrieval in the Asia Pacific Region" is SIGIR-AP, "Data Mining and
      // Knowledge Discovery Handbook" is a book: a longer name of another event, not a subtitle of this one)
      const setOff = (tokens, acronymSaid) => {
        const text = fold(p.plain);
        let k = 0, lastEnd = -1, nextStart = text.length;
        for (const m of text.matchAll(/[A-Za-z0-9]+/g)) {
          const tok = canonTokens(m[0], "full");
          if (k === tokens.length) { if (tok.length) { nextStart = m.index; break; } continue; }          // (the words after the name that are no words — the event word, "of", "on" — belong to the gap)
          if (!tok.length) continue;
          if (tok[0] !== tokens[k]) return false;
          if (++k === tokens.length) lastEnd = m.index + m[0].length;
        }
        if (k < tokens.length) return false;
        // the gap between the name and the next word is where a subtitle is set off: "… Security Symposium, San Diego", "… Applications/International Conference on …"
        // (a name of three words needs the colon: "Extending Database Technology: Advances in Database Technology" — the volume's own title after it)
        const gap = text.slice(lastEnd, nextStart);
        if (nextStart >= text.length) return true;
        // (after nothing but a comma, a word that venues' names are made of goes on with the list of subjects: "Computer Vision, Pattern Recognition, Image Processing, and Graphics" is
        // India's NCVPRIPG, not CVPR; a place or a date is no such word; nor is the list another event where the line says the venue's own acronym)
        if (!acronymSaid && /^[\s,]*(?:and\s*)?$/i.test(gap) && /,/.test(gap) && !/\bconferences\b/i.test(p.plain) && (idx.df.get(canonTokens((/^[A-Za-z0-9]+/.exec(text.slice(nextStart)) || [""])[0], "full")[0]) || 0) > 2) return false;
        return (tokens.length >= 4 ? /[:;,.–—(/-]/ : /:/).test(gap);
      };
      for (const side of sides) {
        for (const { entry, form } of side.first.full.get(R[0]) || []) {
          const t = form.full;
          // (a journal's title with words after it is a book of that title — "Intelligent Data Analysis: An Introduction", "Data Mining and Knowledge Discovery: Handbook" —, a conference's is its proceedings)
          // (a name of three words says too little without the words of an event in the string: "Intelligent Data Analysis: An Introduction" is a book)
          if (entry.kind !== "J" && (t.length >= 4 || CONF_SIGNAL.test(p.plain)) && t.length >= 3 && t.length < R.length && t.every((w, i) => R[i] === w) && setOff(t, saysOwnAcronym(entry)) &&
            !(/\bjoint\b/i.test(p.plain) && !hasWord(entry, "joint")) && !(rareEventHere && !hasWordAny(entry, rareEventHere)) && !strangerSaid(entry)) found.push({ e: entry, len: t.length });          // (a string that says "Joint" is not a venue whose names never do; nor is one that says "Forum": BPM's Blockchain Forum is a volume beside it)
        }
      }
      if (found.length) {
        const best = Math.max(...found.map((f) => f.len));
        const d = decide(found.filter((f) => f.len === best).map((f) => f.e), rawWords);
        if (d && d !== "ambiguous") return { entry: d, rule: "name" };
      }
    }
    return null;
  }

  // Is the secondary-track word part of the venue, not a sign of a track at it? Two cases. The venue's official name holds it (HotOS, ASRU, IWQoS: "Workshop" is what the venue
  // is, whichever way the string words it). Or a name it had, or is printed under, holds it ("International Workshop on Artificial Intelligence and Statistics" is AISTATS under
  // its first name) — then the string must carry that whole name, the words that vary from edition to edition (ordinals, years, "proceedings", "international", the sponsors) taken
  // out on both sides: "AISTATS Workshop on Causality" and "… Artificial Intelligence and Statistics Workshops" are workshops at the conference, not its name.
  const wordsOf = (text) => fold(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/s$/, ""));
  // a word without its endings and doubled letters: "Modeling" and "Modelling", "System" and "Systems" are one word
  const stemOf = (w) => w.replace(/(?:ings|ing|ed)$/, "").replace(/([^s])s$/, "$1").replace(/(.)\1+/g, "$1");
  const holdsWord = (t, target) => { for (let i = 0; i + target.length <= t.length; i++) if (target.every((w, j) => t[i + j] === w)) return true; return false; };
  const KIND_WORDS = new Set(["conference", "symposium", "symposia", "workshop", "meeting", "congres", "colloquium"]);          // (what kind of event it is stays: "Symposium Workshops" is not "Workshop")
  const trackCore = (text, target) => wordsOf(String(text).replace(/\b(?:proceedings?|proc\.?)\s+(?:of\s+)?(?:the\s+)?/gi, " ")).filter((w) => target.includes(w) || KIND_WORDS.has(w) || !(BOILER.has(w) || ORG.has(w) || SEQ_DROP.has(w) || isNoiseToken(w)));
  // a name and the names its notes give: "Privacy Enhancing Technologies Symposium (was International Workshop of Privacy Enhancing Technologies)"
  const nameParts = (n) => [n.replace(/\([^()]*\)/g, " "), ...Array.from(n.matchAll(/\(([^()]*)\)/g), (m) => m[1].replace(/^\s*(?:prior to \d{4}\s+)?(?:was|previously|formerly|aka)\s+/i, "").replace(/\s*[;,]\s*(?:changed|renamed|until)\b.*$/i, ""))];
  function ownWord(entry, word, raw, whole) {
    const target = wordsOf(word);
    // (the names of the venue itself, not a view of it that a rule narrowed to the names it matched — `through` —, and the names it had)
    const proto = Object.getPrototypeOf(entry) || {};
    const all = [...(proto.extra || entry.extra), ...(proto.former || entry.former || [])];
    let cut = raw.indexOf("…");
    if (cut >= 0 && /\([^)]*$/.test(raw.slice(0, cut))) cut = -1;          // (cut inside a parenthesis — "… Foundations Workshop (Cat. No …" — the name before it is whole)
    // the venue's own acronym, as the name's words are written down (no trailing "s": "CHES" is "che" there)
    const ownAbbr = squash(entry.abbr || "");
    const ownTokens = new Set([ownAbbr, ownAbbr.replace(/s$/, ""), stripDigits(ownAbbr), stripDigits(ownAbbr).replace(/s$/, "")].filter(Boolean));
    const rawWords = wordsOf(raw);
    // (a) the official name holds the word: "Workshop" is what the venue is — but where the string says what the workshop is about ("PKC 2019 Workshop on Post-Quantum Cryptography"),
    // that is the venue's own subject (its words, spelled alike: "Modeling" is "Modelling") or it is another workshop; a cut string shows only the start of its subject, two words of
    // which must begin the subject of one of the venue's names; a venue the list names by a name it had ("renamed") has no official name that says what it is
    const renamed = !!(proto.renamed || entry.renamed);
    if (!whole && holdsWord(wordsOf(String(entry.name).replace(/\([^()]*\)/g, " ")), target) && !(renamed && /\bconference\b/i.test(raw))) {
      const about = word === "workshop" ? /\bworkshops?\s+(?:on|of|for)\s+(?:the\s+)?([^,:;(.…]+)/i.exec(fold(raw)) : null;
      const subject = about ? canonTokens(about[1], "noOrg") : [];
      const stem = stemOf;
      const vocab = new Set(all.flatMap((n) => canonTokens(n.replace(/\([^()]*\)/g, " "), "noOrg").flatMap((w) => [w, stem(w)])));
      // a renamed venue is the Workshop only where the string says so with the subject of the old name ("Applications of Computer Vision, 2008. WACV 2008. IEEE Workshop on"): "WACV Workshops" says nothing
      let evidence = true;
      if (renamed) {
        const have = new Set(rawWords.flatMap((w) => [w, stem(w)]));
        const need = canonTokens(((/\bworkshops?\s+(?:on|of|for)\s+(?:the\s+)?([^,:;(.…]+)/i.exec(fold(entry.name)) || [])[1]) || "", "noOrg");
        evidence = need.length > 0 && /\bworkshops?\s+on\b/i.test(fold(raw)) && (cut < 0 ? need.every((w) => have.has(w) || have.has(stem(w))) : subject.length >= 2 && subject.every((w, i) => need[i] !== undefined && (need[i] === w || stem(need[i]) === stem(w))));
      }
      // the workshops held at the venue are not the venue, though its own name says Workshop: "REFSQ Workshops" (the plural without a subject, where the name has the singular; "Seventh IEEE Workshops on Applications of Computer Vision" is the event's own name), "Workshop at REFSQ"
      const hosted = word === "workshop" && ((/\bworkshops\b(?!\s+(?:on|of|for)\b)/i.test(fold(raw)) && !/\bworkshops\b/i.test(fold(String(entry.name)))) || /\bworkshop\s+(?:at|@|co-?located\s+with)\b/i.test(fold(raw)));
      if (evidence && !hosted) {
        if (!subject.length) return true;
        if (cut < 0) { if (subject.every((w) => vocab.has(w) || vocab.has(stem(w)))) return true; }
        else if (subject.every((w) => vocab.has(w) || vocab.has(stem(w))) && [...ownTokens].some((t) => rawWords.includes(t))) return true;          // (cut, with the venue's own acronym beside it: "Public Key Cryptography-PKC 2003: 6th International Workshop on Theory and …")
        else if (subject.length >= 2) {
          // the visible part of the subject must be the start of the subject of one of the venue's names ("Network and operating …" is NOSSDAV's; "Visualization for …" is anybody's)
          const starts = all.map((n) => { const m = /\bworkshops?\s+(?:on|of|for)\s+(?:the\s+)?([^,:;(.…]+)/i.exec(fold(n)); return m ? canonTokens(m[1], "noOrg") : null; }).filter(Boolean);
          // (an official name with its subject in front — "Information Hiding and Multimedia Security Workshop" — beside names it had that say "Workshop on …")
          if (starts.length && !/\bworkshops?\s+(?:on|of|for)\b/i.test(fold(String(entry.name)))) starts.push(canonTokens(String(entry.name).replace(/\([^()]*\)/g, " "), "noOrg"));
          if (starts.length ? starts.some((ns) => subject.every((w, i) => ns[i] !== undefined && (ns[i] === w || stem(ns[i]) === stem(w)))) : subject.every((w) => vocab.has(w) || vocab.has(stem(w)))) return true;
        }
      }
    }
    // (b) a name it had, or is printed under: the string must carry that whole name as the whole of its name part — without volume, pages, year and parentheses, and with what varies from
    // edition to edition (ordinals, years, "proceedings", "international", the sponsors) out on both sides — or go on with the initials of it only ("… Foundations Workshop. CSFW-15"):
    // "NIPS Workshop on Machine Learning", "Satellite Workshop of the … Spoken Language Technology Workshop" and "ICML Workshop on Machine Learning for Music" are tracks
    const unconnected = (tokens) => { const t = tokens.slice(); while (t.length && STOP.has(t[0])) t.shift(); return t; };
    const prepared = prepare(raw);
    const head = unconnected(trackCore(cut < 0 ? prepared.plain : prepared.withParens, target));          // (a cut string keeps its parentheses: "… Abstract Interpretation (VMCAI) …" ends in the acronym)
    return all.some((n) => nameParts(n).some((part) => {
      if (!holdsWord(wordsOf(part), target)) return false;
      const core = trackCore(part, target);
      if (!core.length) return false;
      const initials = core.filter((w) => !STOP.has(w)).map((w) => w[0]).join("");
      const mine = (w) => w === initials || w === initials.slice(0, -1) || ownTokens.has(w) || ownTokens.has(w.replace(/(?:19|20)\d{2}$|\d{2}$/, ""));          // (its acronym, with its year jammed on: "NOSSDAV2019 International Workshop on …")          // (its acronym: "PRIMA 2005: Pacific Rim International Workshop on …")
      const named = head.slice();
      // (a name may begin with the acronym itself, "SIGdial Workshop on Discourse and Dialogue"; "Haskell Workshop" says no subject, and "Haskell Workshops" are those held beside it)
      const spelled = core.every((w, j) => head[j] === w) && core.filter((w) => !STOP.has(w) && !target.includes(w) && !mine(w)).length >= 2;
      if (!spelled) while (named.length && mine(named[0])) named.shift();
      if (!core.every((w, j) => named[j] === w)) {
        if (cut < 0) return false;
      } else if (named.slice(core.length).every(mine) && (cut < 0 || named.length > core.length)) return true;          // (cut: the name, then its acronym, then the cut)
      if (cut < 0) return false;
      // a cut name shows only the start of the name — which other workshops share ("International Workshop on Search-Based Software …" is Engineering or Testing): the start must be
      // all there is before the cut and say four words of its own, not counting the track word and the connectives
      for (let k = core.length - 1; k >= 4; k--) {
        const start = core.slice(0, k);
        const own = [...ownTokens].some((t) => rawWords.includes(t));          // (with the venue's own acronym in the string — "MSR '06: … workshop on Mining software …" — two words suffice)
        if (start.filter((w) => !STOP.has(w) && !target.includes(w)).length >= (own ? 2 : 4) && holdsWord(start, target) && (own ? named : head).length === start.length && start.every((w, j) => (own ? named[j] : head[j]) === w)) return true;
      }
      return false;
    }));
  }

  const NON_VENUE = /^(?:arxiv|biorxiv|medrxiv|ssrn|preprint|technical report|tech\.? rep|url|https?:|see https?:|cited on|unpublished)/i;
  const WITH_ISSUE = new RegExp("\\s\\d{1,4}\\s*\\(\\s*" + ISSUE_BODY + "\\s*\\)", "i");
  // the key of a periodical's whole title (aliases.js `periodicals`): "Security & Privacy, IEEE" is the title turned round, "IEEE Security Privacy" the IEEE's own export
  const periodicalKey = (name) => fold(name).toLowerCase().replace(/^(.*\S),\s*(ieee|acm)$/, "$2 $1").split(/[^a-z0-9]+/).filter((w) => w && w !== "and" && w !== "the").join(" ");

  // The text every reading starts from (see resolve): the same for a line of the page and for a line the person saved
  function cleanText(raw) {
    let key = String(raw == null ? "" : raw).slice(0, 1000).replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "").replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, "-")
      .replace(/[\u2018\u2019\u201b\u02bc]/g, "'").replace(/([A-Za-z])[\u00b4`\u2032\u02b9](?=\d{2}\b)/g, "$1'").replace(/(\s[A-Z]?[a-z]{2,})((?:19|20)\d{2})\b/g, "$1 $2").replace(/[\u201c\u201d\u201f]/g, '"').replace(/\.{3,}/g, "…").replace(/\s+/g, " ");
    // "Proceedings of the ... AAAI Conference on Artificial Intelligence": libraries (PubMed's among them) print three dots for the edition; nothing is cut there
    key = key.replace(/^((?:(?:proceedings|proc\.?|conference record|digest|papers|the|of|ieee|acm|ieee\/acm|acm\/ieee|ifip|usenix)\s*)*)…\s*(?=(?:the\s+)?[A-Z][A-Za-z/-]*\s(?:[^…]*\s)?(?:conference|symposium|workshop|congress|meeting|proceedings)\b)/i, (m, front) => front.trimEnd() + (front ? " " : ""));
    let end = key.length;
    while (end > 0 && /[\s,;:.]/.test(key[end - 1])) end--;
    return key.slice(0, end).trim();
  }

  // The key of the person's own venue mappings (`data.mine`): the venue's name as printed, the same in every edition — without its numbers, years, ordinals,
  // "Proceedings of (the)" and an acronym in brackets ("(COLM)"), in lower case — and nothing looser: "Workshop on Things" is not "Conference on Things", nor a cut "Workshop on …" the whole name
  function mineKey(text) {
    const words = fold(prepare(cleanText(text)).name).toLowerCase().replace(/\b(?:19|20)\d{2}\b|'\d{2}\b|\b\d{1,3}(?:st|nd|rd|th)\b/g, " ")
      .replace(/\(\s*[a-z][a-z0-9&'-]{1,14}\s*\)/g, " ").replace(/^\s*proceedings\s+of\s+(?:the\s+)?/, "")
      .replace(/[^\p{L}\p{N}&+…]+/gu, " ").trim().split(" ").filter((w) => w && !ORDINAL_WORDS.has(w) && !TENS.has(w));
    // (a name made only of sponsors, publishers and generic words — "IEEE", "Springer", "Proceedings", "University" — names no venue: no key, so it cannot be mapped,
    // and a mapping of it would take every such line)
    return words.every((w) => ORG.has(w) || GENERIC_NAME.has(w)) ? "" : words.join(" ");
  }
  const GENERIC_NAME = new Set(["inc", "ltd", "llc", "gmbh", "co", "press", "publishing", "publishers", "publisher", "verlag", "media", "books", "university", "univ", "institute", "department",
    "dept", "school", "college", "lab", "labs", "laboratory", "the", "of", "on", "and", "in", "for", "&"]);          // (sponsors and publishers, institutions, little words; never an event word: "USENIX Annual Technical Conference" is a venue)

  const MINE_TEXT = 300;          // (the longest venue line a mapping keeps: store.js saves at most this much, so a longer line could not be found again)

  function createResolver(data) {
    const idx = buildIndex(data);
    const cache = new Map();
    // The person's own mappings: { text, list: "ccf" | "core", name } — a venue line no rule ranks, tied by the person to a row of a list (named by its official name;
    // a row that the list no longer has drops the mapping). They fill gaps only: never a line the lists rank, nor a track or a line refused (see the end of resolveUncached).
    const mine = new Map();
    for (const m of Array.isArray(data && data.mine) ? data.mine : []) {
      // (a saved line that is cut off is no key — the page cannot save one; a stored one is skipped all the same)
      const side = m && idx.sources[m.list], key = m && !prepare(cleanText(m.text)).truncated && mineKey(m.text);
      const row = side && [...((side.C && side.C.all) || []), ...((side.J && side.J.all) || [])].find((e) => e.name === m.name && (!m.kind || e.kind === m.kind));          // (two rows may share a name: CVM the conference, CVMJ the journal)
      if (row && key && !mine.has(key)) mine.set(key, { list: m.list, row });
    }

    const badge = (src, e, rule) => src === "ccf"
      ? { tier: e.tier, name: e.name, abbr: e.abbr, area: e.area, kind: e.kind, dblp: e.dblp, rule }
      : { rank: e.rank, name: e.name, abbr: e.abbr, kind: e.kind, rule };          // (CORE ranks conferences: its kind is "C")

    // the person's own mapping of a line no rule ranks: that row, and the other list's row of the same venue; marked as theirs (rule "mine") wherever a rank goes
    // (`assignable`: a line the person may tie to a listed venue — no list ranks it, it is no track, not refused and not cut off, and it has a name; a cut line's visible start would take every line that starts the same)
    // (`generic`: a line no list ranks that names only sponsors and publishers — "IEEE, 2020" — and so cannot be assigned; the checker says why)
    function ownMapping(out, raw, open) {
      const mk = open ? mineKey(raw) : "";          // (the key once: it reads the line again)
      if (open && /\p{L}/u.test(out.name || "") && !mk) out.generic = true;
      if (!mk || raw.length > MINE_TEXT) return out;
      out.assignable = true;
      const m = mine.size && mine.get(mk);
      if (m) {
        out[m.list] = badge(m.list, m.row, "mine");
        const rows = idx.partners.get(m.row) || [], other = m.list === "ccf" ? "core" : "ccf";
        if (rows.length === 1) out[other] = badge(other, rows[0], "mine");
      }
      return out;
    }

    function resolve(raw) {
      // The same venue printed another way is the same venue. Before any rule looks at the text: the invisible characters a copy from a PDF or a page leaves (soft hyphen, zero-width
      // spaces, the byte-order mark) are gone, every dash is a hyphen, every apostrophe and quotation mark is a straight one (an acute accent, a grave accent or a prime between a letter and a two-digit year is the apostrophe of "NDSS'19" too), white space is one space and nothing at the ends, three dots
      // are the ellipsis that marks a cut name, and a string does not end in punctuation. ("AAAI  Fall Symposium", "AAAI Fall​ Symposium" and "Late–Breaking" must be read as the symposium
      // and the late-breaking track they are, not as the conference they would be taken for if the rule that spots them did not see them.) Every scan below is linear: the text is cut at the
      // length `prepare` reads first.
      const key = cleanText(raw);
      if (cache.has(key)) return cache.get(key);
      let res;
      try { res = resolveUncached(key); }
      catch (e) {
        // a string the rules cannot cope with is an unranked venue, never a broken page (the tests pass `strict` to see the error)
        if (data && data.strict) throw e;
        res = { ccf: null, core: null, secondary: null, refused: false, truncated: false, name: "", kind: null };
      }
      cache.set(key, res);
      return res;
    }

    function resolveUncached(raw, inner) {
      // PODS's papers come out in issue 2 of each volume of Proceedings of the ACM on Management of Data from its second volume (2024) on; the other issues are SIGMOD's,
      // whose the journal is by an alias. A line that names PODS in the issue ("4 (2 (PODS), 1-26, 2026") says so itself
      const pacmmod = !inner && /^\s*Proceedings of the ACM on Management of Data\s+(\d+)\s*\(\s*(\d+)/i.exec(raw);
      if (pacmmod && ((+pacmmod[1] >= 2 && +pacmmod[2] === 2) || /\bPODS\b/.test(raw))) return { ...resolveUncached("ACM SIGMOD-SIGACT-SIGAI Symposium on Principles of Database Systems", true), name: prepare(raw).name };
      const out = { ccf: null, core: null, secondary: null, refused: false, truncated: false, name: "", kind: null };
      // (a line written mostly in another script — Russian, Chinese, Japanese … — names a venue no list has, whatever Latin acronym stands in it: "VI Пущинская школа-конференция"
      // is a sixth school, not the journal VI; "第38届中国控制会议 (CCC 2019)" the Chinese Control Conference, not the Computational Complexity Conference)
      { const other = (raw.match(/[\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Greek}\p{Script=Thai}\p{Script=Devanagari}]/gu) || []).length;
        if (other && other >= (raw.match(/[A-Za-z]/g) || []).length) return { ...out, name: prepare(raw).name }; }
      // (JMLR's "Workshop and Conference Proceedings" — "W&CP", in dblp "Proceedings Track" — were conferences' proceedings, ICML's and AISTATS's, before PMLR: not the journal)
      if (/\b(?:JMLR|Journal of Machine Learning Research)\b/i.test(raw) && /\b(?:W\s*(?:&|&amp;)\s*CP|Workshop and Conference Proceedings|Proceedings Track)\b/i.test(raw)) return { ...out, name: prepare(raw).name };
      // (Proceedings of the ACM on Software Engineering is FSE's and ISSTA's journal, which the issue names — "1 (FSE)", "2 (ISSTA)"; without it, it is no venue of the lists, ICSE least)
      if (/^\s*Proceedings of the ACM on Software Engineering\b/i.test(raw) && !/\(\s*(?:ESEC\s*\/\s*)?(?:FSE|ISSTA)\b/i.test(raw)) return { ...out, name: prepare(raw).name };
      const p = prepare(raw);
      out.truncated = p.truncated;
      out.name = p.name;
      if (!p.name || NON_VENUE.test(p.name)) return out;
      // (a periodical on neither list whose title is a listed conference's name: "IEEE Security & Privacy" is a magazine; the title "SPIN" is the conference's acronym too, so there the issue tells)
      { const title = periodicalKey(p.name);
        if ((idx.periodicals.has(title) && !/^\W*proc(?:eedings)?\b/i.test(raw)) || (idx.issued.has(title) && WITH_ISSUE.test(raw))) return ownMapping({ ...out, kind: "J" }, raw, !inner && !p.truncated); }
      // SIGGRAPH prints a volume for each of its programs — "ACM SIGGRAPH 2012 Mobile", "… 2011 Dailies", "… 2018 Virtual, Augmented, and Mixed Reality" — and new ones every few
      // years: after its year only the papers' own volumes are the conference ("… 2006 Papers", "… 2024 Conference Papers", "… 2022 conference proceedings")
      { const program = /^\W*(?:Proceedings of (?:the )?)?(?:ACM )?SIGGRAPH(?: Asia)? ?'?(?:\d{4}|\d{2})\b[^A-Za-z0-9]*([A-Za-z].*)$/i.exec(p.name);
        // (nor its name again, a place or a prize: "SIGGRAPH '24: ACM SIGGRAPH 2024 Conference Papers", "SIGGRAPH 2023, Los Angeles, CA", "SIGGRAPH 2023, Best Paper Award")
        if (program) program[1] = program[1].replace(/^(?:Proceedings of (?:the )?)?(?:ACM )?SIGGRAPH(?: Asia)? ?'?(?:\d{4}|\d{2})\b[^A-Za-z0-9]*/i, "");
        if (program && program[1] && !SIGGRAPH_NOTE.test(program[1]) && !/^(?:oral|spotlight|best (?:technical )?paper|honou?rable|award)\b/i.test(program[1]) && !/^(?:(?:conference|technical|full|research|journal) )?(?:papers?|proceedings)\b|^(?:conference|on|in|proceedings|proc|special interest group)\b/i.test(program[1])) return { ...out, secondary: secondaryWord(raw) || "program", refused: true }; }
      let hint = typeHint(p.name);
      // "WWW 2018", "ISCA 2014 42 (3)": an acronym followed by a year names an event — unless the word is the whole title of a journal ("GeoInformatica 12 (3), 123-145, 2019":
      // written in camel case it looks like an acronym, and its volume like an edition)
      // ... nor the abbreviation of a journal that no conference has the acronym of ("TPAMI, 1-14, 2020", "ACM DLT, 1-10, 2023": with the organisation in front it is the journal's own abbreviation,
      // and CORE's Developments in Language Theory is another event)
      if (!hint) {
        const leads = acronymSignals(p).filter((s) => s.kind === "lead" && s.event);
        const journalOnly = (k) => idx.sources.ccf.J.abbrs.has(k) && !idx.sources.ccf.C.abbrs.has(k) && !idx.sources.core.C.abbrs.has(k);
        if (leads.length && !leads.some((s) => s.weak && journalOnly(s.key)) && !idx.sources.ccf.J.names.has(canonTokens(p.name, "full").join(" "))) hint = "C";
      }
      out.kind = hint;
      // ("Fast Software Encryption: 13th International Workshop, FSE 2006": the word is the event's own there, whatever the list calls it today — a workshop at a conference is named otherwise)
      const volume = volumeForm(fold(raw)), secs = secondaryWords(volume ? fold(raw).replace(volume.event, volume.event.replace(/\bWorkshop\b/, "Conference")) : raw);
      const workshopOf = secs.includes("workshop") && raw.includes(":") ? ownWorkshop(fold(raw)) : null;
      // (a venue whose proceedings come in two volumes, the second of posters, panels, workshops or demos — SIGCSE TS's and ITiCSE's "V. 2", ICER's "Volume 2", SPLC's "Volume 2"
      // and "Volume B" (aliases.js `trackVolume`) — has its rank for the first only)
      const secondVolume = (/\b(?:V|Vol|Volume)\.?\s*(?:2|B|II)\b/i.exec(raw) || [])[0];
      const matched = {}, tied = {}, clashed = {}, weak = {};
      const saysAcronymOf = (e) => [...acronymSignals(p), ...embeddedSignals(p)].some((x) => x.key === squash(e.abbr || "") || stripDigits(x.key) === squash(e.abbr || ""));
      const realEntry = (e) => (Object.getPrototypeOf(e) === Object.prototype ? e : Object.getPrototypeOf(e));          // (the prefix rule hands out a view of the row: `through`)
      const take = (src, r) => {
        out[src] = badge(src, r.entry, r.rule);
        matched[src] = r.entry;
        tied[src] = r.tied;
        clashed[src] = !!r.clashed;
        weak[src] = !!(r.weak || r.clashed);
      };
      const blocked = [];
      for (const src of ["ccf", "core"]) {
        // CORE ranks conferences only: a string CCF identified as a journal is not one
        if (src === "core" && out.ccf && out.ccf.kind === "J") continue;
        const r = matchSource(idx, src, p, hint, idx.known);
        if (!r) continue;
        // ("2010 Internet of Things (IOT)", "2011 7th international wireless communications and mobile computing …": a name that opens with its year is the title of a meeting's proceedings, IEEE's form, not a journal)
        // (not in the second reading without the track words, which asks only whether a listed meeting is left: "2019 IEEE symposium series on computational intelligence (SSCI)" is no track)
        if (!inner && r.entry.kind === "J" && hint !== "J" && /^(?:19|20)\d{2}\s+\S/.test(p.name)) continue;
        // (a journal track is a track of the conference, and the journal's own: "ACM Transactions on Reconfigurable Technology and Systems (FCCM Journal Track)" is a TRETS article —
        // only where the line without those words is that journal still: "… (ASE) Journal-First" without them is the conference, and the word "Journal" had made it the ASE journal)
        const journalTrack = (w) => /^journal[- ](?:tracks?|first)$/.test(w);
        const sameJournal = r.entry.kind === "J" && !inner && secs.some(journalTrack) && (() => {
          const again = resolveUncached(raw.replace(/\s*\(?\s*journal[- ](?:tracks?|first)\s*\)?/gi, " "), true)[src];
          return !!(again && again.kind === "J" && again.name === r.entry.name);
        })();
        const blocking = secondVolume && realEntry(r.entry).trackVolume ? secondVolume : secs.find((w) => !ownWord(r.entry, w, raw) && !(w === "workshop" && workshopOf && workshopOf === squash(r.entry.abbr || "")) && !(sameJournal && journalTrack(w)));
        if (blocking) blocked.push({ src, r, blocking });
        else take(src, r);
      }
      // A track word the list's name for the venue lacks is a track of it — unless the string is the whole official name of the other list's row of the same venue, which holds the word: "Workshop" is
      // what NOSSDAV is to CCF ("International Workshop on Network and Operating System Support for Digital Audio and Video"), and CORE's name for it leaves the word out. ("NOSSDAV Workshops" are tracks.)
      const wholeName = (e, w) => ownWord(e, w, raw, true);
      for (const b of blocked) {
        const other = b.src === "ccf" ? "core" : "ccf";
        if (b.blocking !== secondVolume && matched[other] && (idx.partners.get(realEntry(matched[other])) || []).includes(realEntry(b.r.entry)) && secs.every((w) => ownWord(b.r.entry, w, raw) || wholeName(matched[other], w))) take(b.src, b.r);
        // (…or the whole string is another venue's own name with that word in it: "International Conference and Workshops on Algorithms and Computation" is WALCOM, no workshop of ISAAC's)
        else if (b.blocking !== secondVolume && matched[other] && out[other].rule === "name" && secs.every((w) => wholeName(matched[other], w))) continue;
        else { out.secondary = b.blocking; out.refused = true; }
      }
      // The lists read the string by name as two different venues, one from the whole name as it is spelled, the other only once its organisation or an acronym was left out, or against
      // its event word: "IFIP International Information Security Conference" is IFIP's SEC to CCF; CORE's "Information Security Conference" (ISC) needed the IFIP dropped. The whole name is
      // the better reading, and the other list's row of that venue comes with it (below).
      if (out.ccf && out.core && out.ccf.kind !== "J" && out.ccf.rule === "name" && out.core.rule === "name" && squash(out.ccf.abbr) !== squash(out.core.abbr) && !idx.sameVenue(out.ccf.abbr, out.core.abbr)) {
        if (weak.core && !weak.ccf) { delete out.core; delete matched.core; }
        else if (weak.ccf && !weak.core) { delete out.ccf; delete matched.ccf; }
      }
      // (the first of two rows that share an acronym — CORE's ISC is the Industrial Simulation Conference and the Information Security Conference — gives way to the one that the other list's row is)
      for (const [from, to] of [["ccf", "core"], ["core", "ccf"]]) {
        if (!matched[from] || !matched[to] || !tied[to] || tied[from] || matched[from].kind === "J" || matched[to].kind === "J") continue;
        const rows = (idx.partners.get(realEntry(matched[from])) || []).filter((e) => squash(e.abbr) === squash(matched[to].abbr));
        if (rows.length === 1 && rows[0] !== realEntry(matched[to])) { matched[to] = rows[0]; out[to] = badge(to, rows[0], out[to].rule); }
      }
      // the lists name one venue differently: what one list's wording found, the other list's row of the same venue is too (unless the track words of the string do not fit it)
      if (!out.refused) for (const [from, to] of [["ccf", "core"], ["core", "ccf"]]) {
        // (a volume with an issue is a periodical's line: "SIGSPATIAL Special 12 (3)" is the newsletter, which CORE's guard refused — what one list refused is not for the fill to add)
        if (!matched[from] || out[to] || matched[from].kind === "J" || (p.hasIssue && !CONF_SIGNAL.test(p.plain))) continue;
        // (a pick among venues of one rating — "International Conference on Data Mining": ICDM or SDM — is no venue to carry over, unless the string says the venue's own acronym)
        if (tied[from] && !saysAcronymOf(realEntry(matched[from]))) continue;
        // (the track words must fit the other row too — or the string is the whole official name of the row that found it: "Workshop" is NOSSDAV's own word to CCF, though CORE's name for the venue leaves it out)
        const rows = idx.partners.get(realEntry(matched[from])) || [];
        if (rows.length === 1 && secs.every((w) => ownWord(rows[0], w, raw) || wholeName(matched[from], w))) out[to] = badge(to, rows[0], out[from].rule);
      }
      // The lists disagree about which venue it is: one found the whole name, the other only an acronym lying in the string
      // ("Proceedings of the AAAI Conference on Human Computation and Crowdsourcing" is HCOMP to CORE; CCF, which does not list
      // HCOMP, saw "AAAI"). The name wins — unless the two rows are known to be one venue under two acronyms (SIGKDD / KDD).
      if (out.ccf && out.core && out.ccf.kind !== "J" && squash(out.ccf.abbr) !== squash(out.core.abbr) && !idx.sameVenue(out.ccf.abbr, out.core.abbr)) {
        if (out.ccf.rule === "acronym" && out.core.rule === "name") out.ccf = null;
        else if (out.core.rule === "acronym" && out.ccf.rule === "name") out.core = null;
        // both lists read the same words as different venues (by their start, or as a name that two venues share once their
        // organisation is dropped: IFIP's SEC and Springer's ISC "Information Security"): at least one is wrong, nothing says which
        else if (out.ccf.rule === out.core.rule && (out.ccf.rule === "prefix" || out.ccf.rule === "name")) { out.ccf = null; out.core = null; }
        // ... one found a whole name, the other only a venue that begins with the words that are visible: the whole name is the better reading — unless its event word is not the string's
        // ("International Conference on Computer Animation …" is no symposium on it): then the two readings disagree and neither is more than a guess
        else if (out.ccf.rule === "prefix" && out.core.rule === "name") { if (clashed.core) { out.ccf = null; out.core = null; } else out.ccf = null; }
        else if (out.core.rule === "prefix" && out.ccf.rule === "name") { if (clashed.ccf) { out.ccf = null; out.core = null; } else out.core = null; }
      }
      // An edition the venue cannot have held that year is another venue's (aliases.js `edition`, a venue's numbering checked against its own lines): "2015 18th International
      // Conference on Computer and Information Technology" is Bangladesh's ICCIT, IEEE's CIT held its 15th; "… 5th International Conference on Pattern Recognition …, 2016" is not
      // ICPR, which held its 23rd. Two editions either way are allowed: the year may be the publication's, a numbering may skip
      const nth = ordinalIn(raw), year = +((/\b(?:19[5-9]\d|20[0-3]\d)\b/.exec(raw) || [])[0] || 0);
      if (nth && year) for (const src of ["ccf", "core"]) {
        const ed = out[src] && idx.editions.get(src + "|" + squash(out[src].abbr || out[src].name));
        if (ed && !(ed[3] > year) && Math.abs(nth - (ed[1] + (year - ed[0]) / (ed[2] || 1))) > 2) out[src] = null;
      }
      // A journal whose volume of a year is known (aliases.js `volumeYear`): a line whose volume is more than one from it, for the line's year, is another journal of the same
      // name — "Science China: Information Sciences 53, …, 2023" is the Chinese edition (中国科学：信息科学, volume 53 in 2023), SCIS printed volume 66
      { const vm = /^[^\d]*?\s(\d{1,3})\s*(?:\([^)]*\)?\s*)?,/.exec(raw), fy = +((/\b((?:19|20)\d{2})\s*$/.exec(raw) || [])[1] || 0);
        if (vm && fy) for (const src of ["ccf", "core"]) {
          const e = out[src] && out[src].kind === "J" && matched[src] && realEntry(matched[src]);
          if (e && e.volumeYear && Math.abs(+vm[1] - (e.volumeYear[1] + fy - e.volumeYear[0])) > 1) out[src] = null;
        } }
      // DBLP's form of a proceedings volume — "HCI (2), 937-940, 1997" is HCI International's second volume: a journal's abbreviation with a part in brackets and no volume
      // is no line of the journal (it always prints a volume)
      for (const src of ["ccf", "core"]) {
        const b = out[src];
        if (b && b.kind === "J" && b.rule === "acronym" && new RegExp("^\\s*" + (b.abbr || "").replace(/[^A-Za-z0-9]/g, ".") + "\\s*\\(\\d{1,2}\\)\\s*(?:,|$)", "i").test(raw)) out[src] = null;
      }
      // (a journal's abbreviation behind another publisher's name is that publisher's journal: "IEEE TOS" is not ACM's Transactions on Storage, "IEEE TAP" not ACM's Transactions on
      // Applied Perception — where the venue's own names name a publisher at all)
      const orgsHere = canonTokens(p.withParens || raw, "full").filter((w) => ORG.has(w));
      if (orgsHere.length) for (const src of ["ccf", "core"]) {
        const b = out[src], e = b && b.rule === "acronym" && b.kind === "J" && matched[src] && realEntry(matched[src]);
        if (!e) continue;
        const orgsThere = new Set([e.name, ...e.extra].flatMap((n) => canonTokens(n, "full").filter((w) => ORG.has(w))));
        if (orgsThere.size && !orgsHere.some((o) => orgsThere.has(o))) out[src] = null;
      }
      ownMapping(out, raw, !inner && !out.ccf && !out.core && !out.refused && !secs.length && !p.truncated);
      if (!inner && !p.truncated && !out.ccf && !out.core && !out.refused && !secs.length) {
        const both = agreed(raw) || eventAfterTitle(raw) || formerInFront(raw);
        if (both) { out.ccf = both.ccf; out.core = both.core; }
      }
      if (!inner && !out.ccf && !out.core && (!out.refused || secs.length)) {
        const both = nameThenTheme(raw);
        if (both) return { ...out, ...both, refused: false, secondary: null };
      }
      // a workshop / Findings / demo string is unranked on purpose, not "missing"
      if (secs.length && !out.ccf && !out.core && !out.secondary) out.secondary = secs[0];
      // a track of a listed venue whose name did not come out whole ("CHI'13 Extended Abstracts on Human Factors in Computing Systems"): the string without its track words says which venue it is a track of
      if (secs.length && !inner && !out.refused && !out.ccf && !out.core) {
        const bare = raw.replace(new RegExp(SECONDARY.source, "gi"), " ");
        if (bare !== raw) { const again = resolveUncached(bare, true); out.refused = !!((again.ccf && again.ccf.kind !== "J") || again.core); }          // (a journal has no tracks: "Surveys & Tutorials")
      }
      return out;
    }
    // A title in which a part is the whole name of a venue and the words beside it are that venue's acronym with a year, so that the two say the same: "Theory of Cryptography: 4th Theory
    // of Cryptography Conference, TCC 2007, …" (a book's title in front), "Seamless Interconnection for Universal Services. Global Telecommunications Conference. GLOBECOM'99." (a motto),
    // "IGARSS'97. 1997 IEEE International Geoscience and Remote Sensing Symposium Proceedings. Remote Sensing …" (the acronym first). Neither half is enough: → { ccf, core } | null
    const TAG = /(^|[\s.,;:(–—-])([A-Z][A-Za-z0-9]*(?:[-/+&*][A-Za-z0-9]+)*?)(?:\s?['’]\s?|\s+(?:(?:Spring|Fall)\s+)?|-|)((?:19|20)\d{2}|\d{2})(?:-(?:Spring|Fall)\b)?(?![A-Za-z0-9])/g;
    function agreed(raw) {
      const text = fold(raw).replace(/\s*\(?Cat\.? ?No\.?[^)]*\)?/gi, " ").replace(/\s+/g, " ").trim();
      let tries = 0;
      for (const m of text.matchAll(TAG)) {
        if (!/[A-Z].*[A-Z]/.test(m[2]) || NO_ACRONYM.test(m[2]) || ORG.has(m[2].toLowerCase()) || ++tries > 3) continue;
        const before = text.slice(0, m.index).replace(/(?:[\s.,;:(–—-]|\b(?:IEEE|ACM|IFIP|IAPR|proceedings(?: of)?)\b)+$/i, ""), parts = [];
        if (/\b(?:held|conjunction|collocated|co-located|part of|at the)\b/i.test(before) || /^\s*Workshops?\b/i.test(text.slice(m.index + m[0].length))) return null;
        if (before.length > 8) { parts.push(before, ...before.split(/\.\s+/).slice(0, 4)); for (const sep of [/:\s+/g, /\.\s+/g]) { const at = [...before.matchAll(sep)].pop(); if (at) parts.push(before.slice(at.index + at[0].length)); } }
        parts.push(text.slice(m.index + m[0].length).replace(/^[\s.,;:)–—-]+/, "").split(/\.\s|\s\(|:\s/)[0]);
        const key = squash(m[2]);
        for (const part of new Set(parts)) {
          if (part.length < 12) continue;
          const again = resolveUncached(cleanText(part), true);
          if (again.refused || again.secondary) continue;
          const says = (src) => { const b = again[src]; return !!b && b.kind !== "J" && b.rule === "name" && [idx.sources[src].C.abbrs, idx.sources[src].C.weakAbbrs].some((map) => (map.get(key) || []).some((e) => e.name === b.name)); };
          if (says("ccf") || says("core")) return { ccf: again.ccf && again.ccf.kind !== "J" ? again.ccf : null, core: again.core };
        }
      }
      return null;
    }
    // "Advances in Digital Forensics VI: Sixth IFIP WG 11.9 International Conference on Digital Forensics, Hong Kong, China, …", "Integrated Network Management VI. … Proceedings of the
    // Sixth IFIP/IEEE International Symposium on Integrated Network Management": a book's title, then the edition and the event's whole name. Not where an acronym with a year follows
    // that says otherwise (`volumeForm`, `agreed` have read those), nor where the event is only the one it was held with → { ccf, core } | null
    function eventAfterTitle(raw) {
      const text = fold(raw).replace(/\s+/g, " ").trim();
      if (volumeForm(text) || saysShadowText(idx, text)) return null;
      const m = /^[^]{6,160}?[:.]\s+(?:Proceedings of the )?((?:\d{1,3}(?:st|nd|rd|th)|(?:Twenty|Thirty|Forty|Fifty)[ -]?[A-Z]?[a-z]+|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth|[A-Z][a-z]+teenth)\s[^]+)$/i.exec(text);
      if (!m || /\b(?:held|conjunction|collocated|co-located|part of|jointly|affiliated)\b/i.test(m[1])) return null;
      const commas = [...m[1].matchAll(/,\s|\.\s|\s\(|$/g)].slice(0, 5).map((x) => x.index).reverse();
      for (const end of commas) {
        const after = [...m[1].slice(end).matchAll(TAG)].filter((t) => /[A-Z].*[A-Z]/.test(t[2]) && !NO_ACRONYM.test(t[2]) && !ORG.has(t[2].toLowerCase()));
        const whole = m[1][end] !== "," || PLACE_OR_DATE.test(m[1].slice(end));          // ("… Conference on Machine Learning, Image Processing, Network Security …" is another conference)
        const again = end >= 20 && whole && !after.length && resolveUncached(cleanText(m[1].slice(0, end)), true);
        if (!again || again.refused || again.secondary) continue;
        const byName = (b) => (b && b.kind !== "J" && b.rule === "name" ? b : null);
        if (byName(again.ccf) || byName(again.core)) return { ccf: byName(again.ccf), core: byName(again.core) };
      }
      return null;
    }
    // "2000 IEEE International Symposium on Circuits and Systems. Emerging Technologies for the 21st Century. Proceedings (IEEE Cat No.00CH36353)": the event's whole name, a full stop, and the
    // year's theme or the venue's own acronym. A comma or a colon goes on with the name or names a part of the event, so they do not do. Not where the rest is a track, another event's
    // acronym with a year, or a listed venue of its own (but the congress that some of these conferences belong to) → { ccf, core } | null
    function nameThenTheme(raw) {
      const text = fold(raw).replace(/\s*\(?(?:IEEE )?Cat\.? ?No\.?[^)]*\)?/gi, " ").replace(/^\[?Proceedings?\]?[.,]+\s+/i, "").replace(/\s+/g, " ").trim();
      const m = /^([^.…]{16,}?[a-z)]{4})\.\s+([A-Z][^]*)$/.exec(text);
      if (!m || !/\b(?:conference|symposium|workshop|congress)\b/i.test(m[1]) || new RegExp(SECONDARY.source, "i").test(m[2])) return null;
      // (only of a title that gives the event's edition or year, and not where the rest goes on with the name: "… Conference on Computer Vision. Theory and Applications" is VISAPP)
      if (!/\b(?:\d{1,3}(?:st|nd|rd|th)|(?:19|20)\d{2}|[A-Z][a-z]*(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eventh|elfth|eenth|tieth)|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth)\b/.test(m[1])) return null;
      if (/^(?:\w+ ){0,2}(?:Theory|Imaging|Applications?|Systems?|Technolog(?:y|ies)|Methods|Algorithms|Practice|Tools|Models)(?:,| and\b| &)|^[^.]{0,60}\b(?:and|&) (?:Applications?|Systems?|Technolog(?:y|ies)|Practice|Engineering|Techniques)\W*$/.test(m[2])) return null;
      const again = resolveUncached(cleanText(m[1]), true), whole = (b) => (b && b.kind !== "J" && b.rule === "name" ? b : null);
      const found = { ccf: whole(again.ccf), core: whole(again.core) };
      if (again.refused || !(found.ccf || found.core)) return null;
      const own = (key) => ["ccf", "core"].some((src) => found[src] && [idx.sources[src].C.abbrs, idx.sources[src].C.weakAbbrs].some((map) => (map.get(key) || []).some((e) => e.name === found[src].name)));
      for (const t of m[2].matchAll(TAG)) if (/[A-Z].*[A-Z]/.test(t[2]) && !NO_ACRONYM.test(t[2]) && !ORG.has(t[2].toLowerCase()) && !own(squash(t[2]))) return null;
      const rest = resolveUncached(cleanText(m[2]), true), same = (src) => !rest[src] || (found[src] && rest[src].name === found[src].name);
      return /^IEEE World Congress on Computational Intelligence/i.test(m[2]) || (same("ccf") && same("core")) ? found : null;
    }
    // "FME 2003: Formal Methods": an acronym the venue had, in front, and a title that is most of the venue's own words → { ccf, core } | null
    function formerInFront(raw) {
      const m = /^([A-Z]{2,8})\s?['’]?\s?(?:(?:19|20)\d{2}|\d{2})\s?[:.–—-]\s?([A-Z][^:,]+)/.exec(fold(raw)), found = { ccf: null, core: null };
      if (!m) return null;
      const title = new Set(canonTokens(m[2], "noOrg"));
      for (const src of ["ccf", "core"]) {
        const [e, ...others] = idx.sources[src].C.weakAbbrs.get(squash(m[1])) || [], own = e && !others.length ? [...vocabOf(e)] : [], said = own.filter((w) => title.has(w)).length;
        if (said >= 2 && said * 2 >= canonTokens(e.name.replace(/\([^()]*\)/g, " "), "noOrg").length) found[src] = badge(src, e, "acronym");
      }
      return found.ccf || found.core ? found : null;
    }
    // The rows of the lists by their official names, in the shape resolve() answers in: what lib/links.js found by a paper's address. `kind` where one name is two rows
    // (CVM the conference, CVMJ the journal). null when neither list has such a row.
    function rows(ccfName, coreName, rule, kind) {
      const at = (src, name) => (name ? [...((idx.sources[src].C && idx.sources[src].C.all) || []), ...((idx.sources[src].J && idx.sources[src].J.all) || [])].find((e) => e.name === name && (!kind || src !== "ccf" || e.kind === kind)) : null);
      const ccf = at("ccf", ccfName), core = at("core", coreName);
      return ccf || core ? { ccf: ccf ? badge("ccf", ccf, rule) : null, core: core ? badge("core", core, rule) : null } : null;
    }
    return { resolve, rows, index: idx };
  }

  return { createResolver, prepare, canonTokens, secondaryWord, secondaryWords, squash, mineKey, MINE_TEXT };
});
