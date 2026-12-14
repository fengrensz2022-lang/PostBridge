// No provider settings or keys in public builds.
export const API_SETTINGS_EVENT = 'pb-public-session';
export function apiSettingsHeaders(): Record<string, string> {
  return {};
}
export function ApiSettingsButton() {
  return null;
}
