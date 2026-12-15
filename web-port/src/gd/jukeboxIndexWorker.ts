// Holds Jukebox's song index off the page's thread and answers for one song id
// at a time (see `gd/jukeboxIndex.ts`).
import { fetchIndex, type HostedNong } from "./jukeboxIndex.ts";

let index: Promise<Map<number, HostedNong[]>> | null = null;
addEventListener("message", (ev: MessageEvent<{ id: number; song: number }>) => {
  const { id, song } = ev.data;
  (index ??= fetchIndex().catch((e) => { index = null; throw e; }))
    .then((m) => postMessage({ id, list: m.get(song) ?? [] }))
    .catch(() => postMessage({ id, error: true }));
});
