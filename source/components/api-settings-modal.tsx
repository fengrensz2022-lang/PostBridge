'use client';

import { useEffect, useState, useRef } from 'react';
import { Check, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import {
  API_SETTINGS_EVENT,
  DEFAULT_API_SETTINGS,
  clearApiSettings,
  loadApiSettings,
  saveApiSettings,
  type ApiSettings,
} from '../lib/api-settings';

export function ApiSettingsButton() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ApiSettings>(DEFAULT_API_SETTINGS);
  const [showAi, setShowAi] = useState(false);
  const [showTavily, setShowTavily] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [error, setError] = useState('');
  const [savedFlag, setSavedFlag] = useState(false);
  const [configured, setConfigured] = useState({ ai: false, tavily: false });

  async function syncFromStorage() {
    try {
      const { ai, tavily, ...fields } = await loadApiSettings();
      setForm({ ...DEFAULT_API_SETTINGS, ...fields });
      setConfigured({ ai, tavily });
    } catch {
      setError('请检查本地服务是否已启动。');
    }
  }

  useEffect(() => {
    syncFromStorage();
    window.addEventListener(API_SETTINGS_EVENT, syncFromStorage);
    return () => window.removeEventListener(API_SETTINGS_EVENT, syncFromStorage);
  }, []);

  useEffect(() => {
    if (!open) {
      setSavedFlag(false);
      setShowAi(false);
      setShowTavily(false);
      setError('');
      return;
    }
    const previous = document.activeElement;
    document.querySelector<HTMLButtonElement>('.pb-api-close')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await saveApiSettings(form);
    } catch {
      setError('保存失败。请检查地址，更换模型服务时需重填密钥。');
      return;
    }
    clearTimeout(timer.current);
    setSavedFlag(true);
    timer.current = setTimeout(() => {
      setSavedFlag(false);
      setOpen(false);
    }, 650);
  }

  async function handleClear() {
    try {
      await clearApiSettings();
    } catch {
      setError('无法清除临时设置，请检查本地服务。');
      return;
    }
    setForm({ ...DEFAULT_API_SETTINGS });
    setSavedFlag(false);
  }

  const readyCount = (configured.ai ? 1 : 0) + (configured.tavily ? 1 : 0);

  return (
    <>
      <button
        type="button"
        className="pb-api-btn"
        onClick={() => {
          syncFromStorage();
          setOpen(true);
        }}
        title="在网页中直接填写 DeepSeek / Tavily API 密钥"
      >
        <span className={`pb-api-dot ${readyCount > 0 ? 'ready' : ''}`} aria-hidden="true" />
        <KeyRound size={14} />
        <span>API 设置</span>
      </button>

      {open && (
        <div
          className="pb-api-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="pb-api-modal" role="dialog" aria-modal="true" aria-labelledby="pb-api-title">
            <div className="pb-api-head">
              <div>
                <h2 id="pb-api-title">API 密钥设置</h2>
              </div>
              <button
                type="button"
                className="pb-api-close"
                aria-label="关闭设置窗口"
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <p className="pb-api-desc">
              密钥只保存在本机服务内存中，重启后失效。留空保留已有密钥，清空后恢复本机环境配置。
            </p>

            <div className="pb-api-presets">
              <span>快速预设：</span>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({ ...f, aiBaseUrl: 'https://api.deepseek.com', aiModel: 'deepseek-flash' }))
                }
              >
                DeepSeek 官方
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({ ...f, aiBaseUrl: 'https://api.openai.com/v1', aiModel: 'gpt-4o-mini' }))
                }
              >
                OpenAI 兼容
              </button>
            </div>

            {error && <p role="alert">{error}</p>}
            <form onSubmit={handleSave} className="pb-api-form">
              <label className="pb-api-field">
                <span>
                  DeepSeek / AI API Key <em>用于爆款拆解、二创和 AI 剪辑</em>
                </span>
                <div className="pb-api-input-row">
                  <input
                    type={showAi ? 'text' : 'password'}
                    value={form.aiKey}
                    onChange={(e) => setForm((f) => ({ ...f, aiKey: e.target.value }))}
                    placeholder={configured.ai ? '已配置 · 留空保留' : 'sk-...'}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    aria-label={showAi ? '隐藏密钥' : '显示密钥'}
                    onClick={() => setShowAi((v) => !v)}
                  >
                    {showAi ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <div className="pb-api-row-2">
                <label className="pb-api-field">
                  <span>AI Base URL</span>
                  <input
                    type="url"
                    value={form.aiBaseUrl}
                    onChange={(e) => setForm((f) => ({ ...f, aiBaseUrl: e.target.value }))}
                    placeholder="https://api.deepseek.com"
                  />
                </label>
                <label className="pb-api-field">
                  <span>模型名称</span>
                  <input
                    type="text"
                    value={form.aiModel}
                    onChange={(e) => setForm((f) => ({ ...f, aiModel: e.target.value }))}
                    placeholder="deepseek-flash"
                  />
                </label>
              </div>

              <label className="pb-api-field">
                <span>
                  Tavily 搜索 API Key <em>用于 TikTok 补充检索</em>
                </span>
                <div className="pb-api-input-row">
                  <input
                    type={showTavily ? 'text' : 'password'}
                    value={form.tavilyKey}
                    onChange={(e) => setForm((f) => ({ ...f, tavilyKey: e.target.value }))}
                    placeholder={configured.tavily ? '已配置 · 留空保留' : 'tvly-...'}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    aria-label={showTavily ? '隐藏密钥' : '显示密钥'}
                    onClick={() => setShowTavily((v) => !v)}
                  >
                    {showTavily ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <label className="pb-api-field">
                <span className="pb-api-label">
                  <strong>自托管免登录 TikTok API 地址</strong>
                  <em>选填 · sangzun-han/Tiktok-Api 或 Douyin_TikTok_Download_API</em>
                </span>
                <input
                  type="url"
                  value={form.tiktokApiUrl || ''}
                  onChange={(e) => setForm((f) => ({ ...f, tiktokApiUrl: e.target.value }))}
                  placeholder="http://127.0.0.1:3005 或 https://你的接口域名"
                  autoComplete="off"
                />
                <small>
                  留空则默认使用免费免登录 TikWM 多页深采；填上你的自托管免登录服务地址后优先直连，支持
                  100–300 条。
                </small>
              </label>

              <div className="pb-api-actions">
                <button type="button" className="pb-api-clear" onClick={handleClear}>
                  清空本地密钥
                </button>
                <button type="submit" className="pb-api-save">
                  {savedFlag ? (
                    <>
                      <Check size={15} /> 已保存并生效
                    </>
                  ) : (
                    '保存并立即生效'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
