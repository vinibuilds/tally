import { expect, test } from "@playwright/test";

// Intent (ask: the favicon should be the installed app's icon): every icon an install uses, the
// manifest's icons and the apple-touch-icon, draws the favicon's design at its declared size. The
// full-bleed ones (maskable, apple-touch) are opaque and keep the marks inside the 40% safe-zone
// circle, so Android's masks and iPhone's rounded corners do not cut them.
test("installed app icons draw the favicon, uncropped", async ({ page }) => {
  await page.goto("/");
  const { manifestIcons, appleIcon } = await page.evaluate(async () => {
    const href = (rel: string) =>
      document.querySelector(`link[rel="${rel}"]`)?.getAttribute("href");
    const manifest = await (await fetch(href("manifest") ?? "")).json();
    const apple = document.querySelector('link[rel="apple-touch-icon"]');
    return {
      manifestIcons: manifest.icons.map((i: { src: string; sizes: string; purpose?: string }) => ({
        src: i.src,
        size: Number.parseInt(i.sizes, 10),
        fullBleed: i.purpose === "maskable",
      })) as { src: string; size: number; fullBleed: boolean }[],
      appleIcon: {
        src: apple?.getAttribute("href") ?? "",
        size: Number.parseInt(apple?.getAttribute("sizes") ?? "", 10),
        fullBleed: true,
      },
    };
  });
  expect(manifestIcons.filter((i) => i.fullBleed).length, "maskable icons").toBeGreaterThan(0);
  // 180 px is the iPhone home-screen icon size Apple documents for apple-touch-icon.
  expect(appleIcon.size).toBe(180);

  for (const icon of [...manifestIcons, appleIcon]) {
    const seen = await page.evaluate(async ({ src, size, fullBleed }) => {
      const load = (url: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`cannot load ${url}`));
          img.src = url;
        });
      const draw = (img: HTMLImageElement, under?: number[]) => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const g = canvas.getContext("2d");
        if (!g) throw new Error("no 2d canvas");
        if (under) {
          g.fillStyle = `rgb(${under.join(",")})`;
          g.fillRect(0, 0, size, size);
        }
        g.drawImage(img, 0, 0, size, size);
        return g.getImageData(0, 0, size, size).data;
      };
      const png = await load(src);
      const icon = draw(png);
      const at = (data: Uint8ClampedArray, i: number) => data[i] ?? 0;
      const corner = [0, 1, 2].map((c) => at(icon, c));
      const favicon = draw(
        await load(document.querySelector('link[rel="icon"]')?.getAttribute("href") ?? ""),
        fullBleed ? corner : undefined,
      );
      let differing = 0;
      let minAlpha = 255;
      let markOutsideSafeZone = 0;
      for (let p = 0; p < size * size; p++) {
        const o = p * 4;
        const gap = Math.max(
          ...[0, 1, 2, 3].map((c) => Math.abs(at(icon, o + c) - at(favicon, o + c))),
        );
        if (gap > 48) differing++;
        minAlpha = Math.min(minAlpha, at(icon, o + 3));
        const x = (p % size) + 0.5 - size / 2;
        const y = Math.floor(p / size) + 0.5 - size / 2;
        const ink = Math.max(...corner.map((v, c) => Math.abs(at(icon, o + c) - v)));
        if (Math.hypot(x, y) > size * 0.4 && ink > 8) markOutsideSafeZone++;
      }
      return {
        width: png.naturalWidth,
        height: png.naturalHeight,
        differingShare: differing / (size * size),
        minAlpha,
        markOutsideSafeZone,
      };
    }, icon);

    expect(seen.width, icon.src).toBe(icon.size);
    expect(seen.height, icon.src).toBe(icon.size);
    // Anti-aliased edges may differ a little between rasterizers; a moved mark or corner would not.
    expect(seen.differingShare, icon.src).toBeLessThan(0.002);
    if (icon.fullBleed) {
      expect(seen.minAlpha, icon.src).toBe(255);
      expect(seen.markOutsideSafeZone, icon.src).toBe(0);
    }
  }
});
