const TOKEN_KEY = 'reclaim_x_token';
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '');
const API_BASE_URL = configuredApiUrl
  ? /\/api$/i.test(configuredApiUrl)
    ? configuredApiUrl
    : `${configuredApiUrl}/api`
  : '/api';

export function getApiUrl(path) {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, isMultipart = false } = {}) {
  const token = getStoredToken();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!isMultipart && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const canRetry = method === 'GET';
  const maxAttempts = canRetry ? 3 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(getApiUrl(path), {
        method,
        headers,
        body: isMultipart ? body : body !== undefined ? JSON.stringify(body) : undefined,
      });

      const payload = await res.json().catch(() => ({ data: null, error: 'Invalid server response' }));

      if ((res.status === 502 || res.status === 503) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        continue;
      }

      if (!res.ok || payload.error) {
        const err = new Error(payload.error || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      return payload.data;
    } catch (err) {
      const isTransient = !err.status && attempt < maxAttempts;
      if (isTransient) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        continue;
      }
      throw err;
    }
  }
}

export const api = {
  health: (live = false) => request(`/health${live ? '?live=1' : ''}`),
  signup: (body) => request('/auth/signup', { method: 'POST', body }),
  login: (body) => request('/auth/login', { method: 'POST', body }),
  me: () => request('/auth/me'),

  createReport: (formData) => request('/reports', { method: 'POST', body: formData, isMultipart: true }),
  myReports: () => request('/reports/mine'),
  getReport: (id) => request(`/reports/${id}`),
  retryAnalysis: (id) => request(`/reports/${id}/retry-analysis`, { method: 'POST' }),

  myInvestigations: () => request('/investigations/mine'),
  finderQuestions: () => request('/investigations/finder-questions'),
  getInvestigation: (id) => request(`/investigations/${id}`),
  getInvestigationEvents: (id) => request(`/investigations/${id}/events`),
  submitAnswer: (id, body) => request(`/investigations/${id}/answers`, { method: 'POST', body }),
  triggerInvestigationTick: (id) => request(`/investigations/${id}/run-tick`, { method: 'POST' }),

  submitClaim: (body) => request('/claims', { method: 'POST', body }),
  myClaims: () => request('/claims/mine'),
  incomingClaims: () => request('/claims/incoming'),
  reviewClaim: (claimId, body) => request(`/claims/${claimId}/review`, { method: 'POST', body }),

  getNotifications: () => request('/notifications'),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }),

  adminDisputes: () => request('/admin/disputes'),

  issuePickupCode: (reportId, body = {}) =>
    request(`/recovery/${reportId}/issue`, { method: 'POST', body }),
  redeemPickupCode: (reportId, body) =>
    request(`/recovery/${reportId}/redeem`, { method: 'POST', body }),
  recoveryStatus: (reportId) => request(`/recovery/${reportId}/status`),
};

export function formatIST(isoDate) {
  if (!isoDate) return '—';
  return new Date(isoDate).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
