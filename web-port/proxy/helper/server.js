import { createServer } from "node:http";
import handler from "./gd.js";

createServer(async (req, res) => {
  if (req.url === "/health") return res.end("ok");
  if (req.url !== "/levels") return res.writeHead(404).end();
  res.status = code => { res.statusCode = code; return res; };
  res.send = body => res.end(body);
  try {
    await handler(req, res);
  } catch {
    res.writeHead(502).end("unavailable");
  }
}).listen(Number(process.env.PORT ?? 10000), "0.0.0.0");
