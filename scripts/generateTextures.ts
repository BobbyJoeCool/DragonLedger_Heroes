/**
 * Generates the page texture tiles in `assets/textures/`.
 *
 * react-native-svg cannot render the `feTurbulence` filter the Database App
 * uses for its paper grain, so the grain is rendered once here into a small
 * seamless PNG that the app repeats over the page. The output is committed;
 * re-run only to change the texture:
 *
 *     npx tsx scripts/generateTextures.ts
 *
 * Side effect: writes `assets/textures/paper-grain.png`.
 */

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Tile edge in pixels. The tile repeats seamlessly in both directions. */
const SIZE = 256;

/** Grain color: Parchment ink (#2A1B0F). */
const INK = [0x2a, 0x1b, 0x0f] as const;

/** Mean opacity of the grain, matching the spec's "paper grain, 12% multiply". */
const STRENGTH = 0.12;

/**
 * Small deterministic pseudo-random generator (mulberry32), so the tile is
 * the same every time the script runs.
 *
 * @param seed - Any 32-bit integer.
 * @returns A function giving the next number in [0, 1) on each call.
 */
function makeRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Builds one octave of tileable value noise: a random lattice of `cells` × `cells`
 * points that wraps at the edges, smoothly interpolated to SIZE × SIZE.
 *
 * @param cells - Lattice points per side; higher means finer detail. Must divide into SIZE.
 * @param random - Random source from {@link makeRandom}.
 * @returns SIZE × SIZE values in [0, 1], row by row.
 */
function valueNoise(cells: number, random: () => number): Float32Array {
	const lattice = Array.from({ length: cells * cells }, random);
	const at = (x: number, y: number) =>
		lattice[((y % cells) * cells) + (x % cells)];
	/**
	 * Smoothstep easing between lattice points.
	 *
	 * @param t - Position between two points, 0..1.
	 * @returns The eased position.
	 */
	const fade = (t: number) => t * t * (3 - 2 * t);
	const out = new Float32Array(SIZE * SIZE);
	const step = SIZE / cells;
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const gx = Math.floor(x / step);
			const gy = Math.floor(y / step);
			const tx = fade((x % step) / step);
			const ty = fade((y % step) / step);
			const top = at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx;
			const bottom = at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx;
			out[y * SIZE + x] = top * (1 - ty) + bottom * ty;
		}
	}
	return out;
}

/**
 * Computes the CRC-32 that every PNG chunk ends with.
 *
 * @param bytes - Chunk type followed by chunk data.
 * @returns The unsigned CRC-32 value.
 */
function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let k = 0; k < 8; k++) {
			crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Wraps data in a PNG chunk: length, type, data, CRC.
 *
 * @param type - Four-letter chunk type, e.g. "IHDR".
 * @param data - Chunk payload.
 * @returns The encoded chunk.
 */
function chunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(typed));
	return Buffer.concat([length, typed, crc]);
}

/**
 * Encodes RGBA pixels as a PNG file.
 *
 * @param rgba - SIZE × SIZE × 4 bytes, row by row.
 * @returns The PNG file contents.
 */
function encodePng(rgba: Uint8Array): Buffer {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(SIZE, 0);
	header.writeUInt32BE(SIZE, 4);
	header[8] = 8; // bit depth
	header[9] = 6; // color type: RGBA
	const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
	for (let y = 0; y < SIZE; y++) {
		raw[y * (SIZE * 4 + 1)] = 0; // filter: none
		Buffer.from(rgba.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1);
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/**
 * Renders the paper grain: three octaves of fractal noise for fibres and
 * blotches, plus per-pixel speckle, drawn as ink with varying opacity.
 *
 * @returns PNG file contents.
 */
function paperGrain(): Buffer {
	const random = makeRandom(0x5eed);
	const octaves = [
		{ cells: 8, weight: 0.35 },
		{ cells: 32, weight: 0.35 },
		{ cells: 128, weight: 0.3 },
	].map(({ cells, weight }) => ({ noise: valueNoise(cells, random), weight }));

	const rgba = new Uint8Array(SIZE * SIZE * 4);
	for (let i = 0; i < SIZE * SIZE; i++) {
		let n = 0;
		for (const { noise, weight } of octaves) n += noise[i] * weight;
		const speckle = random() * 0.5;
		const darkness = Math.min(1, n * 0.75 + speckle * 0.5);
		rgba[i * 4] = INK[0];
		rgba[i * 4 + 1] = INK[1];
		rgba[i * 4 + 2] = INK[2];
		rgba[i * 4 + 3] = Math.round(255 * STRENGTH * 2 * darkness * darkness);
	}
	return encodePng(rgba);
}

const outDir = join(__dirname, "..", "assets", "textures");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "paper-grain.png"), paperGrain());
console.log(`Wrote ${join(outDir, "paper-grain.png")}`);
