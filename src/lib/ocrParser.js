import Tesseract from "tesseract.js";

function fixNumericMistakes(str = "") {
  return String(str)
    .replace(/[OoDdQq]/g, "0")
    .replace(/[Il|!\])]/g, "1")
    .replace(/[Zz]/g, "2")
    .replace(/[Ss]/g, "5")
    .replace(/[Gg]/g, "6")
    .replace(/[Bb]/g, "8")
    .replace(/\D/g, "");
}

function cleanLineValue(line = "", labelRegex) {
  return line
    .replace(labelRegex, "")
    .replace(/^[:;\-.\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatIndonesianOcrText(text = "") {
  let s = String(text || "").trim();
  if (!s) return "";

  const tokens = [
    "PT",
    "CV",
    "UD",
    "JL",
    "JALAN",
    "LANTAI",
    "LT",
    "GEDUNG",
    "TOWER",
    "PLAZA",
    "RUKO",
    "KOMP",
    "KOMPLEK",
    "BLOK",
    "NO",
    "GG",
    "GANG",
    "REGUS",
    "FORUM",
    "NINE",
    "IMAM",
    "BONJOL",
    "PETISAH",
    "SUMATERA",
    "UTARA",
    "SELATAN",
    "BARAT",
    "TIMUR",
    "TENGAH",
    "BARISAN",
    "KRAKATAU",
    "MAS",
    "MEDAN",
    "BARU",
    "LAMA",
    "KOTA",
    "KAB",
    "KABUPATEN",
    "DELI",
    "SERDANG",
    "GLUGUR",
    "DARAT",
    "AMPLAS",
    "MARELAN",
    "HELVETIA",
    "SUNGGAL",
    "JOHOR",
    "LABUHAN",
    "DENAI",
    "TEMBUNG",
    "PERJUANGAN",
    "TIRTA",
    "SOLUSI",
    "TEKNOLOGI",
    "KARYAWAN",
    "SWASTA",
    "WIRASWASTA",
    "PEGAWAI",
    "NEGERI",
    "SIPIL",
    "PELAJAR",
    "MAHASISWA",
    "MENGURUS",
    "RUMAH",
    "TANGGA",
    "DSN",
    "DUSUN",
    "PASAR",
    "MARINDAL",
    "PATUMBAK",
  ];

  // Pisahkan angka romawi yang menempel di akhir kata (mis. DSNIV -> DSN IV, MARINDALI -> MARINDAL I)
  s = s.replace(/\b(DSN|DUSUN|BLOK|GG|PASAR|MARINDAL)(I{1,3}|IV|V|VI{0,3}|IX|X|\d+)\b/gi, "$1 $2");

  // Pisahkan titik setelah PT/CV/JL jika menempel dengan huruf berikutnya
  s = s.replace(/\b(PT|CV|UD|JL)\.(?=[A-Za-z])/gi, "$1. ");
  // Pisahkan angka yang menempel dengan huruf (misal LANTAI9REGUS -> LANTAI 9 REGUS)
  s = s.replace(/([A-Za-z])(\d)/g, "$1 $2").replace(/(\d)([A-Za-z])/g, "$1 $2");

  for (const tok of tokens) {
    const re = new RegExp(`(${tok})`, "gi");
    s = s.replace(re, " $1 ");
  }

  s = s
    .replace(/\bJL\b\.?/gi, "JL.")
    .replace(/\bPT\b\.?/gi, "PT.")
    .replace(/\s+\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function computeOtsuThreshold(histogram, totalPixels) {
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * histogram[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 120;

  for (let t = 0; t < 256; t += 1) {
    wB += histogram[t];
    if (wB === 0) continue;
    const wF = totalPixels - wB;
    if (wF === 0) break;

    sumB += t * histogram[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

async function preprocessImageForOcr(file, mode = "ktp") {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        // Crop photo/signature on the right side for KTP
        const srcWidth = mode === "ktp" ? Math.round(img.width * 0.72) : img.width;
        const srcHeight = img.height;

        const scale = srcWidth < 1800 ? Math.min(2.5, 1800 / srcWidth) : 1;
        const width = Math.round(srcWidth * scale);
        const height = Math.round(srcHeight * scale);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, srcWidth, srcHeight, 0, 0, width, height);

        const imageData = ctx.getImageData(0, 0, width, height);
        const d = imageData.data;

        if (mode === "ktp") {
          // Suppress blue/cyan guilloche lines by favoring Red channel & penalizing (B - R)
          const vals = new Uint8Array(width * height);
          const hist = new Array(256).fill(0);

          for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const isBluish = b - r > 28;
            const lum = isBluish ? 255 : Math.min(255, Math.round(0.7 * r + 0.2 * g + 0.1 * b));
            vals[p] = lum;
            hist[lum] += 1;
          }

          const otsu = Math.min(140, Math.max(85, computeOtsuThreshold(hist, width * height) - 10));
          for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
            const out = vals[p] < otsu ? 0 : 255;
            d[i] = out;
            d[i + 1] = out;
            d[i + 2] = out;
          }
        } else {
          const contrast = 1.4;
          for (let i = 0; i < d.length; i += 4) {
            const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const adj = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
            d[i] = adj;
            d[i + 1] = adj;
            d[i + 2] = adj;
          }
        }

        ctx.putImageData(imageData, 0, 0);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gagal membaca file gambar."));
    };
    img.src = url;
  });
}

export function parseKtpText(rawText = "") {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const data = {
    id_number: "",
    name: "",
    birth_place: "",
    birth_date: "",
    address: "",
    rt_rw: "",
    kelurahan: "",
    kecamatan: "",
    car_license_district: "",
    occupation: "",
  };

  const isLabelOnly = (val) =>
    /^(nik|nama|tempat|jenis|gol|alamat|rt|rw|kel|kecama[lt]an|agama|status|pekerjaan|kewarga|berlaku)/i.test(
      val
    );

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lower = line.toLowerCase();
    const nextLine = i + 1 < lines.length ? lines[i + 1] : "";

    if (!data.id_number && (lower.includes("nik") || /^[：:;.\s]*\d{16}$/.test(line) || /[0-9OoIl]{14,18}/.test(line))) {
      const candidate =
        /^nik\s*[:;.]?\s*$/i.test(line) && nextLine ? nextLine : line.replace(/^.*?\bnik\b\s*[:;.]?\s*/i, "");
      const digits = fixNumericMistakes(candidate);
      const match16 = digits.match(/\d{16}/);
      if (match16) {
        data.id_number = match16[0];
      } else if (digits.length >= 14 && digits.length <= 18) {
        data.id_number = digits.slice(0, 16);
      }
    }

    if (!data.name && /^(nama|nana)\b/i.test(lower)) {
      let val = cleanLineValue(line, /^(nama|nana)\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine)) {
        val = nextLine.replace(/^[：:;\-.\s]+/, "");
      }
      data.name = val.replace(/[^A-Za-z\s.'-]/g, " ").replace(/\s+/g, " ").trim();
    }

    if (!data.birth_place && /(tempat|tgl|lahir)/i.test(lower)) {
      let val = cleanLineValue(line, /^tempat\s*[\/|]?\s*tgl\.?\s*lahir\b|^tempatgllahir\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine)) {
        val = nextLine.replace(/^[：:;\-.\s]+/, "");
      }
      const ttlMatch = val.match(/^([A-Za-z\s.'-]+?)[,.\s]+(\d{2}[-/]\d{2}[-/]\d{4})/);
      if (ttlMatch) {
        data.birth_place = formatIndonesianOcrText(ttlMatch[1].trim());
        data.birth_date = ttlMatch[2].replace(/\//g, "-");
      } else if (val) {
        data.birth_place = formatIndonesianOcrText(val);
      }
    }

    if (!data.address && /^alamat\b/i.test(lower)) {
      const addrLines = [];
      const inlineAddr = cleanLineValue(line, /^alamat\b/i);
      if (inlineAddr) {
        addrLines.push(inlineAddr);
        if (
          nextLine &&
          !isLabelOnly(nextLine) &&
          !/^(r[ti]\s*\/?\s*rw|rtrw|kel|desa|kec)/i.test(nextLine) &&
          !/^\d{3}\s*\/\s*\d{3}$/.test(nextLine.trim())
        ) {
          addrLines.push(nextLine);
        }
      } else {
        for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
          if (
            isLabelOnly(lines[j]) ||
            /^(r[ti]\s*\/?\s*rw|rtrw|kel|desa|kec)/i.test(lines[j]) ||
            /^\d{3}\s*\/\s*\d{3}$/.test(lines[j].trim())
          ) {
            break;
          }
          addrLines.push(lines[j].replace(/^[：:;\-.\s]+/, ""));
        }
      }
      data.address = formatIndonesianOcrText(addrLines.filter(Boolean).join(" ").trim());
    }

    if (!data.rt_rw && (/^(r[ti]\s*\/?\s*rw|rtrw|rt\.?rw)\b/i.test(lower) || /\b\d{3}\s*\/\s*\d{3}\b/.test(line))) {
      let val = cleanLineValue(line, /^(r[ti]\s*\/?\s*rw|rtrw|rt\.?rw)\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine) && /[\d\/-]/.test(nextLine)) {
        val = nextLine.replace(/^[：:;\s]+/, "");
      }
      const pairMatch = (val || line).replace(/[Oo]/g, "0").match(/(\d{1,3}\s*\/\s*\d{1,3})/);
      if (pairMatch) {
        data.rt_rw = pairMatch[1].replace(/\s+/g, "");
      } else if (val) {
        data.rt_rw = val;
      }
    }

    if (!data.kelurahan && /(kel\/?desa|kelurahan|desa)/i.test(lower)) {
      let val = cleanLineValue(line, /^kel\s*\/?\s*desa\b|^keldesa\b|^kelurahan\b|^desa\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine)) {
        val = nextLine.replace(/^[：:;\-.\s]+/, "");
      }
      data.kelurahan = formatIndonesianOcrText(val);
    }

    if (!data.kecamatan && /^kecama[lt]an\b/i.test(lower)) {
      let val = cleanLineValue(line, /^kecama[lt]an\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine)) {
        val = nextLine.replace(/^[：:;\-.\s]+/, "");
      }
      data.kecamatan = formatIndonesianOcrText(val);
    }

    if (!data.car_license_district && /(kota|kabupaten)/i.test(lower)) {
      data.car_license_district = formatIndonesianOcrText(
        line.replace(/^(provinsi|kota|kabupaten)\s*/i, "").trim()
      );
    }

    if (!data.occupation && /^pekerjaan\b/i.test(lower)) {
      let val = cleanLineValue(line, /^pekerjaan\b/i);
      if (!val && nextLine && !isLabelOnly(nextLine)) {
        val = nextLine.replace(/^[：:;\-.\s]+/, "");
      }
      data.occupation = formatIndonesianOcrText(val);
    }
  }

  // Fallback nama jika label "Nama" tidak terdeteksi: ambil baris huruf kapital tepat setelah baris NIK 16 digit
  if (!data.name) {
    const nikIdx = lines.findIndex((l) => /\d{14,16}/.test(fixNumericMistakes(l)));
    if (nikIdx >= 0 && nikIdx + 1 < lines.length) {
      for (let j = nikIdx + 1; j < Math.min(lines.length, nikIdx + 3); j += 1) {
        const cand = lines[j].replace(/^[：:;\-.\s]+/, "").trim();
        if (cand && !isLabelOnly(cand) && /^[A-Za-z\s.'-]{3,}$/.test(cand)) {
          data.name = cand;
          break;
        }
      }
    }
  }

  const fullAddressParts = [
    data.address,
    data.rt_rw ? `RT/RW: ${data.rt_rw}` : "",
    data.kelurahan ? `Kel. ${data.kelurahan}` : "",
    data.kecamatan ? `Kec. ${data.kecamatan}` : "",
    data.car_license_district || "",
  ].filter(Boolean);
  if (fullAddressParts.length > 0) {
    data.address = fullAddressParts.join(", ");
  }

  const warnings = [];
  if (!/^\d{16}$/.test(data.id_number)) {
    warnings.push("NIK 16 digit tidak terbaca jelas — mohon periksa/isi manual.");
  }
  if (!data.name) {
    warnings.push("Nama KTP belum terbaca jelas.");
  }
  if (!data.address) {
    warnings.push("Alamat KTP belum terbaca jelas.");
  }

  return { data, warnings };
}

export function parseNpwpText(rawText = "") {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const data = {
    npwp: "",
    npwp16: "",
    id_number: "",
    name: "",
    company: "",
    address: "",
  };

  for (const line of lines) {
    if (!data.npwp) {
      const npwpFormatted = line.match(/\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}/);
      if (npwpFormatted) {
        data.npwp = npwpFormatted[0];
      } else {
        const digits = fixNumericMistakes(line);
        const match15 = digits.match(/\d{15}/);
        if (match15 && !line.toLowerCase().includes("kpp") && !line.toLowerCase().includes("npwp16")) {
          data.npwp = match15[0];
        }
      }
    }
    if (!data.npwp16 && (/npwp\s*16/i.test(line) || /\d{4}\s+\d{4}\s+\d{4}\s+\d{4}/.test(line))) {
      const digits16 = fixNumericMistakes(line.replace(/.*npwp\s*16\s*[:;]?\s*/i, ""));
      const m16 = digits16.match(/\d{16}/);
      if (m16) data.npwp16 = m16[0];
    }
  }

  const npwpLineIdx = lines.findIndex((l) => /\d{2}\.\d{3}\.\d{3}/.test(l) || /npwp/i.test(l));
  if (npwpLineIdx >= 0) {
    for (let i = npwpLineIdx + 1; i < Math.min(lines.length, npwpLineIdx + 5); i += 1) {
      const candidate = lines[i];
      if (/^(nik|npwp16|alamat|kpp|terdaftar|tanggal)/i.test(candidate)) continue;
      if (/^(pt|cv|ud|yayasan)\b/i.test(candidate)) {
        const formatted = formatIndonesianOcrText(candidate);
        data.company = formatted;
        if (!data.name) data.name = formatted;
        break;
      }
      if (!data.name && candidate.length >= 3 && !/^\d+$/.test(candidate)) {
        data.name = formatIndonesianOcrText(candidate);
        break;
      }
    }
  }

  const addrIdx = lines.findIndex((l) => /(jl\.?|jalan|alamat|gg\.|komp|blok)/i.test(l));
  if (addrIdx >= 0) {
    const addrParts = [];
    for (let i = addrIdx; i < Math.min(lines.length, addrIdx + 4); i += 1) {
      const l = lines[i];
      if (/^(tanggal\s*terdaftar|terdaftar|kpp|djp)/i.test(l)) break;
      addrParts.push(formatIndonesianOcrText(cleanLineValue(l, /^alamat\b/i)));
    }
    data.address = addrParts.filter(Boolean).join(" ").trim();
  }

  const npwpDigits = (data.npwp16 || data.npwp).replace(/\D/g, "");
  if (data.npwp16) {
    data.id_number = data.npwp16;
  } else if (npwpDigits.length === 16) {
    data.id_number = npwpDigits;
  }

  const warnings = [];
  if (npwpDigits.length !== 15 && npwpDigits.length !== 16) {
    warnings.push("Nomor NPWP (15/16 digit) tidak terbaca jelas — mohon periksa manual.");
  }
  if (!data.name && !data.company) {
    warnings.push("Nama Wajib Pajak / Perusahaan pada NPWP belum terbaca jelas.");
  }

  return { data, warnings };
}

export function detectDocumentType(rawText = "") {
  const lower = rawText.toLowerCase();
  const hasNpwpMarkers =
    /\bnpwp\b|\bkpp\b|direktorat jenderal pajak|kementerian keuangan|\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}/.test(
      lower
    );
  const hasKtpMarkers =
    /\bnik\b|provinsi|tempat\s*\/?\s*tgl|jenis\s*kelamin|gol\.?\s*darah|kewarganegaraan|status\s*perkawinan|berlaku\s*hingga/.test(
      lower
    );

  if (hasNpwpMarkers && !hasKtpMarkers) return "npwp";
  return "ktp";
}

async function blobToBase64(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

let paddleServicePromise = null;

async function getBrowserPaddleOcr() {
  if (!paddleServicePromise) {
    paddleServicePromise = (async () => {
      const { PaddleOcrService, V5_LATIN_MOBILE_MODEL } = await import(
        "ppu-paddle-ocr/web"
      );
      const service = new PaddleOcrService({
        model: V5_LATIN_MOBILE_MODEL,
      });
      await service.initialize();
      return service;
    })().catch((err) => {
      paddleServicePromise = null;
      throw err;
    });
  }
  return paddleServicePromise;
}

async function runBrowserPaddleOcr(file, onProgress) {
  if (typeof onProgress === "function") onProgress(45);
  const service = await getBrowserPaddleOcr();
  if (typeof onProgress === "function") onProgress(70);

  const arrayBuffer = await file.arrayBuffer();
  const result = await service.recognize(arrayBuffer, { flatten: true });
  if (typeof onProgress === "function") onProgress(100);

  if (Array.isArray(result?.lines) && result.lines.length > 0) {
    return result.lines
      .map((item) => (typeof item === "string" ? item : item?.text || ""))
      .filter(Boolean)
      .join("\n");
  }
  return String(result?.text || "").trim();
}

export async function runOcrScan(file, mode = "auto", onProgress) {
  if (!file) {
    throw new Error("File gambar belum dipilih.");
  }

  let rawText = "";

  // 1. Prioritaskan RapidOCR (lokal Python di dev, atau RAPID_OCR_URL via /api/ocr-ktp di Vercel)
  try {
    if (typeof onProgress === "function") onProgress(25);
    const base64 = await blobToBase64(file);
    const res = await fetch("/api/ocr-ktp", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64 }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.rawText) {
        rawText = json.rawText;
        if (typeof onProgress === "function") onProgress(100);
      }
    }
  } catch {
    // Lanjut ke PaddleOCR ONNX di browser jika RapidOCR belum tersedia
  }

  // 2. Jalankan PaddleOCR / ONNX langsung di browser user (gratis, pakai resource device user)
  if (!rawText) {
    try {
      rawText = await runBrowserPaddleOcr(file, onProgress);
    } catch {
      // Fallback terakhir ke Tesseract jika WASM/model gagal dimuat
    }
  }

  if (!rawText) {
    const preprocessedUrl = await preprocessImageForOcr(file, mode === "npwp" ? "npwp" : "ktp");
    const result = await Tesseract.recognize(preprocessedUrl, "ind+eng", {
      logger: (m) => {
        if (m.status === "recognizing text" && typeof onProgress === "function") {
          onProgress(Math.round((m.progress || 0) * 100));
        }
      },
    });
    rawText = result?.data?.text || "";
  }

  const detectedType = detectDocumentType(rawText);
  const parsed = detectedType === "npwp" ? parseNpwpText(rawText) : parseKtpText(rawText);
  return { ...parsed, detectedType, rawText };
}
