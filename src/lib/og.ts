import { Resvg } from "@resvg/resvg-js";
import { formatDate } from "./format";
import { escapeXml } from "./xml";
import { categoryLabels, site } from "./site";
import { wrapText } from "./og-wrap";

export { wrapText } from "./og-wrap";

const WIDTH = 1200;
const HEIGHT = 630;

/** 現行サイトのパレット（src/styles/global.css の明地テーマ）。 */
const BG = "#f2f2f2";
const TEXT = "#1f2d40";
const MUTED = "#515d73";
const ACCENT = "#025959";

const FONT = "Hiragino Sans, Noto Sans JP, sans-serif";

/** OG 画像の寸法。BaseLayout の og:image:width / og:image:height と生成側を一致させるための公開定数。 */
export const OG_IMAGE_WIDTH = WIDTH;
export const OG_IMAGE_HEIGHT = HEIGHT;

export function renderOgPng(options: {
  title: string;
  date?: Date;
  category?: keyof typeof categoryLabels;
}): Uint8Array {
  const titleLines = wrapText(options.title);
  const eyebrow = options.category ? categoryLabels[options.category] : null;
  const footer = options.date ? `${formatDate(options.date)} / ${site.name}` : site.description;
  // 行数が少ないときは、タイトルの塊が上に寄りすぎないよう下げる（最大3行）。
  const titleTop = 250 + ((3 - titleLines.length) * 76) / 2;
  const titleSpans = titleLines
    .map(
      (line, index) =>
        `<tspan x="100" dy="${index === 0 ? 0 : 76}">${escapeXml(line)}</tspan>`
    )
    .join("");

  const svg = `<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${BG}"/>
  ${eyebrow ? `<text x="100" y="140" fill="${ACCENT}" font-size="26" font-family="${FONT}">${escapeXml(eyebrow)}</text>` : ""}
  <text x="100" y="${titleTop}" fill="${TEXT}" font-size="56" font-weight="600" font-family="${FONT}">${titleSpans}</text>
  <rect x="100" y="466" width="120" height="3" fill="${ACCENT}"/>
  <text x="100" y="524" fill="${MUTED}" font-size="24" font-family="${FONT}">${escapeXml(footer)}</text>
</svg>`;

  return new Resvg(svg, {
    fitTo: {
      mode: "width",
      value: WIDTH
    }
  })
    .render()
    .asPng();
}
