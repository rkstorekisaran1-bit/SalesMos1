import React, { useEffect, useMemo, useState } from "react";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { saveAs } from "file-saver";
import { supabase, isCloudConfigured } from "./lib/supabase.js";

const BUCKET = "chery-documents";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME = "application/pdf";
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

const FIELD_MAPPING = {
  "nama": "full_name",
  "nama pemesan": "full_name",
  "alamat": "address",
  "no ktp": "nik",
  "nomor ktp": "nik",
  "nik": "nik",
  "nominal panjar": "payment.down_payment",
  "uang muka": "payment.down_payment",
  "tgl transfer": "transfer_date",
  "tanggal transfer": "transfer_date",
  "tipe": "vehicle.variant",
  "tipe kendaraan": "vehicle.variant",
  "nama sales": "sales_name",
  "nomor telepon": "phone",
  "telepon": "phone",
  "email": "email",
  "nomor spk": "vehicle.spk_no",
  "no spk": "vehicle.spk_no",
  "nomor rangka": "vehicle.vin",
  "nomor mesin": "vehicle.engine_no"
};

const FIELD_OPTIONS = [
  ["full_name", "Nama Pelanggan"],
  ["nik", "NIK"],
  ["address", "Alamat"],
  ["phone", "Nomor Telepon"],
  ["email", "Email"],
  ["birth_place", "Tempat Lahir"],
  ["birth_date", "Tanggal Lahir"],
  ["occupation", "Pekerjaan"],
  ["sales_name", "Nama Sales"],
  ["vehicle.model", "Model Kendaraan"],
  ["vehicle.variant", "Tipe / Varian"],
  ["vehicle.color", "Warna Kendaraan"],
  ["vehicle.year", "Tahun Kendaraan"],
  ["vehicle.vin", "Nomor Rangka"],
  ["vehicle.engine_no", "Nomor Mesin"],
  ["vehicle.spk_no", "Nomor SPK"],
  ["payment.price", "Harga Kendaraan"],
  ["payment.discount", "Diskon"],
  ["payment.down_payment", "DP / Panjar"],
  ["payment.payment_method", "Metode Pembayaran"],
  ["payment.leasing", "Leasing"],
  ["payment.receipt_no", "Nomor Kwitansi"]
];

function normalizeLabel(value) {
  return String(value || "").toLowerCase()
    .replace(/[.:]/g, "").replace(/\s+/g, " ").trim();
}

function getFileExtension(name) {
  return String(name || "").split(".").pop().toLowerCase();
}

function safeFileName(value) {
  return String(value || "Dokumen")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_").slice(0, 120);
}

function parseDetectedFields(value) {
  let parsed = value;

  // Mendukung array JSONB, string JSON, dan JSON yang tersimpan berlapis.
  for (let i = 0; i < 2; i += 1) {
    if (Array.isArray(parsed)) return parsed;
    if (typeof parsed !== "string") break;
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }

  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.candidates)) return parsed.candidates;
    if (Array.isArray(parsed.fields)) return parsed.fields;
    if (Array.isArray(parsed.detected_fields)) return parsed.detected_fields;
  }
  return [];
}