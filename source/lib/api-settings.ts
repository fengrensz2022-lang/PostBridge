export type ApiSettings = {
  tavilyKey: string;
  aiKey: string;
  aiBaseUrl: string;
  aiModel: string;
  tiktokApiUrl: string;
};

export const API_SETTINGS_EVENT = 'postbridge-api-settings-changed';

export const DEFAULT_API_SETTINGS: ApiSettings = {
  tavilyKey: '',
  aiKey: '',
  aiBaseUrl: 'https://api.deepseek.com',
  aiModel: 'deepseek-flash',
  tiktokApiUrl: '',
};

// Only the local Node application exposes this route. Never return keys to the UI.
export async function loadApiSettings(): Promise<{
  ai: boolean;
  tavily: boolean;
  aiModel: string;
  aiBaseUrl: string;
  tiktokApiUrl: string;
}> {
  const res = await fetch('/api/local-settings', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw Error('无法查询本机设置');
  return res.json();
}
export async function saveApiSettings(settings: ApiSettings | null) {
  const res = await fetch('/api/local-settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw Error('请检查服务地址和模型。更换模型服务地址时请重新输入对应的密钥。');
  window.dispatchEvent(new Event(API_SETTINGS_EVENT));
}
export function clearApiSettings() {
  return saveApiSettings(null);
}
export function apiSettingsHeaders(): Record<string, string> {
  return {};
}
