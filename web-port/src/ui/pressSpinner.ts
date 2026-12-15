/**
 * A ring that spins where the player pressed Play, while the screen fades and
 * the level's page is fetched. The level's own loading screen (index.html)
 * carries on with the same ring. Not taken from the game.
 */
let last: { x: number; y: number } | null = null;
if (typeof addEventListener === "function") {
  addEventListener("pointerdown", (e) => { last = { x: e.clientX, y: e.clientY }; }, { capture: true });
  addEventListener("keydown", () => { last = null; }, { capture: true });
}

/** where the ring is, as fractions of the window, for the level's loading screen to carry on from */
function remember(fx: number, fy: number, fs: number) {
  try { sessionStorage.setItem("gw-ring", JSON.stringify({ fx, fy, fs })); } catch { /* storage off */ }
}

/**
 * With `at`, the caller draws its own ring there (fractions of the window: centre
 * and diameter over the height) and this only hands the place on.
 */
export function showPressSpinner(at?: { fx: number; fy: number; fs: number }) {
  if (at) { remember(at.fx, at.fy, at.fs); return; }
  if (typeof document === "undefined" || document.getElementById("gw-press-ring")) return;
  if (!document.getElementById("gw-press-style")) {
    const st = document.createElement("style");
    st.id = "gw-press-style";
    st.textContent = "@keyframes gw-press { to { transform: translate(-50%, -50%) rotate(360deg); } }";
    document.head.appendChild(st);
  }
  const size = Math.round(innerHeight * 0.11), w = Math.max(4, Math.round(innerHeight * 0.013));
  const ring = document.createElement("div");
  ring.id = "gw-press-ring";
  Object.assign(ring.style, {
    position: "fixed", zIndex: "20", pointerEvents: "none", boxSizing: "border-box",
    left: `${last?.x ?? innerWidth / 2}px`, top: `${last?.y ?? innerHeight / 2}px`,
    width: `${size}px`, height: `${size}px`, borderRadius: "50%",
    border: `${w}px solid rgba(255,255,255,.25)`, borderTopColor: "#fff",
    transform: "translate(-50%, -50%)", animation: "gw-press .8s linear infinite",
    filter: "drop-shadow(0 0 3px rgba(0,0,0,.8))",
  } satisfies Partial<CSSStyleDeclaration>);
  remember((last?.x ?? innerWidth / 2) / innerWidth, (last?.y ?? innerHeight / 2) / innerHeight, size / innerHeight);
  document.body.appendChild(ring);
}
