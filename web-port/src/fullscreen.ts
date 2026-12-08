/**
 * Fullscreen, as a web page can have it.
 *
 * The browser only grants fullscreen from a user gesture, and drops it on every
 * page load — and this port changes scene by loading a page. So the *wish* to be
 * fullscreen is remembered for the tab, and re-granted on the first key or tap
 * after each load.
 *
 * In fullscreen the browser takes Escape for "leave fullscreen", which is this
 * game's pause key. Where the Keyboard Lock API exists (Chrome, Edge, so every
 * Chromebook) Escape is handed back to the page; holding it still leaves.
 */
import { actionForKey } from "./gd/keybinds.ts";
import * as save from "./gd/save.ts";

const WISH = "gd-web-fullscreen";

const wish = {
  get: () => { try { return sessionStorage.getItem(WISH) === "1"; } catch { return false; } },
  set: (v: boolean) => { try { sessionStorage.setItem(WISH, v ? "1" : "0"); } catch { /* private mode */ } },
  /** has this tab ever decided? a phone goes fullscreen unasked, once */
  decided: () => { try { return sessionStorage.getItem(WISH) !== null; } catch { return true; } },
};

type KeyboardLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

async function enter() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  try {
    await el.requestFullscreen({ navigationUI: "hide" });
  } catch {
    return; // not a gesture after all, or not allowed here (iPhone Safari)
  }
  void (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(["Escape"])?.catch(() => {});
  void (screen.orientation as LockableOrientation | undefined)?.lock?.("landscape")?.catch(() => {});
}

export function toggleFullscreen() {
  if (document.fullscreenElement) {
    wish.set(false);
    void document.exitFullscreen().catch(() => {});
  } else {
    wish.set(true);
    void enter();
  }
}

export function mountFullscreen() {
  let leaving = false;
  addEventListener("pagehide", () => { leaving = true; });
  document.addEventListener("fullscreenchange", () => {
    // the player left by the browser's own means: stop asking
    if (!document.fullscreenElement && !leaving) wish.set(false);
  });
  addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (actionForKey(save.keybinds(), e.code) === "fullscreen") {
      e.preventDefault();
      toggleFullscreen();
    } else if (wish.get()) void enter();
  }, { capture: true });
  addEventListener("pointerup", (e) => {
    if (wish.get()) void enter();
    else if (e.pointerType === "touch" && !wish.decided()) { wish.set(true); void enter(); }
  }, { capture: true });
}
