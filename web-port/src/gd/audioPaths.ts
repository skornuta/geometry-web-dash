/**
 * Where an SFX or Song trigger's file comes from, in the order the game looks.
 *
 * `MusicDownloadManager::pathForSFX` (win 0x33f800) builds `s<id>.ogg` under
 * the directory its helper (0x33f6b0) picks: `sfx/` in the game's own
 * resources when the id is one of the bundled ones (0x33f700-0x33f710), the
 * download folder otherwise. `pathForSong` (0x33f4d0) does the same with
 * `songs/` (0x33f3e0) and `<id>.ogg` for an id above 10 000 000, `<id>.mp3`
 * below (0x33f543). A file that is in neither place is not played
 * (`FMODAudioEngine::playEffectAdvanced`, 0x5727a -> 0x572d7).
 *
 * Here the bundled copy is the one under the asset folder, and the download
 * folder is the relay: the bundled file first, the relay only if it is not
 * there.
 */
export function sfxSources(id: number, asset: string, relay: string): string[] {
  return [`${asset}sfx/s${id}.ogg`, `${relay}/sfx?id=${id}`];
}

export function songSources(id: number, asset: string, relay: string): string[] {
  return [`${asset}songs/${id}.${id > 10000000 ? "ogg" : "mp3"}`, `${relay}/song?id=${id}`];
}
