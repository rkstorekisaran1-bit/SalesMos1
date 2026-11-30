import { apiRequest, isApiCloudConfigured } from "./apiClient.js";
const KEY = "csa_customers_v1";

function useCloud() {
  return isApiCloudConfigured();
}

function normalizeCustomer(row) {
  return {
    ...row,
    vehicle: Array.isArray(row.vehicles) ? (row.vehicles[0] || {}) : (row.vehicle || row.vehicles || {}),
    payment: Array.isArray(row.payments) ? (row.payments[0] || {}) : (row.payment || row.payments || {})
  };
}

export async function getCustomers() {
  if (useCloud()) {
    const res = await apiRequest("/api/customers?limit=50&offset=0");
    return (res?.items || []).map(normalizeCustomer);
  }
  return JSON.parse(localStorage.getItem(KEY) || "[]").map(normalizeCustomer);
}

export async function saveCustomer(record) {
  if (useCloud()) {
    const method = record.id ? "PUT" : "POST";
    const endpoint = record.id
      ? `/api/customers/${encodeURIComponent(record.id)}`
      : "/api/customers";
    const res = await apiRequest(endpoint, { method, body: record });
    return res?.item || null;
  }
  const all = JSON.parse(localStorage.getItem(KEY) || "[]");
  if (record.id) {
    const updated = { ...record, updated_at: new Date().toISOString() };
    localStorage.setItem(KEY, JSON.stringify(all.map(x => x.id === record.id ? updated : x)));
    return updated;
  }
  const item = { ...record, id: crypto.randomUUID(), created_at: new Date().toISOString() };
  localStorage.setItem(KEY, JSON.stringify([item, ...all]));
  return item;
}

export async function deleteCustomer(id) {
  if (!id) {
    throw new Error("ID pelanggan tidak ditemukan.");
  }

  if (useCloud()) {
    const res = await apiRequest(`/api/customers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return { id: res?.deletedId || id };
  } else {
    const all = JSON.parse(localStorage.getItem(KEY) || "[]");

    const filtered = all.filter(
      x => String(x.id) !== String(id)
    );

    if (filtered.length === all.length) {
      throw new Error("Data pelanggan tidak ditemukan.");
    }

    localStorage.setItem(KEY, JSON.stringify(filtered));

    return true;
  }
}
