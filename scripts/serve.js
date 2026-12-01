import http from "node:http";
import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};
const port = Number(process.env.PORT || 4173);
http
  .createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      const file = resolve(
        root,
        "." + (path.endsWith("/") ? path + "index.html" : path),
      );
      if (!file.startsWith(resolve(root) + sep)) throw new Error("path");
      const info = await stat(file);
      if (!info.isFile()) throw new Error("file");
      const headers = {
        "Content-Type": types[extname(file)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "Accept-Ranges": "bytes",
      };
      let start = 0,
        end = info.size - 1;
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match && (match[1] || match[2])) {
          start = match[1]
            ? Number(match[1])
            : Math.max(0, info.size - Number(match[2]));
          if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
        } else start = info.size;
        if (start > end || start >= info.size) {
          res.writeHead(416, { "Content-Range": "bytes */" + info.size });
          res.end();
          return;
        }
        headers["Content-Range"] =
          "bytes " + start + "-" + end + "/" + info.size;
      }
      headers["Content-Length"] = end - start + 1;
      res.writeHead(range ? 206 : 200, headers);
      if (req.method === "HEAD" || info.size === 0) return res.end();
      const stream = createReadStream(file, { start, end });
      stream.on("error", (error) => res.destroy(error));
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  })
  .listen(port, "127.0.0.1", () =>
    console.log("Choirbench running on http://127.0.0.1:" + port),
  );
