import { apiRequest } from "./apiClient.js";

export function normalizeAmSpkCode(raw = "") {
  return String(raw || "").trim().toUpperCase();
}

export function isValidAmSpkCode(raw = "") {
  const code = normalizeAmSpkCode(raw);
  return /^AM[A-Z0-9-]+$/i.test(code);
}

export function assertAmSpkCode(raw = "") {
  const code = normalizeAmSpkCode(raw);
  if (!code.startsWith("AM") || code.length < 3) {
    throw new Error("Kode SPK wajib diawali 'AM' (contoh: AM260349).");
  }
  return code;
}

function buildCrmAddress(rec = {}) {
  const base = String(rec.buyer_tin_address || "").trim();
  const parts = [base];
  const upperBase = base.toUpperCase();

  const village = String(rec.buyer_village || "").trim();
  const subdistrict = String(rec.buyer_subdistrict || "").trim();
  const district = String(rec.buyer_city_or_district || "").trim();
  const province = String(rec.buyer_province || "").trim();

  if (village && !upperBase.includes(village.toUpperCase())) {
    parts.push(`Kel/Desa: ${village}`);
  }
  if (subdistrict && !upperBase.includes(subdistrict.toUpperCase())) {
    parts.push(`Kecamatan: ${subdistrict}`);
  }
  if (district && !upperBase.includes(district.toUpperCase())) {
    parts.push(district);
  }
  if (province && !upperBase.includes(province.toUpperCase())) {
    parts.push(province);
  }

  return parts.filter(Boolean).join(", ");
}

function pickCleanPhone(rec = {}) {
  const candidates = [rec.buyer_mobile, rec.buyer_phone, rec.buyer_phone_valid];
  for (const raw of candidates) {
    const val = String(raw || "").trim();
    if (val && !/x{3,}/i.test(val)) {
      return val;
    }
  }
  return "";
}

export function mapCrmRecordToFields(rec = {}, soNumber = "") {
  const fullAddress = buildCrmAddress(rec);
  const cleanNik = String(rec.buyer_nin || rec.buyer_tin || "")
    .replace(/\D/g, "")
    .slice(0, 16);
  const cleanPhone = pickCleanPhone(rec);
  const cleanName = String(rec.buyer_cp || rec.buyer_tin_name || "").trim();
  const cleanStnkName = String(rec.buyer_tin_name || rec.buyer_cp || "").trim();
  const receivedNum = Number(rec.cashier_received_amount);
  const receivedClean =
    Number.isFinite(receivedNum) && receivedNum > 0
      ? String(Math.round(receivedNum))
      : "";

  const out = {
    spk_no: soNumber,
    do_no: soNumber,
    name: cleanName,
    car_license_name: cleanStnkName,
    id_number: cleanNik,
    address: fullAddress,
    car_license_address: fullAddress,
    kelurahan: String(rec.buyer_village || "").trim(),
    kecamatan: String(rec.buyer_subdistrict || "").trim(),
    car_license_district: String(rec.buyer_city_or_district || "").trim(),
    provinsi: String(rec.buyer_province || "").trim(),
    email: String(rec.buyer_email || "").trim(),
    phone: cleanPhone,
    occupation: String(rec.buyer_occupation || rec.buyer_career_type || "").trim(),
    color: String(rec.vehicle_color || "").trim(),
    manufacture_year: String(rec.vehicle_year || "").trim(),
    otr_price: rec.otr_price ? String(rec.otr_price) : "",
    dp_amount: receivedClean,
    amount: receivedClean,
    sales_person: String(rec.via_name || "").trim(),
    sales_manager: String(rec.spv_name || "").trim(),
  };

  return Object.fromEntries(
    Object.entries(out).filter(([, v]) => v !== "" && v !== null && v !== undefined)
  );
}

export async function fetchCrmSoValidation(soNumber) {
  const validCode = assertAmSpkCode(soNumber);
  const res = await apiRequest(
    `/api/crm/so-validation?soNumber=${encodeURIComponent(validCode)}`
  );

  const record = res?.record;
  if (!record) {
    throw new Error(`Data CRM untuk SPK ${validCode} tidak ditemukan.`);
  }

  return {
    soNumber: validCode,
    record,
    mappedFields: mapCrmRecordToFields(record, validCode),
  };
}
