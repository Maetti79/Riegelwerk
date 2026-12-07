import { decode as decodePNG, encode as encodePNG } from "fast-png";
import jpeg from "jpeg-js";
import { decode as decodeWebP, encode as encodeWebP, parseRiff } from "@stacksjs/ts-webp";
import { zipSync } from "fflate";
import { readBytes } from "./network.mjs";
import { validFilePath } from "./storage.mjs";
const maxPixels = 4_000_000;
function dimensions(w, h) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 || w * h > maxPixels) throw Error("Image dimensions exceed the supported range");
}
async function fromFile(store, path, limit) {
  const size = await store.size(path);
  if (size == null) throw Error("File not found: " + path);
  if (size > limit) throw Error("File too large");
  const object = await store.read(path);
  if (!object) throw Error("File no longer exists");
  return readBytes(object.body, limit);
}
// Public uploads can carry optional compressed profiles and text. Only pixel
// chunks are passed to the PNG decoder, with a bound on the inflated scanlines.
async function rasterPNG(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw Error("Invalid PNG header");
  const width = view.getUint32(16), height = view.getUint32(20);
  dimensions(width,height);
  const depth = bytes[24], channels = {0:1,2:3,3:1,4:2,6:4}[bytes[25]];
  if (!channels || ![1,2,4,8,16].includes(depth) || bytes[28] > 1) throw Error("Invalid PNG layout");
  const passes = bytes[28] === 0 ? [[0,0,1,1]] : [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
  let expected = 0;
  for (const [x,y,dx,dy] of passes) {
    if (x < width && y < height)
      expected += Math.ceil((height-y)/dy) * (1 + Math.ceil(Math.ceil((width-x)/dx) * depth * channels / 8));
  }
  const chunks = [bytes.subarray(0,8)], compressed = [];
  let ended = false;
  for (let at=8, count=0; at+12<=bytes.length;) {
    if (++count > 8192) throw Error("Unexpected number of PNG chunks");
    const length = view.getUint32(at), end = at + 12 + length;
    if (end > bytes.length) throw Error("Truncated PNG chunk");
    const type = String.fromCharCode(...bytes.subarray(at+4, at+8));
    if ((type === "IHDR" && at !== 8) || ["acTL","fcTL","fdAT"].includes(type)) throw Error("Expected one static PNG frame");
    if (["IHDR","PLTE","tRNS","IDAT","IEND"].includes(type)) chunks.push(bytes.subarray(at,end));
    if (type === "IDAT") compressed.push(bytes.subarray(at+8,end-4));
    if (type === "IEND") { ended = length === 0; break; }
    at = end;
  }
  if (!ended || !compressed.length) throw Error("Incomplete PNG");
  const reader = new Blob(compressed).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  let inflated = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      inflated += value.length;
      if (inflated > expected) {
        await reader.cancel();
        throw Error("PNG pixel data too large");
      }
    }
  } finally { reader.releaseLock(); }
  if (inflated !== expected) throw Error("Incomplete PNG pixel data");
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
function rgbaPNG(bytes) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  dimensions(header.getUint32(16), header.getUint32(20));
  const p = decodePNG(bytes, {
      checkCrc: true
    }),
    rgba = new Uint8Array(p.width * p.height * 4);
  const max = 2 ** p.depth - 1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const i = y * p.width + x,
      pos = i * p.channels;
    const sample = k => p.depth >= 8 ? p.data[pos + k] : p.data[y * Math.ceil(p.width * p.depth / 8) + (x * p.depth >> 3)] >> 8 - p.depth - x * p.depth % 8 & max;
    const to8 = n => Math.round(n * 255 / max);
    if (p.palette) {
      const c = p.palette[sample(0)];
      if (!c) throw Error("Invalid PNG palette");
      rgba.set([c[0], c[1], c[2], c[3] ?? 255], i * 4);
      continue;
    }
    const gray = p.channels <= 2,
      rgb = gray ? [sample(0), sample(0), sample(0)] : [sample(0), sample(1), sample(2)];
    const transparent = p.transparency && (gray ? sample(0) === p.transparency[0] : rgb.every((v, k) => v === p.transparency[k]));
    const alpha = p.channels === 2 || p.channels === 4 ? to8(sample(p.channels - 1)) : transparent ? 0 : 255;
    rgba.set([...rgb.map(to8), alpha], i * 4);
  }
  return {
    width: p.width,
    height: p.height,
    data: rgba
  };
}
function decodeImage(bytes) {
  if (bytes[0] === 137 && bytes[1] === 80) return rgbaPNG(bytes);
  if (bytes[0] === 255 && bytes[1] === 216) return jpeg.decode(bytes, {
    useTArray: true,
    maxResolutionInMP: maxPixels / 1e6,
    maxMemoryUsageInMB: 48,
    tolerantDecoding: false
  });
  if (String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") {
    let imageChunks = 0;
    for (const chunk of parseRiff(bytes)) {
      const d = chunk.data;
      if (["ANIM", "ANMF"].includes(chunk.fourCC)) throw Error("Animated WebP is unsupported");
      if (chunk.fourCC === "VP8X") dimensions(1 + d[4] + 256 * d[5] + 65536 * d[6], 1 + d[7] + 256 * d[8] + 65536 * d[9]);
      if (chunk.fourCC === "VP8 ") {
        dimensions((d[6] | d[7] << 8) & 16383, (d[8] | d[9] << 8) & 16383);
        imageChunks++;
      }
      if (chunk.fourCC === "VP8L") {
        dimensions(1 + (d[1] | (d[2] & 63) << 8), 1 + (d[2] >> 6 | d[3] << 2 | (d[4] & 15) << 10));
        imageChunks++;
      }
    }
    if (imageChunks !== 1) throw Error("Invalid WebP image");
    return decodeWebP(bytes);
  }
  throw Error("Expected PNG, JPEG or static WebP");
}
// Bilinear sampling uses premultiplied alpha to avoid dark edges on transparent thumbnails.
function resizeRGBA(source, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.max(0, Math.min(source.width - 1, (x + .5) * source.width / w - .5)),
      sy = Math.max(0, Math.min(source.height - 1, (y + .5) * source.height / h - .5));
    const x0 = Math.floor(sx),
      y0 = Math.floor(sy),
      fx = sx - x0,
      fy = sy - y0;
    let a = 0,
      r = 0,
      g = 0,
      b = 0;
    for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
      const p = 4 * (Math.min(source.height - 1, y0 + j) * source.width + Math.min(source.width - 1, x0 + k));
      const weight = (k ? fx : 1 - fx) * (j ? fy : 1 - fy) * source.data[p + 3];
      a += weight;
      r += weight * source.data[p];
      g += weight * source.data[p + 1];
      b += weight * source.data[p + 2];
    }
    out.set(a ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a)] : [0, 0, 0, 0], 4 * (y * w + x));
  }
  return out;
}
function fitImage(bytes, maxWidth, maxHeight) {
  const image = decodeImage(bytes);
  dimensions(image.width, image.height);
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = width === image.width && height === image.height ? image.data : resizeRGBA(image, width, height);
  return {width, height, data};
}
export async function normalizeProductImage(bytes, policy) {
  if (bytes[0] === 137) bytes = await rasterPNG(bytes);
  const pixels = fitImage(bytes, policy.maxEdge, policy.maxEdge);
  const result = policy.format === "webp" ? encodeWebP(pixels, {lossless:false, quality:policy.quality})
    : encodePNG({...pixels, channels:4});
  if (!result.length || result.length > 8 * 1024 * 1024) throw Error("Image output is too large");
  return result;
}
export function mediaTools(store) {
  return {
    image: {
      async resize(source, dest, maxWidth, maxHeight) {
        dimensions(maxWidth, maxHeight);
        if (!/\.png$/i.test(dest)) throw Error("Resize output must be a PNG path");
        const {width, height, data} = fitImage(await fromFile(store, source, 8 * 1024 * 1024), maxWidth, maxHeight);
        await store.write(dest, encodePNG({
          width,
          height,
          channels: 4,
          data
        }), "image/png");
        return {
          path: dest,
          width,
          height
        };
      }
    },
    zip: {
      async create(dest, inputs) {
        if (!dest.endsWith(".zip") || !Array.isArray(inputs) || !inputs.length || inputs.length > 256) throw Error("Expected a ZIP path and a list of files or folders");
        const names = new Set();
        for (const path of inputs) {
          if (typeof path !== "string" || !validFilePath(path, path.endsWith("/"))) throw Error("Invalid archive member");
          if (path.endsWith("/")) {
            names.add(path);
            for (const child of await store.list(path, 257)) if (child !== dest) names.add(child);
          } else if (path !== dest) names.add(path);
          if (names.size > 256) throw Error("Too many archive members");
        }
        const entries = Object.create(null);
        let sum = 0;
        for (const name of [...names].sort()) {
          if (!validFilePath(name, name.endsWith("/"))) throw Error("Invalid archive member");
          const bytes = name.endsWith("/") ? new Uint8Array() : await fromFile(store, name, 8 * 1024 * 1024 - sum);
          if (name === "__proto__" || name === "constructor" || name === "toString") throw Error("Unsupported archive member");
          sum += bytes.length;
          entries[name] = bytes;
        }
        const bytes = zipSync(entries, {
          level: 3
        });
        await store.write(dest, bytes, "application/zip");
        return {
          path: dest,
          entries: names.size,
          bytes: bytes.length
        };
      }
    }
  };
}
