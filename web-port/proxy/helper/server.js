import { createServer } from "node:http";
import { gzip } from "node:zlib";
import handler from "./gd.js";

createServer(async (req, res) => {
  if (req.url === "/health") return res.end("ok");
  if (req.url !== "/levels") return res.writeHead(404).end();
  res.status = code => { res.statusCode = code; return res; };
  res.send = body => {
    if (res.statusCode !== 200 || body.length < 1024 || !req.headers["accept-encoding"]?.split(",").some(v => v.trim() === "gzip")) {
      return res.end(body);
    }
    gzip(body, { level: 1 }, (error, compressed) => {
      if (error || compressed.length >= body.length) return res.end(body);
      res.setHeader("Content-Encoding", "gzip");
      res.end(compressed);
    });
  };
  try {
    await handler(req, res);
  } catch {
    res.writeHead(502).end("unavailable");
  }
}).listen(Number(process.env.PORT ?? 10000), "0.0.0.0");
