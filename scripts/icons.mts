/** Makes the browser and home screen icons from public/logo.svg. Run it again after changing the logo. */
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const logo = `data:image/svg+xml;base64,${(await readFile("public/logo.svg")).toString("base64")}`;
const browser = await chromium.launch();
const page = await browser.newPage();

async function draw(size: number, { background = "transparent", margin = 0 } = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;background:${background}"><img src="${logo}" style="display:block;box-sizing:border-box;width:${size}px;height:${size}px;padding:${margin}px">`,
  );
  await page.locator("img").evaluate((image: HTMLImageElement) => image.decode());
  return page.screenshot({ omitBackground: true });
}

/** An .ico file is a short index followed by ordinary PNG files. */
function toIco(images: { size: number; png: Buffer }[]) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const icons = [];
for (const size of [16, 32, 48]) icons.push({ size, png: await draw(size) });
await writeFile("app/favicon.ico", toIco(icons));
// Phones cut the corners themselves and show anything clear as black.
await writeFile("app/apple-icon.png", await draw(180, { background: "#FFFFFF", margin: 20 }));
for (const size of [192, 512]) await writeFile(`public/icon-${size}.png`, await draw(size));
// Android cuts this one to a circle, so the logo stays well inside.
await writeFile("public/icon-maskable.png", await draw(512, { background: "#FFFFFF", margin: 96 }));
await browser.close();
