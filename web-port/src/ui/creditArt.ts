import type { BMFont } from "../engine/bmfont.ts";

const GITHUB_MARK = "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z";

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return { c, g: c.getContext("2d")! };
};

export function nameLogo(font: BMFont, img: CanvasImageSource, text: string): HTMLCanvasElement {
  const pad = 14;
  let w = 0, adv = 0, top = Infinity, bottom = 0;
  for (const ch of text) {
    const gl = font.glyphs.get(ch.charCodeAt(0));
    if (!gl) continue;
    w = Math.max(w, adv + gl.xoffset + gl.w);
    adv += gl.xadvance;
    top = Math.min(top, gl.yoffset);
    bottom = Math.max(bottom, gl.yoffset + gl.h);
  }
  const glyphs = canvas(w + pad * 2, bottom - top + pad * 2);
  let x = pad;
  for (const ch of text) {
    const gl = font.glyphs.get(ch.charCodeAt(0));
    if (!gl) continue;
    glyphs.g.drawImage(img, gl.x, gl.y, gl.w, gl.h, x + gl.xoffset, pad + gl.yoffset - top, gl.w, gl.h);
    x += gl.xadvance;
  }
  const px = glyphs.g.getImageData(0, 0, glyphs.c.width, glyphs.c.height);
  for (let i = 0; i < px.data.length; i += 4) {
    const lum = (px.data[i] + px.data[i + 1] + px.data[i + 2]) / 3;
    px.data[i + 3] = px.data[i + 3] * Math.min(1, Math.max(0, (lum - 90) / 110));
    px.data[i] = px.data[i + 1] = px.data[i + 2] = 0;
  }
  glyphs.g.putImageData(px, 0, 0);
  const out = canvas(glyphs.c.width, glyphs.c.height);
  const ring = (r: number, fill: string | CanvasGradient) => {
    const layer = canvas(out.c.width, out.c.height);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
      for (const k of [r, r * 0.6]) layer.g.drawImage(glyphs.c, Math.cos(a) * k, Math.sin(a) * k);
    }
    layer.g.globalCompositeOperation = "source-in";
    layer.g.fillStyle = fill;
    layer.g.fillRect(0, 0, layer.c.width, layer.c.height);
    out.g.drawImage(layer.c, 0, 0);
  };
  const grad = out.g.createLinearGradient(0, pad, 0, out.c.height - pad);
  grad.addColorStop(0, "#ffe04a");
  grad.addColorStop(1, "#ff9000");
  ring(12, "#f07a00");
  ring(10, grad);
  out.g.drawImage(glyphs.c, 0, 0);
  return out.c;
}

export function iconFace(kind: "github" | "kofi" | "updates", size: number): HTMLCanvasElement {
  const { c, g } = canvas(size, size);
  const k = size / 63, inset = 6.5 * k, s = size - inset * 2;
  const grad = g.createLinearGradient(0, inset, 0, size - inset);
  const [hi, lo] = { github: ["#4a525c", "#1b1f24"], kofi: ["#5cc8f0", "#1a92c8"], updates: ["#9be84a", "#3c9c0a"] }[kind];
  grad.addColorStop(0, hi);
  grad.addColorStop(1, lo);
  g.beginPath();
  g.roundRect(inset, inset, s, s, 7 * k);
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 1.5 * k;
  g.strokeStyle = "#101010";
  g.stroke();
  g.fillStyle = "#fff";
  if (kind === "github") {
    g.save();
    g.translate(size / 2 - 17 * k, size / 2 - 17 * k);
    g.scale((34 * k) / 16, (34 * k) / 16);
    g.fill(new Path2D(GITHUB_MARK));
    g.restore();
    return c;
  }
  if (kind === "updates") {
    const x = size / 2 - 12 * k, y = size / 2 - 15 * k;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 17 * k, y);
    g.lineTo(x + 24 * k, y + 7 * k);
    g.lineTo(x + 24 * k, y + 30 * k);
    g.lineTo(x, y + 30 * k);
    g.closePath();
    g.fill();
    g.fillStyle = "#3c9c0a";
    for (const ly of [10, 16, 22]) g.fillRect(x + 5 * k, y + ly * k, 14 * k, 2.6 * k);
    return c;
  }
  const cx = size / 2 - 3 * k, cy = size / 2 + 1 * k;
  g.beginPath();
  g.roundRect(cx - 14 * k, cy - 11 * k, 26 * k, 23 * k, [2 * k, 2 * k, 9 * k, 9 * k]);
  g.fill();
  g.lineWidth = 4.5 * k;
  g.strokeStyle = "#fff";
  g.beginPath();
  g.arc(cx + 14 * k, cy - 2 * k, 6 * k, -Math.PI / 2, Math.PI / 2);
  g.stroke();
  g.fillStyle = "#ff5e5b";
  g.beginPath();
  g.moveTo(cx - 1 * k, cy + 6 * k);
  g.bezierCurveTo(cx - 12 * k, cy - 1 * k, cx - 6 * k, cy - 10 * k, cx - 1 * k, cy - 4 * k);
  g.bezierCurveTo(cx + 4 * k, cy - 10 * k, cx + 10 * k, cy - 1 * k, cx - 1 * k, cy + 6 * k);
  g.fill();
  return c;
}

export function badge(size: number): HTMLCanvasElement {
  const { c, g } = canvas(size, size);
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - size * 0.1, 0, Math.PI * 2);
  g.fillStyle = "#e0222a";
  g.fill();
  g.fillStyle = "#fff";
  g.font = `800 ${size * 0.62}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("!", size / 2, size / 2 + size * 0.03);
  return c;
}
