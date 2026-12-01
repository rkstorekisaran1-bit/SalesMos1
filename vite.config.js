import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { registerApiMiddleware } from "./server/apiMiddleware.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function setApiSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, statusCode, payload) {
  setApiSecurityHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", () => {
      if (!aborted) reject(new Error("READ_ERROR"));
    });
  });
}

function resolveSafeTemplatePath(baseDir, rawFileName) {
  const root = path.resolve(baseDir);
  const safeName = path.basename(String(rawFileName || "")).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim();
  if (!safeName || !safeName.toLowerCase().endsWith(".docx")) return null;
  const resolved = path.resolve(root, safeName);
  if (!resolved.startsWith(root + path.sep)) return null;
  return { safeName, resolved };
}

function hasZipMagicBytes(buf) {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function hasImageMagicBytes(buf) {
  if (buf.length < 4) return false;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46;
  return isPng || isJpg || isWebp;
}

function normalizeTemplateData(data) {
  const result = {};
  if (!data || typeof data !== "object") return result;
  for (const [key, value] of Object.entries(data)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    result[key] = value === null || value === undefined || value === "" ? "-" : String(value);
  }
  return result;
}

function convertDocxBufferToPdf(docxBuffer) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const tmpDocx = path.join(os.tmpdir(), `mos-${id}.docx`);
    const tmpPdf = path.join(os.tmpdir(), `mos-${id}.pdf`);

    fs.writeFileSync(tmpDocx, docxBuffer);

    const psScript = [
      "$ErrorActionPreference = 'Stop'",
      "$word = New-Object -ComObject Word.Application",
      "$word.Visible = $false",
      "$word.DisplayAlerts = 0",
      "try {",
      `  $doc = $word.Documents.Open('${tmpDocx.replace(/'/g, "''")}', $false, $true)`,
      `  $doc.SaveAs2('${tmpPdf.replace(/'/g, "''")}', 17)`,
      "  $doc.Close($false)",
      "} finally {",
      "  $word.Quit()",
      "}",
    ].join("; ");

    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      { timeout: 30000 },
      (err, _stdout, stderr) => {
        try {
          if (err) {
            reject(new Error(stderr || err.message || "Gagal konversi DOCX ke PDF."));
            return;
          }
          const pdfBuf = fs.readFileSync(tmpPdf);
          resolve(pdfBuf);
        } catch (readErr) {
          reject(readErr);
        } finally {
          fs.rmSync(tmpDocx, { force: true });
          fs.rmSync(tmpPdf, { force: true });
        }
      }
    );
  });
}

function registerDocxToPdfMiddleware(middlewares) {
  middlewares.use("/api/docx-to-pdf", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }

    try {
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const templatesDir = path.join(process.cwd(), "public", "templates");
      const target = resolveSafeTemplatePath(templatesDir, body.templateFileName);

      if (!target || !fs.existsSync(target.resolved)) {
        sendJson(res, 404, { error: "Template DOCX tidak ditemukan." });
        return;
      }

      const content = fs.readFileSync(target.resolved);
      const zip = new PizZip(content);
      const doc = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks: true,
        delimiters: { start: "{", end: "}" },
        nullGetter: () => "-",
      });
      doc.render(normalizeTemplateData(body.data || {}));

      const filledDocx = doc.getZip().generate({
        type: "nodebuffer",
        compression: "DEFLATE",
      });

      const pdfBuffer = await convertDocxBufferToPdf(filledDocx);
      setApiSecurityHeaders(res);
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Length", String(pdfBuffer.length));
      res.end(pdfBuffer);
    } catch (err) {
      const status = err?.message === "PAYLOAD_TOO_LARGE" ? 413 : 500;
      sendJson(res, status, { error: "Gagal memproses PDF." });
    }
  });
}

function getNodeText(node) {
  return (node.textContent || "").replace(/\s+/g, " ").trim();
}

function getRunSegments(pNode) {
  const segments = [[]];
  function walk(node) {
    if (!node) return;
    if (node.nodeName === "w:tab" || node.nodeName === "w:br") {
      segments.push([]);
      return;
    }
    if (node.nodeName === "w:t") {
      segments[segments.length - 1].push(node);
      return;
    }
    if (node.childNodes) {
      for (let i = 0; i < node.childNodes.length; i += 1) {
        walk(node.childNodes[i]);
      }
    }
  }
  walk(pNode);
  return segments.filter((seg) => seg.length > 0);
}

function replaceTextInSegments(pNode, replacements) {
  const segments = getRunSegments(pNode);
  let changed = false;
  for (const tNodes of segments) {
    const fullText = tNodes.map((n) => n.textContent || "").join("");
    let nextText = fullText;
    for (const [pattern, replacement] of replacements) {
      nextText = nextText.replace(pattern, replacement);
    }
    if (nextText !== fullText) {
      tNodes[0].textContent = nextText;
      tNodes[0].setAttribute("xml:space", "preserve");
      for (let i = 1; i < tNodes.length; i += 1) {
        tNodes[i].textContent = "";
      }
      changed = true;
    }
  }
  return changed;
}

function appendRunToNode(doc, pNode, textToAppend) {
  const rNodes = pNode.getElementsByTagName("w:r");
  const newR = doc.createElement("w:r");
  if (rNodes.length > 0) {
    const lastR = rNodes[rNodes.length - 1];
    const rPr = lastR.getElementsByTagName("w:rPr")[0];
    if (rPr) newR.appendChild(rPr.cloneNode(true));
  }
  const newT = doc.createElement("w:t");
  newT.setAttribute("xml:space", "preserve");
  newT.textContent = textToAppend;
  newR.appendChild(newT);
  pNode.appendChild(newR);
}

function autoInjectPlaceholdersInBuffer(buffer) {
  const zip = new PizZip(buffer);
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) return buffer;

  const doc = new DOMParser().parseFromString(docXmlFile.asText(), "text/xml");
  const pNodes = Array.from(doc.getElementsByTagName("w:p"));
  let section = "applicant";

  for (const pNode of pNodes) {
    if (pNode.getElementsByTagName("w:p").length > 0) continue;
    const text = getNodeText(pNode);
    if (!text) continue;
    const lower = text.toLowerCase();

    if (lower.includes("pengurusan faktur") || lower.includes("faktur/stnk/bpkb") || lower.includes("faktur pajak") || lower.includes("didaftarkan dengan data")) {
      section = "license";
    } else if (lower.includes("diserahkan kepada") || lower.includes("penerima") || lower.includes("pihak kedua")) {
      section = "receiver";
    } else if (lower.includes("yang bertanda tangan") || lower.includes("yang bertandatangan")) {
      section = "applicant";
    }

    const inlineRules = [
      [/Nama Konsumen\s*:\s*(?=[A-Za-z]|$)/gi, "Nama Konsumen: {name} "],
      [/No\.?\s*DO\s*:\s*$/gi, "No. DO: {spk_no}"],
      [/Nama Pemesan Sesuai SPK/gi, "({name})"],
      [/Medan,\s*_{3,}/gi, "{city}, {today}"],
      [/Medan,\s*Tanggal/gi, "{city}, {today}"],
      [/Tempat,\s*Tanggal/gi, "{city}, {today}"],
      [/Lokasi,\s*Tanggal/gi, "{city}, {today}"],
      [/\(Nama Pembeli\)/gi, "({name})"],
      [/\(Nama Customer\)/gi, "({name})"],
      [/\(Nama STNK\)/gi, "({car_license_name})"],
      [/\(Nama Sales Manager\)/gi, "({sales_manager})"],
      [/\(Nama Sales\)/gi, "({sales_person})"],
      [/\(Nama Leasing\)/gi, "{leasing}"],
      [/\(No Kwitansi\)/gi, "{receipt_no}"],
      [/PT\.\s*x{4,}/gi, section === "receiver" ? "{receiver_company}" : "{company}"],
      [/selaku\s+x{4,}\s*\(jabatan\)/gi, section === "receiver" ? "selaku {receiver_position}" : "selaku {position}"],
      [/^Nama\s*:\s*$/i, section === "license" ? "Nama: {car_license_name}" : section === "receiver" ? "Nama: {documents_receiver_name}" : "Nama: {name}"],
      [/Nama\s*:\s*_{3,}/gi, section === "license" ? "Nama: {car_license_name}" : "Nama: {name}"],
      [/Alamat\s*:\s*_{3,}/gi, section === "license" ? "Alamat: {car_license_address}" : "Alamat: {address}"],
    ];
    replaceTextInSegments(pNode, inlineRules);

    const updatedText = getNodeText(pNode);
    const endsWithColonOrDots = /:\s*[._]*$/.test(updatedText);
    if (endsWithColonOrDots) {
      let tag = null;
      if (/^merk\s*\/\s*type\s*:|^merek\s*:/i.test(updatedText) || /\bmerek\s*:\s*$/i.test(updatedText)) {
        tag = " {brand}";
      } else if (/^type\s*:|^tipe\s*:/i.test(updatedText)) {
        tag = " {type}";
      } else if (/^warna\s*\/\s*tahun\s*:/i.test(updatedText)) {
        tag = " {color} / {manufacture_year}";
      } else if (/^warna\s*:/i.test(updatedText)) {
        tag = " {color}";
      } else if (/^tahun\s*:/i.test(updatedText)) {
        tag = " {manufacture_year}";
      } else if (/^no\.?\s*rangka\s*:|^vin\s*:/i.test(updatedText)) {
        tag = " {chassis_number}";
      } else if (/^no\.?\s*mesin\s*:/i.test(updatedText)) {
        tag = " {engine_number}";
      } else if (/^no\.?\s*(spk|so|do)\s*:/i.test(updatedText)) {
        tag = " {spk_no}";
      } else if (/^no\.?\s*ktp\s*:|^nomor ktp\s*:|^nik\s*:/i.test(updatedText)) {
        tag = " {id_number}";
      } else if (/^no\.?\s*(telp|telepon|hp|wa)\s*:/i.test(updatedText)) {
        tag = " {phone}";
      } else if (/^tempat\s*\/\s*tgl\s*lahir\s*:/i.test(updatedText)) {
        tag = " {birth_place}, {birth_date}";
      } else if (/^pekerjaan\s*:/i.test(updatedText)) {
        tag = " {occupation}";
      } else if (/^atas nama\s*:/i.test(updatedText)) {
        tag = " {car_license_name}";
      } else if (/^nama(?:\s+konsumen)?\s*:|nama\s*:/i.test(updatedText)) {
        if (section === "license") tag = " {car_license_name}";
        else if (section === "receiver") tag = " {documents_receiver_name}";
        else tag = " {name}";
      } else if (/^alamat\s*:/i.test(updatedText)) {
        if (section === "license") tag = " {car_license_address}";
        else if (section === "receiver") tag = " {documents_receiver_address}";
        else tag = " {address}";
      }

      if (tag && !updatedText.includes("{")) {
        appendRunToNode(doc, pNode, tag);
      }
    }
  }

  zip.file("word/document.xml", new XMLSerializer().serializeToString(doc));
  for (const partName of Object.keys(zip.files)) {
    if (/^word\/(header|footer)\d*\.xml$/i.test(partName)) {
      const partXml = zip.file(partName).asText();
      if (partXml.includes("[Type here]")) {
        zip.file(partName, partXml.replace(/\[Type here\]/g, ""));
      }
    }
  }
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

function extractTagsFromDocxBuffer(buffer) {
  const zip = new PizZip(buffer);
  // Validate with Docxtemplater first
  new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{", end: "}" },
    nullGetter: () => "-",
  });

  const tags = new Set();
  for (const name of Object.keys(zip.files)) {
    if (/^word\/(document|header\d*|footer\d*)\.xml$/i.test(name)) {
      const xml = zip.file(name).asText();
      const plain = xml.replace(/<[^>]+>/g, "");
      const matches = plain.match(/\{([a-zA-Z0-9_]+)\}/g) || [];
      for (const m of matches) {
        tags.add(m.slice(1, -1));
      }
    }
  }
  return Array.from(tags);
}

function registerLocalTemplatesMiddleware(middlewares) {
  const templatesDir = path.join(process.cwd(), "public", "templates");
  const sourceTemplatesDir = path.join(process.cwd(), "templates");

  middlewares.use("/api/local-templates/upload", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }

    try {
      const body = await readJsonBody(req, 15 * 1024 * 1024);
      const target = resolveSafeTemplatePath(templatesDir, body.fileName);
      if (!target) {
        sendJson(res, 400, { error: "Nama atau format file harus .docx yang valid." });
        return;
      }

      let buffer = Buffer.from(String(body.base64 || ""), "base64");
      if (!buffer.length || !hasZipMagicBytes(buffer)) {
        sendJson(res, 400, { error: "File bukan dokumen DOCX yang valid." });
        return;
      }

      let tags = extractTagsFromDocxBuffer(buffer);
      if (tags.length === 0) {
        buffer = autoInjectPlaceholdersInBuffer(buffer);
        tags = extractTagsFromDocxBuffer(buffer);
      }

      fs.mkdirSync(templatesDir, { recursive: true });
      fs.writeFileSync(target.resolved, buffer);
      if (fs.existsSync(sourceTemplatesDir)) {
        const srcTarget = resolveSafeTemplatePath(sourceTemplatesDir, target.safeName);
        if (srcTarget) fs.writeFileSync(srcTarget.resolved, buffer);
      }

      sendJson(res, 200, { ok: true, fileName: target.safeName, tags });
    } catch (err) {
      const status = err?.message === "PAYLOAD_TOO_LARGE" ? 413 : 400;
      sendJson(res, status, { error: "File DOCX tidak dapat diproses." });
    }
  });

  middlewares.use("/api/local-templates/delete", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }

    try {
      const body = await readJsonBody(req, 64 * 1024);
      const target = resolveSafeTemplatePath(templatesDir, body.fileName);
      if (target && fs.existsSync(target.resolved)) {
        fs.rmSync(target.resolved, { force: true });
      }
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 500, { error: "Gagal menghapus template." });
    }
  });

  middlewares.use("/api/local-templates", (req, res, next) => {
    if (req.url && req.url !== "/" && !req.url.startsWith("?")) {
      next();
      return;
    }
    try {
      fs.mkdirSync(templatesDir, { recursive: true });
      const files = fs.readdirSync(templatesDir).filter((f) => f.toLowerCase().endsWith(".docx"));
      const items = files.map((fileName, idx) => {
        const fullPath = path.join(templatesDir, fileName);
        let tags = [];
        try {
          tags = extractTagsFromDocxBuffer(fs.readFileSync(fullPath));
        } catch {
          tags = [];
        }
        const stat = fs.statSync(fullPath);
        return {
          no: String(idx + 1),
          fileName,
          name: fileName.replace(/\.docx$/i, ""),
          tags,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        };
      });
      sendJson(res, 200, { items });
    } catch {
      sendJson(res, 500, { error: "Gagal membaca folder templates." });
    }
  });
}

function registerOcrMiddleware(middlewares) {
  middlewares.use("/api/ocr-ktp", async (req, res) => {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }

    try {
      const body = await readJsonBody(req, 15 * 1024 * 1024);
      const buffer = Buffer.from(String(body.base64 || ""), "base64");
      if (!buffer.length || !hasImageMagicBytes(buffer)) {
        sendJson(res, 400, { error: "File gambar tidak valid (hanya PNG/JPG/WEBP)." });
        return;
      }

      const tmpImg = path.join(os.tmpdir(), `mos-ocr-${crypto.randomUUID()}.png`);
      fs.writeFileSync(tmpImg, buffer);

      const scriptPath = path.join(process.cwd(), "scripts", "ktp_ocr.py");
      execFile(
        "python",
        [scriptPath, tmpImg],
        { timeout: 30000 },
        (err, stdout) => {
          fs.rmSync(tmpImg, { force: true });
          if (err) {
            sendJson(res, 500, { error: "Gagal memproses OCR gambar." });
            return;
          }
          try {
            const parsed = JSON.parse(stdout || "{}");
            const lines = Array.isArray(parsed.lines) ? parsed.lines : [];
            sendJson(res, 200, { lines, rawText: lines.join("\n") });
          } catch {
            sendJson(res, 500, { error: "Output OCR tidak valid." });
          }
        }
      );
    } catch (err) {
      const status = err?.message === "PAYLOAD_TOO_LARGE" ? 413 : 400;
      sendJson(res, status, { error: "Request OCR tidak valid." });
    }
  });
}

function mosPlugin(env) {
  return {
    name: "mos-middleware",
    configureServer(server) {
      server.middlewares.use("/mos-proxy/reset-session", (_req, res) => {
        res.setHeader("Set-Cookie", "PHPSESSID=; Path=/; Max-Age=0; HttpOnly");
        res.statusCode = 200;
        res.end("ok");
      });
      registerApiMiddleware(server.middlewares, env);
      registerDocxToPdfMiddleware(server.middlewares);
      registerLocalTemplatesMiddleware(server.middlewares);
      registerOcrMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      registerApiMiddleware(server.middlewares, env);
      registerDocxToPdfMiddleware(server.middlewares);
      registerLocalTemplatesMiddleware(server.middlewares);
      registerOcrMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
  plugins: [react(), mosPlugin(env)],
  server: {
    proxy: {
      "/mos-proxy": {
        target: "https://103.160.12.43",
        changeOrigin: true,
        secure: false,
        rewrite: (pathStr) => pathStr.replace(/^\/mos-proxy/, "/mos"),
        cookieDomainRewrite: "",
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("origin", "https://103.160.12.43");
            const referer = proxyReq.getHeader("referer");
            if (typeof referer === "string") {
              proxyReq.setHeader(
                "referer",
                referer.replace(/^https?:\/\/[^/]+\/mos-proxy/i, "https://103.160.12.43/mos")
              );
            } else {
              proxyReq.setHeader("referer", "https://103.160.12.43/mos/login.php");
            }
          });

          proxy.on("proxyRes", (proxyRes) => {
            const location = proxyRes.headers.location;
            if (location) {
              proxyRes.headers.location = location
                .replace(/^https?:\/\/103\.160\.12\.43\/mos/i, "/mos-proxy")
                .replace(/^\/mos(?=\/|$)/i, "/mos-proxy");
            }

            const setCookie = proxyRes.headers["set-cookie"];
            if (Array.isArray(setCookie)) {
              proxyRes.headers["set-cookie"] = setCookie.map((cookie) =>
                cookie.replace(/;\s*secure/gi, "")
              );
            }
          });
        },
      },
      "/crm-mos-proxy": {
        target: "https://103.160.12.43",
        changeOrigin: true,
        secure: false,
        rewrite: (pathStr) => pathStr.replace(/^\/crm-mos-proxy/, "/crm-mos"),
        cookieDomainRewrite: "",
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("origin", "https://103.160.12.43");
            proxyReq.setHeader("referer", "https://103.160.12.43/crm-mos/");
          });
          proxy.on("proxyRes", (proxyRes) => {
            const setCookie = proxyRes.headers["set-cookie"];
            if (Array.isArray(setCookie)) {
              proxyRes.headers["set-cookie"] = setCookie.map((cookie) =>
                cookie.replace(/;\s*secure/gi, "")
              );
            }
          });
        },
      },
    },
  },
  };
});
