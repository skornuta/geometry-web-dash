// Account names: what is allowed, and what is refused.
//
// A name is 3-15 letters, digits and underscores. Before it is compared with
// the refused words it is flattened the way people disguise them: lower case,
// look-alike digits turned back into letters, underscores dropped and repeated
// letters collapsed, so a word written with a 1 for an i, with underscores
// between its letters or with a letter stretched out is still the same word.
//
// The lists are kept rot13-encoded so the words themselves are not in the
// source in the clear. No list is complete: the admin endpoints can rename or
// ban an account that gets past it.

const rot13 = (s) => s.replace(/[a-z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 97 + 13) % 26 + 97));
const list = (s) => s.split(" ").map(rot13);

/** refused anywhere inside a name */
const INSIDE = list("shpx fuvg ovgpu phag avttre avttn avtt snttbg sntbg snt ergneq encr encvfg chffl qvpx pbpx cravf intvan juber fyhg cbea uragnv anmv uvgyre xxx puvax fcvp xvxr genaal qlxr jrgonpx pbba ornare tbbx cnxv gjng jnax wvmm phz obbo gvgf gvggl nany nahf qvyqb frk ahqr zbyrfg crqb cnrqb vaprfg fhvpvqr xvyylbhefrys xlf greebevfg vfvf wvunq urvy fjnfgvxn onfgneq nffubyr nefrubyr qbhpur cvff oybjwbo unaqwbo obare ubeal zvys betnfz arteb furznyr obyybpx ohttre gbffre jnaxre fynt cevpx dhrre ubzb yrfob grfgvpyr fpebghz frzra fcrez znfgheong sryyng evzwbo ohxxnxr tbngfr ubbxre cvzc penpxurnq zrgu pbpnvar urebva");
/** refused only as the whole name: short words that sit inside too many clean ones */
const WHOLE = list("nff nefr shx shp sx fug gvg ubr qnza uryy penc tbq wrj tnl yrm cbb crr ohgg ahg ahgf onyyf fgsh jgs yzsnb ns jrrq");
/** names that would pass for the site or the game's staff */
const RESERVED = list("nqzva nqzvavfgengbe zbq zbqrengbe ebogbc ebogbctnzrf fgnss fhccbeg flfgrz bssvpvny trbzrgelqnfu trbzrgeljro bjare qri qrirybcre freire ahyy haqrsvarq nabalzbhf");

const LOOKALIKE = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g", 2: "z", 6: "g" };
const squash = (w) => w.replace(/(.)\1+/g, "$1");

/** the name as the filter reads it */
export function flattenName(name) {
  return squash(String(name).toLowerCase().replace(/[0-9]/g, (d) => LOOKALIKE[d] ?? "").replace(/_/g, ""));
}
/**
 * Clean words that happen to contain a refused one. They are taken out of the
 * name before it is checked, so the name is judged on what is left.
 */
const CLEAN = ["scunthorpe", "therapist", "skyscraper", "scrape", "trapeze", "grape", "drape", "spicy", "spice", "method",
  "raccoon", "cocoon", "tycoon", "analog", "analy", "canal", "banal", "cucumber", "document", "circum", "cumulus",
  "peacock", "hancock", "cocktail", "cockpit", "cockatoo", "dickens", "sussex", "essex", "middlesex", "sextant",
  "pakistan", "homogen", "homonym", "titan", "title", "nudge", "wankel", "pimple", "prickly", "anusha", "janus",
  "bassoon", "mathe", "something", "fagin"].map(squash);
const withoutClean = (f) => CLEAN.reduce((t, w) => t.split(w).join(" "), f);
const INSIDE_FLAT = INSIDE.map(squash), WHOLE_FLAT = new Set(WHOLE.map(squash)), RESERVED_FLAT = new Set(RESERVED.map(squash));

/** what every account with this name collides on: case and look-alikes do not make a new name */
export const nameKey = (name) => flattenName(name);

/**
 * `null` when the name may be used, else why not (shown to the player).
 * The reason never repeats the word that was found.
 */
export function nameProblem(name) {
  if (typeof name !== "string" || !/^[A-Za-z0-9_]{3,15}$/.test(name)) return "Names are 3 to 15 letters, numbers or underscores";
  if (!/[A-Za-z]/.test(name)) return "A name needs at least one letter";
  // read both ways: with look-alike digits as letters, and with the digits dropped
  const flat = flattenName(name);
  const bare = squash(name.toLowerCase().replace(/[0-9_]/g, ""));
  for (const f of [flat, bare]) {
    if (RESERVED_FLAT.has(f)) return "That name is reserved";
    const rest = withoutClean(f);
    if (WHOLE_FLAT.has(f) || INSIDE_FLAT.some((w) => rest.includes(w))) return "That name is not allowed";
  }
  return null;
}
