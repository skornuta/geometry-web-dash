import type { Renderer } from "../engine/renderer.ts";
import type { LoadedFont } from "../engine/bmfont.ts";
import type { UpdateEntry } from "../updates.ts";
import { drawUiSprite, type UiSprites } from "./sprites.ts";
import { MenuHost, MenuItem, UiMenu } from "./controls.ts";
import {
  DROP_BACK_SIZE_MULT, DROP_DIM_OPACITY, MORE_OPTIONS_ARROW_FRAME, MORE_OPTIONS_ARROW_INSET,
  MORE_OPTIONS_ARROW_SIZE_MULT, dropDownLayout, drawLabel,
} from "./optionsMenu.ts";
import { drawDropDownPanel, type Loose } from "./optionsOverlay.ts";
import { wrapLines } from "./endLevelMenu.ts";
import { limitScale } from "./accountWidgets.ts";

const HEIGHT = 220;
const TEXT_W = 300;
const LINE_H = 20;
const TEXT_SCALE = 0.65;
const PAGE_LINES = Math.floor((HEIGHT - 70) / (LINE_H * TEXT_SCALE));

export interface UpdatesDeps {
  renderer: Renderer;
  sprites: UiSprites;
  font: LoadedFont;
  goldFont: LoadedFont;
  chatFont: LoadedFont;
  white: Loose;
  entries: readonly UpdateEntry[];
  onClose(): void;
}

export class UpdatesLayer {
  readonly menu = new UiMenu("updates");
  private readonly deps: UpdatesDeps;
  private readonly host: MenuHost;
  private readonly back: MenuItem;
  private readonly arrows: [MenuItem, MenuItem];
  private readonly pages: { entry: UpdateEntry; lines: string[]; part: number; parts: number }[] = [];
  private page = 0;

  constructor(deps: UpdatesDeps) {
    this.deps = deps;
    for (const entry of deps.entries) {
      const lines = entry.items.flatMap((item) => wrapLines(deps.chatFont, `- ${item}`, TEXT_W / TEXT_SCALE));
      const parts = Math.max(1, Math.ceil(lines.length / PAGE_LINES));
      for (let i = 0; i < parts; i++) this.pages.push({ entry, lines: lines.slice(i * PAGE_LINES, (i + 1) * PAGE_LINES), part: i + 1, parts });
    }
    this.back = this.menu.add(new MenuItem({
      id: "back", frame: deps.sprites.require("GJ_arrow_03_001.png"),
      sizeMult: DROP_BACK_SIZE_MULT, onActivate: () => deps.onClose(),
    }));
    const arrow = deps.sprites.require(MORE_OPTIONS_ARROW_FRAME);
    const pager = (id: string, step: number, flipX: boolean) => new MenuItem({
      id, sizeMult: MORE_OPTIONS_ARROW_SIZE_MULT,
      content: { w: arrow.frame.sourceW * 0.5, h: arrow.frame.sourceH * 0.5 },
      render: (r, x, y, scale) => drawUiSprite(r, arrow, x, y, { scale, flipX }),
      onActivate: () => this.turn(step),
    });
    this.arrows = [this.menu.add(pager("prev-page", -1, false)), this.menu.add(pager("next-page", 1, true))];
    this.host = new MenuHost(deps.renderer.canvas, [this.menu], () => this.scale());
  }

  private turn(step: number) {
    const n = this.pages.length;
    this.page = (this.page + step + n) % n;
  }

  private scale(): number {
    const c = this.deps.renderer.canvas;
    return Math.min(c.height / 320, c.width / 480);
  }

  handleKey(code: string): boolean {
    if (code === "Escape") { this.deps.onClose(); return true; }
    if (code === "ArrowLeft") { this.turn(-1); return true; }
    if (code === "ArrowRight") { this.turn(1); return true; }
    return false;
  }

  update(dt: number) {
    this.host.update(dt);
  }

  layout(viewW: number, viewH: number) {
    const L = dropDownLayout(viewW, viewH, HEIGHT, 1);
    this.menu.setPosition(0, 0);
    this.back.x = L.backX;
    this.back.y = L.backY;
    const [prev, next] = this.arrows;
    prev.x = -viewW / 2 + MORE_OPTIONS_ARROW_INSET;
    next.x = viewW / 2 - MORE_OPTIONS_ARROW_INSET;
    prev.y = next.y = 0;
  }

  draw(viewW: number, viewH: number) {
    const { renderer, sprites, font, goldFont, chatFont, white } = this.deps;
    const L = dropDownLayout(viewW, viewH, HEIGHT, 1);
    renderer.draw(white.tex, white.texW, white.texH, white.frame, 0, 0, viewW, viewH, 0, 0, 0, 0, DROP_DIM_OPACITY);
    drawDropDownPanel(renderer, sprites, font, white, L, "What's New");
    const pg = this.pages[this.page];
    const top = L.bottom + L.height;
    if (pg) {
      const title = pg.parts > 1 ? `${pg.entry.title} (${pg.part}/${pg.parts})` : pg.entry.title;
      drawLabel(renderer, goldFont, title, 0, top - 24, limitScale(goldFont, title, TEXT_W, 0.6));
      drawLabel(renderer, font, `${pg.entry.date}   ${this.page + 1} / ${this.pages.length}`, 0, top - 42, 0.35);
      pg.lines.forEach((line, i) => {
        drawLabel(renderer, chatFont, line, -TEXT_W / 2, top - 60 - (i + 0.5) * LINE_H * TEXT_SCALE, TEXT_SCALE, -1);
      });
    }
    this.menu.draw(renderer);
  }

  dispose() {
    this.host.dispose();
  }
}
