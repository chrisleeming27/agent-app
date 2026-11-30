// CHR-48: slope and height from LINZ LiDAR, checked against real Basemaps data
// for 51 Aro Street (e2e/fixtures/linz-elevation-aro.json). No network, no browser.
import { readFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { expect, test } from "@playwright/test";

import { linzRows, type LinzData } from "../lib/shared/linz";
import { decodePng, elevationFor } from "../lib/linz/server";

const fx = JSON.parse(readFileSync(path.join(__dirname, "fixtures/linz-elevation-aro.json"), "utf8"));

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "pure logic; run once"));

/** A 256x256 terrain-rgb PNG; pixels outside the real window repeat its nearest edge. */
function terrainTile(heightAt: (px: number, py: number) => number): Buffer {
  const raw = Buffer.alloc(256 * (1 + 256 * 4));
  for (let y = 0; y < 256; y++) {
    const row = y * (1 + 256 * 4);
    raw[row] = y % 2; // mix filter types 0 and 1 to exercise the decoder
    let prev = [0, 0, 0, 0];
    for (let x = 0; x < 256; x++) {
      const v = Math.round((heightAt(x, y) + 10000) * 10);
      const px = [(v >> 16) & 255, (v >> 8) & 255, v & 255, 255];
      for (let c = 0; c < 4; c++) raw[row + 1 + x * 4 + c] = raw[row] === 1 ? (px[c] - prev[c]) & 255 : px[c];
      prev = px;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const { tile } = fx;
const aroTile = terrainTile((px, py) => {
  const x = Math.min(tile.w - 1, Math.max(0, px - tile.px0));
  const y = Math.min(tile.h - 1, Math.max(0, py - tile.py0));
  return fx.heights_dm[y * tile.w + x] / 10;
});

function stub(tiles: Record<string, Buffer | number>) {
  const calls: string[] = [];
  const get = async (url: string) => {
    calls.push(url);
    if (url.endsWith("/attribution.json")) return Response.json(fx.attribution);
    const key = /WebMercatorQuad\/(\d+\/\d+\/\d+)\.png/.exec(url)?.[1] ?? "";
    const t = tiles[key] ?? tiles["*"];
    if (typeof t === "number") return Response.json({ message: "API Key Invalid" }, { status: t });
    return new Response(new Uint8Array(t), { headers: { "content-type": "image/png" } });
  };
  return { get, calls };
}

test("decodes a terrain-rgb tile back to the real heights", async () => {
  const img = await decodePng(new Uint8Array(aroTile));
  const i = ((tile.py0 + 5) * 256 + tile.px0 + 7) * 4;
  const h = -10000 + (img.pixels[i] * 65536 + img.pixels[i + 1] * 256 + img.pixels[i + 2]) / 10;
  expect(h).toBeCloseTo(fx.heights_dm[5 * tile.w + 7] / 10, 5);
});

test("51 Aro Street: height, slope and facing from the real LiDAR heights", async () => {
  const { get, calls } = stub({ [`${tile.z}/${tile.x}/${tile.y}`]: aroTile });
  const e = await elevationFor(fx.point, [fx.parcel], "Wellington City", "test-key", get);
  expect(e.status).toBe("ok");
  if (e.status !== "ok") return;
  // Same numbers the live service gave for this point and parcel.
  expect(e.height_m).toBeCloseTo(fx.live_result.height_m, 1);
  expect(e.slope_deg).toBeCloseTo(fx.live_result.slope_deg, 1);
  expect(e.aspect_deg).toBe(fx.live_result.aspect_deg);
  expect(e.aspect).toBe(fx.live_result.aspect);
  // Coarse footprints overlap (Hutt City 2025 has a higher priority here); the council name picks the right survey.
  expect(e.survey).toBe(fx.live_result.survey);
  expect(e.sampled).toBe("parcel");
  expect(calls.some((u) => u.includes("api=test-key") && u.includes("pipeline=terrain-rgb"))).toBe(true);

  const rows = linzRows({ titles: [], estates: [], parcels: [], building: null, valuation: null, elevation: e } as unknown as LinzData);
  expect(rows.map((r) => [r.label, r.value])).toEqual([
    ["Height above sea level", "About 35 m"],
    ["Slope of the section", "9° (moderate)"],
    ["Slope faces", "South"],
  ]);
  expect(rows[0].note).toBe("LINZ LiDAR: Wellington City LiDAR 1m DEM (2025), at the address point");
});

test("no parcel shape: samples a square around the address point", async () => {
  const { get } = stub({ "*": aroTile });
  const e = await elevationFor(fx.point, [], "Wellington City", "k", get);
  expect(e).toMatchObject({ status: "ok", sampled: "around_address", aspect: fx.live_around_address.aspect });
  if (e.status === "ok") expect(Math.round(e.slope_deg)).toBe(Math.round(fx.live_around_address.slope_deg));
});

test("no LiDAR survey covers the address: no_coverage, and no rows", async () => {
  const { get, calls } = stub({});
  const e = await elevationFor(fx.no_coverage_point, [], "Chatham Islands Territory", "k", get);
  expect(e).toEqual({ status: "no_coverage" });
  expect(calls.some((u) => u.endsWith(".png"))).toBe(false);
  const rows = linzRows({ titles: [], estates: [], parcels: [], building: null, valuation: null, elevation: e } as unknown as LinzData);
  expect(rows).toEqual([]);
});

test("Basemaps' 0 m filler tile counts as no coverage", async () => {
  const { get } = stub({ "*": terrainTile(() => 0) });
  expect(await elevationFor(fx.point, [fx.parcel], "Wellington City", "k", get)).toEqual({ status: "no_coverage" });
});

test("a tile error throws, so the lookup records a failure", async () => {
  const { get } = stub({ "*": 400 });
  await expect(elevationFor(fx.point, [fx.parcel], "Wellington City", "bad", get)).rejects.toThrow(/elevation tile failed \(400\)/);
});

test("fact sheet: slope and height rows under Title and land, tagged Public record", async ({ page }) => {
  await page.goto("/f/qr-test");
  const row = (label: string) => page.locator(".fact", { hasText: label });
  await expect(row("Height above sea level")).toContainText("About 35 m");
  await expect(row("Slope of the section")).toContainText("9° (moderate)");
  await expect(row("Slope faces")).toContainText("South");
  for (const l of ["Height above sea level", "Slope of the section", "Slope faces"]) {
    await expect(row(l)).toContainText("Public record");
    await expect(row(l)).toContainText("Wellington City LiDAR 1m DEM (2025)");
  }
});

test("fact sheet: no elevation rows where there's no LiDAR", async ({ page }) => {
  await page.goto("/f/no-lidar");
  await expect(page.getByRole("heading", { name: "Title and land" })).toBeVisible();
  await expect(page.getByText("Height above sea level")).toHaveCount(0);
  await expect(page.getByText("Slope of the section")).toHaveCount(0);
});
