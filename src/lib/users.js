import { apiRequest } from "./apiClient.js";

export async function getUsers() {
  const res = await apiRequest("/api/users");
  return Array.isArray(res?.users) ? res.users : [];
}

export async function createUser(payload) {
  return apiRequest("/api/users", {
    method: "POST",
    body: {
      email: payload.email,
      password: payload.password,
      full_name: payload.full_name,
      username: payload.username || "",
      initials: payload.initials || "",
      dms_sales_code: payload.dms_sales_code || "",
      phone: payload.phone || "",
      is_active: payload.is_active !== false,
      role: payload.role,
      reports_to: payload.reports_to || null,
    },
  });
}

export async function importUsers(rows) {
  return apiRequest("/api/users/import", {
    method: "POST",
    body: { rows },
  });
}
