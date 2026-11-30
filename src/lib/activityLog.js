import { apiRequest, isApiCloudConfigured } from "./apiClient.js";

const LOCAL_ACTIVITY_KEY = "csa_sales_activity_logs_v1";

function useCloud() {
  return isApiCloudConfigured();
}

export async function logSalesActivity({
  userId,
  userName,
  spvId = null,
  action,
  templateName = null,
  applicantName = null,
  spkNo = null,
  details = {},
}) {
  if (useCloud()) {
    try {
      await apiRequest("/api/activity-logs", {
        method: "POST",
        body: {
          user_name: userName || null,
          spv_id: spvId || null,
          action,
          template_name: templateName,
          applicant_name: applicantName,
          spk_no: spkNo,
          details,
        },
      });
    } catch (err) {
      console.warn("Gagal mencatat log aktivitas:", err?.message || err);
    }
    return;
  }

  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_ACTIVITY_KEY) || "[]");
    const entry = {
      id: `act-${crypto.randomUUID()}`,
      user_id: userId || "local-user",
      user_name: userName || "Sales",
      spv_id: spvId || null,
      action,
      template_name: templateName,
      applicant_name: applicantName,
      spk_no: spkNo,
      details,
      created_at: new Date().toISOString(),
    };
    localStorage.setItem(LOCAL_ACTIVITY_KEY, JSON.stringify([entry, ...existing].slice(0, 500)));
  } catch {
    // Ignore storage errors
  }
}

export async function getSalesActivityLogs() {
  if (useCloud()) {
    const res = await apiRequest("/api/activity-logs?limit=50");
    return res?.items || [];
  }

  try {
    return JSON.parse(localStorage.getItem(LOCAL_ACTIVITY_KEY) || "[]");
  } catch {
    return [];
  }
}
