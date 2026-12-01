import https from "node:https";

const OP_HOST = "103.160.12.43";
const OP_ORIGIN = `https://${OP_HOST}`;

function readRawBody(req) {
  if (req.method === "GET" || req.method === "HEAD") {
    return Promise.resolve(Buffer.alloc(0));
  }

  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
    if (typeof req.body === "string") return Promise.resolve(Buffer.from(req.body, "utf8"));
    if (typeof req.body === "object") {
      const contentType = String(req.headers["content-type"] || "");
      if (contentType.includes("application/x-www-form-urlencoded")) {
        return Promise.resolve(
          Buffer.from(new URLSearchParams(req.body).toString(), "utf8")
        );
      }
      return Promise.resolve(Buffer.from(JSON.stringify(req.body), "utf8"));
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export default async function handler(req, res) {
  const reqUrl = new URL(req.url || "/", "http://localhost");
  const routeParam = reqUrl.searchParams.get("route");
  const targetParam = reqUrl.searchParams.get("target");
  if (routeParam !== null) {
    reqUrl.searchParams.delete("route");
  }
  if (targetParam !== null) {
    reqUrl.searchParams.delete("target");
  }

  const isCrm = targetParam === "crm" || reqUrl.pathname.startsWith("/crm-mos-proxy");
  const basePrefix = isCrm ? "/crm-mos" : "/mos";
  const cleanRoute = (
    routeParam ?? reqUrl.pathname.replace(/^\/(?:crm-)?mos-proxy\/?/, "")
  ).replace(/^\/+/, "");

  if (cleanRoute === "reset-session") {
    res.setHeader("Set-Cookie", "PHPSESSID=; Path=/; Max-Age=0; HttpOnly");
    res.statusCode = 200;
    res.end("ok");
    return;
  }

  const qs = reqUrl.searchParams.toString();
  const targetPath = `${basePrefix}/${cleanRoute}${qs ? `?${qs}` : ""}`;

  try {
    const bodyBuffer = await readRawBody(req);

    const headers = {
      host: OP_HOST,
      origin: OP_ORIGIN,
      referer: isCrm ? `${OP_ORIGIN}/crm-mos/` : `${OP_ORIGIN}/mos/login.php`,
    };

    if (req.headers["content-type"]) {
      headers["content-type"] = req.headers["content-type"];
    }
    if (req.headers.cookie) {
      headers.cookie = req.headers.cookie;
    }
    if (req.headers.authorization) {
      headers.authorization = req.headers.authorization;
    }
    if (req.headers["x-requested-with"]) {
      headers["x-requested-with"] = req.headers["x-requested-with"];
    }
    if (req.headers.accept) {
      headers.accept = req.headers.accept;
    }
    if (bodyBuffer.length > 0) {
      headers["content-length"] = String(bodyBuffer.length);
    }

    await new Promise((resolve, reject) => {
      const proxyReq = https.request(
        {
          hostname: OP_HOST,
          port: 443,
          path: targetPath,
          method: req.method || "GET",
          headers,
          rejectUnauthorized: false,
          timeout: 25000,
        },
        (proxyRes) => {
          res.statusCode = proxyRes.statusCode || 502;

          const passHeaders = ["content-type", "content-disposition", "cache-control"];
          for (const h of passHeaders) {
            if (proxyRes.headers[h]) {
              res.setHeader(h, proxyRes.headers[h]);
            }
          }

          if (proxyRes.headers.location) {
            res.setHeader(
              "location",
              String(proxyRes.headers.location)
                .replace(/^https?:\/\/103\.160\.12\.43\/mos/i, "/mos-proxy")
                .replace(/^\/mos(?=\/|$)/i, "/mos-proxy")
            );
          }

          const setCookie = proxyRes.headers["set-cookie"];
          if (Array.isArray(setCookie) && setCookie.length > 0) {
            res.setHeader(
              "set-cookie",
              setCookie.map((c) =>
                c
                  .replace(/;\s*domain=[^;]+/gi, "")
                  .replace(/;\s*path=\/(?:crm-)?mos\/?/gi, "; Path=/")
              )
            );
          }

          proxyRes.pipe(res);
          proxyRes.on("end", resolve);
          proxyRes.on("error", reject);
        }
      );

      proxyReq.on("timeout", () => {
        proxyReq.destroy(new Error("OP_TIMEOUT"));
      });
      proxyReq.on("error", reject);

      if (bodyBuffer.length > 0) {
        proxyReq.write(bodyBuffer);
      }
      proxyReq.end();
    });
  } catch (err) {
    console.error("[MOS Proxy Error]", err?.message || err);
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Gagal terhubung ke server OP." }));
    }
  }
}
