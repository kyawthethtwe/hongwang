import { crc32, deflateSync } from 'node:zlib';

/** Plain drawn stand-ins for ID photos in the dev seed (a card outline, or a face holding one). No real documents. */
type Rgb = [number, number, number];
const W = 480;
const H = 320;

function png(pixel: (x: number, y: number) => Rgb): Buffer {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) raw.set(pixel(x, y), y * (W * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const inBox = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const BG: Rgb = [236, 239, 236];
const CARD: Rgb = [250, 251, 250];
const INK: Rgb = [160, 170, 168];

/** A card: photo box on the left, text lines on the right. `tint` tells the sides apart. */
export function cardPlaceholder(tint: Rgb, back = false): Buffer {
  return png((x, y) => {
    if (!inBox(x, y, 40, 50, 440, 270)) return BG;
    if (inBox(x, y, 40, 50, 440, 80)) return tint;
    if (!back && inBox(x, y, 64, 100, 164, 230)) return INK;
    const line = back ? inBox(x, y, 64, 110, 416, 230) && (y - 110) % 28 < 8 : inBox(x, y, 190, 104, 410, 230) && (y - 104) % 26 < 9;
    return line ? INK : CARD;
  });
}

/** A face with a card held up beside it. */
export function selfiePlaceholder(tint: Rgb): Buffer {
  return png((x, y) => {
    const face = (x - 170) ** 2 / 70 ** 2 + (y - 130) ** 2 / 85 ** 2 <= 1;
    const shoulders = y > 230 && (x - 170) ** 2 / 140 ** 2 + (y - 330) ** 2 / 110 ** 2 <= 1;
    if (inBox(x, y, 280, 150, 440, 250)) return inBox(x, y, 280, 150, 440, 166) ? tint : inBox(x, y, 292, 178, 330, 236) ? INK : CARD;
    if (face || shoulders) return [196, 178, 160];
    return BG;
  });
}
