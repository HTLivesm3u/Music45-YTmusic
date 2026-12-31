import { API_BASE } from '../config/api.js';

export async function apiGet(path, { signal, timeout = 12000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(`${API_BASE}${path}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Music45 API ${response.status}: ${path}`);
    return await response.json();
  } finally { clearTimeout(timer); }
}
