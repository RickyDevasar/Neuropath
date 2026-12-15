/* ==========================================================================
   NeuralPath — tiny API client (same-origin FastAPI backend)
   ========================================================================== */
(function () {
  'use strict';

  const TOKEN_KEY = 'neuralpath-token';
  const USER_KEY = 'neuralpath-user';

  const API = (window.API = {
    get token() { return localStorage.getItem(TOKEN_KEY); },
    get user() {
      try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch (e) { return null; }
    },
    setSession(token, user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    },
    clearSession() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },
  });

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  API.ApiError = ApiError;

  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (API.token) headers.Authorization = `Bearer ${API.token}`;
    let res;
    try {
      res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new ApiError(0, 'Cannot reach the server. Is the backend running?');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      if (res.status === 401 && API.token) {
        API.clearSession();
        window.dispatchEvent(new Event('np-session-expired'));
      }
      const detail = data && data.detail;
      throw new ApiError(res.status, typeof detail === 'string' ? detail : `Request failed (${res.status})`);
    }
    return data;
  }

  API.get = (p) => request('GET', p);
  API.post = (p, b = {}) => request('POST', p, b);
  API.put = (p, b = {}) => request('PUT', p, b);
  API.del = (p) => request('DELETE', p);
})();
