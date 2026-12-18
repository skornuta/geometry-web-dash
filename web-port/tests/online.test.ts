// Online levels: the level server's wire format (src/gd/online.ts) and the
// relay that fetches it (proxy/relay.js). No network: the responses below are
// of the documented shape, and the relay is run against a stubbed `fetch`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeBase64Text, difficultyOf, isClassic, isServerError, parseDownload, parseSearch, toCustomLevel,
} from "../src/gd/online.ts";
import { decodeLevelString, PlatformerError, requireClassic } from "../src/gd/level.ts";
// @ts-expect-error plain JS module shared with the Cloudflare Worker
import { handle } from "../proxy/relay.js";

const b64 = (s: string) => Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

const LEVEL_A = "1:128:2:1st level:5:1:6:16:8:10:9:10:10:105000:12:1:13:22:14:9000:17::43:0:25::18:1:19:0:42:0:45:0:3:"
  + b64("the very first one") + ":15:1:30:0:31:0:37:0:38:0:39:1:46:1:47:2:35:0";
const LEVEL_B = "1:10565740:2:Bloodbath:5:3:6:503085:8:10:9:50:10:90000000:12:0:13:21:14:3000000:17:1:43:6:25::18:10:19:10330:42:0:45:24746:3:"
  + b64("Whose blood will be spilt") + ":15:3:30:0:31:0:37:0:38:0:39:10:46:1:47:2:35:467339";
const SEARCH = [
  `${LEVEL_A}|${LEVEL_B}`,
  "16:RobTop:71|503085:Riot:37415",
  "1~|~467339~|~2~|~At the Speed of Light~|~3~|~52~|~4~|~Dimrain47~|~5~|~9.56~|~6~|~~|~10~|~https%3A%2F%2Faudio.ngfiles.com%2F467000%2F467339_At_the_Speed_of_Light_FINA.mp3~|~7~|~~|~8~|~1",
  "9999:0:10",
  "abcdef0123",
].join("#");

test("a search page parses into levels with their creators and songs", () => {
  const page = parseSearch(SEARCH);
  assert.equal(page.total, 9999);
  assert.equal(page.pageSize, 10);
  assert.equal(page.levels.length, 2);
  const [a, b] = page.levels;
  assert.deepEqual([a.id, a.name, a.author, a.difficulty, a.stars], [128, "1st level", "RobTop", "easy", 1]);
  assert.equal(a.description, "the very first one");
  assert.equal(a.songId, 0);
  assert.equal(a.officialSong, 1);
  assert.deepEqual([b.id, b.name, b.author, b.difficulty, b.stars], [10565740, "Bloodbath", "Riot", "demon-extreme", 10]);
  assert.equal(b.songName, "At the Speed of Light");
  assert.equal(b.rating, 1, "a feature score makes it featured");
  assert.equal(b.length, 3);
  assert.equal(b.objects, 24746);
});

test("difficulty faces follow keys 8, 9, 17, 25 and 43", () => {
  const m = (o: Record<string, string>) => new Map(Object.entries(o));
  assert.equal(difficultyOf(m({ "8": "0", "9": "0" })), "na");
  assert.equal(difficultyOf(m({ "8": "10", "9": "30" })), "hard");
  assert.equal(difficultyOf(m({ "8": "10", "9": "40" })), "harder");
  assert.equal(difficultyOf(m({ "25": "1", "8": "10", "9": "10" })), "auto");
  assert.equal(difficultyOf(m({ "17": "1", "43": "3" })), "demon-easy");
  assert.equal(difficultyOf(m({ "17": "1", "43": "0" })), "demon-hard");
  assert.equal(difficultyOf(m({ "17": "1", "43": "5" })), "demon-insane");
});

test("the server's refusals are recognised, and parse to nothing", () => {
  for (const t of ["-1", "-2", "", "error code: 1020", "<html>"]) {
    assert.ok(isServerError(t), JSON.stringify(t));
  }
  assert.deepEqual(parseSearch("-1").levels, []);
  assert.equal(parseDownload("-1"), null);
  assert.equal(decodeBase64Text("%%%"), "");
});

test("a download becomes a playable custom level, compressed or not", async () => {
  const plain = "kS38,1_40_2_125_3_255_11_255_12_255_13_255_4_-1_6_1000_7_1_15_1_18_0_8_1|,kA13,0,kA15,0,kA16,0;1,1,2,15,3,15;1,8,2,45,3,15;";
  const gz = Buffer.from(await new Response(
    new Blob([plain]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const text = `1:777:2:Test Level:4:${gz.toString("base64url")}:12:3:35:0#hash#hash`;
  const d = parseDownload(text)!;
  assert.equal(d.name, "Test Level");
  const custom = toCustomLevel(d, 777);
  assert.equal(custom.songLevel, 4, "official song 3 is main level 4's track");
  assert.equal(custom.onlineId, 777);
  const level = await decodeLevelString(custom.data);
  assert.deepEqual(level.objects.map((o) => o.id), [1, 8]);
  // a pre-compression upload is the bare string
  assert.equal((await decodeLevelString(plain)).objects.length, 2);
  // a custom song is fetched through the relay
  const withSong = toCustomLevel({ ...d, songId: 467339 }, 777);
  assert.equal(withSong.songLevel, null);
  assert.match(withSong.songUrl!, /\/song\?id=467339$/);
});

test("the relay only makes the three requests it is for", async () => {
  const calls: { url: string; body: string; ua: string | null }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? ""), ua: new Headers(init?.headers).get("User-Agent") });
    if (String(url).includes("getGJSongInfo")) {
      return new Response("1~|~5~|~2~|~x~|~10~|~https%3A%2F%2Fevil.example%2Fa.mp3");
    }
    return new Response("-1");
  }) as typeof fetch;
  try {
    const get = (p: string, origin?: string) => handle(new Request(`http://x${p}`, origin ? { headers: { Origin: origin } } : {}),
      { allowedOrigins: ["https://geometryweb.me"] });
    let r = await get("/search?q=blood%20bath&page=2");
    assert.equal(r.status, 200);
    assert.match(calls[0].url, /boomlings\.com\/database\/getGJLevels21\.php$/);
    assert.match(calls[0].body, /str=blood\+bath/);
    assert.match(calls[0].body, /page=2/);
    assert.match(calls[0].body, /secret=/);
    assert.equal(calls[0].ua, "");
    r = await get("/level?id=128");
    assert.match(calls[1].body, /levelID=128/);
    // ids must be numbers; nothing else is forwarded
    assert.equal((await get("/level?id=1;drop")).status, 400);
    assert.equal((await get("/search?q=a&page=x")).status, 400);
    assert.equal((await get("/search?q=a&type=99")).status, 400);
    // filters are passed through only in the server's own vocabulary
    assert.equal((await get("/search?q=&type=2&diff=3,-2&len=2&star=1")).status, 200);
    assert.equal((await get("/search?q=&type=2&diff=9")).status, 400);
    assert.equal((await get("/search?q=&type=2&len=x")).status, 400);
    // a user's levels are asked for by user id
    assert.equal((await get("/search?q=abc&type=5")).status, 400);
    assert.equal((await get("/search?q=123&type=5")).status, 200);
    assert.equal((await get("/anything")).status, 404);
    // a song link outside the game's own music hosts is refused, not fetched
    const before = calls.length;
    r = await get("/song?id=5");
    assert.equal(r.status, 502);
    assert.equal(calls.length, before + 1, "only the info lookup went out");
    // other sites may not use the relay
    assert.equal((await get("/level?id=1", "https://elsewhere.example")).status, 403);
    assert.equal((await get("/level?id=1", "https://geometryweb.me")).headers.get("Access-Control-Allow-Origin"),
      "https://geometryweb.me");
    // a refusal by the server's front door is an error, not a cacheable answer
    globalThis.fetch = (async () => new Response("error code: 1005\n", { status: 403 })) as typeof fetch;
    r = await get("/search?q=a&page=0");
    assert.equal(r.status, 502);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
    assert.match(await r.text(), /403: error code: 1005/);
    assert.equal((await get("/level?id=128")).status, 502);
  } finally {
    globalThis.fetch = real;
  }
});

test("a level download lists every song it uses, by id", () => {
  const songs = "1~|~168734~|~2~|~-Jumper-~|~4~|~Waterflame~|~5~|~3.03~:~1~|~500476~|~2~|~Stereo Madness~|~4~|~ForeverBound";
  const d = parseDownload(`1:5:2:Many songs:4:H4sIAAAA:12:0:35:500476#hash1#hash2##${songs}#`)!;
  assert.deepEqual(d.songNames[168734], { name: "-Jumper-", artist: "Waterflame" });
  assert.deepEqual(d.songNames[500476], { name: "Stereo Madness", artist: "ForeverBound" });
  assert.equal(toCustomLevel(d, 5).songNames?.[168734]?.name, "-Jumper-");
  // an answer without that part has none
  assert.deepEqual(parseDownload("1:5:2:Plain:4:H4sIAAAA")!.songNames, {});
});

test("classic browsing excludes platformers and the level header guards direct loads", async () => {
  const page = parseSearch(SEARCH.replace(":15:3:", ":15:5:"));
  assert.deepEqual(page.levels.filter(isClassic).map(l => l.id), [128]);
  const platformer = await decodeLevelString("kA2,0,kA22,1;");
  assert.throws(() => requireClassic(platformer), PlatformerError);
  requireClassic(await decodeLevelString("kA22,0;"));
});
