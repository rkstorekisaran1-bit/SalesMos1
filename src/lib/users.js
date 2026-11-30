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
      role: payload.role,
      reports_to: payload.reports_to || null,
    },
  });
}
