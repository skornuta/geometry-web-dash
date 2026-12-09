// Which texture tier to load. The game ships every sheet, font and loose
// texture at three tiers; the port's coordinates are all in "-hd" pixels (two
// per cocos point), so a "-uhd" file (four per point) is loaded with every
// measurement halved and nothing downstream can tell the difference — it just
// has twice the texels to sample.
import * as save from "../gd/save.ts";

let decided: boolean | undefined;

/**
 * True when the canvas shows more than ~2.3 pixels per cocos point — where the
 * hd tier is being magnified — and Low Detail Mode is off. `?tex=hd` / `?tex=uhd`
 * forces a tier. Decided once per page: sheets are cached by URL.
 */
export function wantUhd(): boolean {
  if (decided !== undefined) return decided;
  if (typeof window === "undefined") return (decided = false);
  const forced = new URLSearchParams(window.location.search).get("tex");
  if (forced === "hd" || forced === "uhd") return (decided = forced === "uhd");
  if (save.settings().lowDetail) return (decided = false);
  const k = Math.min(window.devicePixelRatio || 1, 2);
  const perPoint = k * Math.min(window.innerHeight / 320, window.innerWidth / 480);
  return (decided = perPoint > 2.3);
}

/** the "-uhd" sibling of an "-hd" asset URL, or null when the URL has no tier */
export function uhdUrl(url: string): string | null {
  const i = url.lastIndexOf("-hd.");
  return i < 0 ? null : `${url.slice(0, i)}-uhd.${url.slice(i + 4)}`;
}
