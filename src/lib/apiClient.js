let cloudConfiguredFlag = true;

export function setCloudConfigured(value) {
  cloudConfiguredFlag = Boolean(value);
}

export function isApiCloudConfigured() {
  return cloudConfiguredFlag;
}

export async function apiRequest(path, options = {}) {
  const { method = "GET", body, headers = {} } = options;

  const fetchOptions = {
    method,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...headers,
    },
  };

  if (body !== undefined) {
    fetchOptions.headers["Content-Type"] = "application/json";
    fetchOptions.body = JSON.stringify(body);
  }

  const response = await fetch(path, fetchOptions);
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const rawErr = payload?.error;
    const message =
      typeof rawErr === "string"
        ? rawErr
        : rawErr?.message || payload?.message || `Permintaan gagal (${response.status}).`;
    throw new Error(message);
  }

  return payload;
}
