import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  await page.route("**/render-check", route => route.fulfill({
    contentType: "text/html", body: '<canvas width="64" height="64" style="height:64px"></canvas>',
  }));
  await page.goto(`http://localhost:${process.env.GD_PORT ?? 3222}/render-check`);
  const result = await page.evaluate(async () => {
    const { Renderer } = await import("/src/engine/renderer.ts");
    const canvas = document.querySelector("canvas");
    const r = new Renderer(canvas), gl = r.ctx;
    const textures = Array.from({ length: 10 }, (_, i) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
        new Uint8Array([i * 25, 0, 255 - i * 25, 255]));
      return tex;
    });
    const draw = (i, x, size, blend) => r.draw(textures[i], 1, 1, { x: 0, y: 0, w: 1, h: 1 },
      x, 0, size, size, 0, 1, 1, 1, 1, blend);
    const row = () => {
      const data = new Uint8Array(canvas.width * 4);
      gl.readPixels(0, 32, canvas.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return [...data];
    };
    const render = split => {
      r.begin();
      for (let i = 0; i < textures.length; i++) {
        if (i === 0 || i === 9) r.camera = { x: i, y: 0, scale: 1 };
        draw(i, i * 6 - 27, 6);
        if (split) r.flush();
      }
      r.flush();
      return row();
    };
    const batched = render(false), separate = render(true);
    r.camera = { x: 0, y: 0, scale: 1 };
    const glow = width => {
      canvas.style.width = width + "px";
      r.resize();
      r.begin();
      draw(0, 0, width);
      r.beginPostLayer();
      draw(9, 0, 8, "additive");
      r.applyPost({ gray: 0, grayTint: [1, 1, 1], grayLum: false, sepia: 0,
        invert: [0, 0, 0, 0], hueDeg: 0, changeC: [1, 1, 1], changeB: [0, 0, 0] });
      const pixels = row();
      return [pixels.slice(0, 4), pixels.slice(width * 2, width * 2 + 4)];
    };
    return { batched, separate, colors: [glow(64), glow(96)], error: gl.getError() };
  });
  assert.equal(result.error, 0);
  assert.deepEqual(result.batched, result.separate);
  for (const colors of result.colors) assert.deepEqual(colors, [[0, 0, 255, 255], [225, 0, 255, 255]]);
  console.log("Texture batches, camera changes and layered glow before and after resize passed.");
} finally {
  await browser.close();
}
