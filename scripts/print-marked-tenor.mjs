// Build a vector PDF using the same engraver and the repository's Playwright Chromium.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const part = process.argv[2] || "tenor";
if (!["soprano", "alto", "tenor", "bass"].includes(part)) throw new Error("Unknown part");
const name = part[0].toUpperCase() + part.slice(1);
const root = fileURLToPath(new URL("../", import.meta.url));
const pages = JSON.parse(
  execFileSync("uv", ["run", "scripts/engrave-staves.py", "--print-pages", "--part", part], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 12_000_000,
  }),
);
const browser = await chromium.launch(
  process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {},
);
try {
  const tab = await browser.newPage();
  const sheets = pages
    .map(
      (svg, i) => `<section>
    <header><div><h1>Hallelujah</h1><p>Messiah, HWV 56 · George Frideric Handel</p></div><strong>${name}</strong></header>
    <div class="music">${svg}</div>
    <footer><span>Notes and underlay · Joshua Koo, Mutopia 459<br>${name} dynamics · Ebenezer Prout, Novello (1902), pp. 149–157</span><span>${i + 1} / ${pages.length}</span></footer>
  </section>`,
    )
    .join("");
  await tab.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Hallelujah | ${name}</title>
    <style>
      @page{size:letter;margin:0}*{box-sizing:border-box}body{margin:0;color:#161616}
      section{width:8.5in;height:11in;padding:.40in .43in .35in;break-after:page;display:flex;flex-direction:column}
      section:last-child{break-after:auto}header,footer{display:flex;justify-content:space-between;align-items:baseline}
      header{margin-bottom:.15in;border-bottom:.6pt solid #777;padding-bottom:.08in}
      header h1{font:600 22pt Georgia,serif;margin:0}header p{font:11pt Georgia,serif;margin:3pt 0 0}
      header strong{font:600 15pt Georgia,serif}.music>svg{display:block;width:100%;height:auto}
      footer{margin-top:auto;border-top:.5pt solid #999;padding-top:5pt;font:8pt/1.4 Arial,sans-serif;color:#444}
    </style>${sheets}</html>`);
  await tab.pdf({
    path: root + `/public/score/hallelujah-${part}-marked.pdf`,
    preferCSSPageSize: true,
    printBackground: true,
  });
  console.log(`Printed ${pages.length} pages`);
} finally {
  await browser.close();
}
