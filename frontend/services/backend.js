/**
 * AnimeSoul 4.0 — Клиент серверного API с настраиваемым API_BASE_URL (Render / VPS / same-origin).
 * Поддерживает: /api/health, /api/ai/status, /api/ai/settings, /api/ai/test,
 * /api/ai/openrouter/models, /api/localize/batch, /api/profiles, /api/rp/generate,
 * /api/rp-studio/* (OC, сценарии, ИИ-чат, 13-раздельный RP-промпт).
 *
 * БЕЗОПАСНОСТЬ:
 *   - API-ключи провайдеров НИКОГДА не сохраняются в localStorage или JS-коде браузера.
 *   - В localStorage может храниться ТОЛЬКО публичный адрес сервера API_BASE_URL.
 *   - В статическом предпросмотре без настроенного сервера клиент честно сообщает об этом
 *     и никогда не выдаёт ложных сообщений об успешном подключении.
 */

window.AnimeSoulBackend = (() => {
  const API_BASE_STORAGE_KEY = 'animesoul_api_base_url';

  const STATUS_LABELS_RU = {
    pending: 'Ожидает анализа',
    analyzing: 'Анализируется',
    ready: 'Профиль готов',
    insufficient_data: 'Недостаточно информации',
    error: 'Ошибка анализа',
  };

  const PROVIDER_CATALOG_FALLBACK = [
    {
      id: 'gemini',
      name: 'Google AI Studio (Gemini API)',
      default_base_url: 'https://generativelanguage.googleapis.com/v1beta',
      default_model: 'gemini-2.5-flash',
      suggested_models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      requires_base_url: false,
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      default_base_url: 'https://openrouter.ai/api/v1',
      default_model: 'google/gemini-2.5-flash',
      suggested_models: [
        'google/gemini-2.5-flash',
        'deepseek/deepseek-chat-v3-0324',
        'openai/gpt-4o-mini',
        'anthropic/claude-3.5-sonnet',
      ],
      requires_base_url: false,
    },
    {
      id: 'openai',
      name: 'OpenAI API',
      default_base_url: 'https://api.openai.com/v1',
      default_model: 'gpt-4o-mini',
      suggested_models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
      requires_base_url: false,
    },
    {
      id: 'deepseek',
      name: 'DeepSeek API',
      default_base_url: 'https://api.deepseek.com/v1',
      default_model: 'deepseek-chat',
      suggested_models: ['deepseek-chat', 'deepseek-reasoner'],
      requires_base_url: false,
    },
    {
      id: 'custom_openai',
      name: 'Другой OpenAI-совместимый API',
      default_base_url: 'https://api.openai.com/v1',
      default_model: 'gpt-4o-mini',
      suggested_models: [],
      requires_base_url: true,
    },
  ];

  const AI_SECTION_META = [
    { key: 'core_traits', title: 'Основные черты характера' },
    { key: 'psychological_portrait', title: 'Психологический портрет' },
    { key: 'inner_conflicts', title: 'Внутренние конфликты' },
    { key: 'fears_vulnerabilities', title: 'Страхи и уязвимости' },
    { key: 'motivation', title: 'Мотивация' },
    { key: 'values_principles', title: 'Ценности и принципы' },
    { key: 'emotional_reactions', title: 'Эмоциональные реакции' },
    { key: 'conflict_behavior', title: 'Поведение в конфликте' },
    { key: 'everyday_behavior', title: 'Поведение в обычной жизни' },
    { key: 'speech_vocabulary', title: 'Манера речи и словарный запас' },
    { key: 'attitude_to_others', title: 'Отношение к окружающим' },
    { key: 'romantic_relations', title: 'Романтические отношения' },
    { key: 'friendship_attachments', title: 'Дружба и привязанности' },
    { key: 'canon_habits', title: 'Привычки, подтверждённые каноном' },
    { key: 'personality_evolution', title: 'Изменения личности на протяжении истории' },
  ];

  let backendHealth = {
    connected: false,
    checked: false,
    version: '4.0.0',
    aiConfigured: false,
    aiSource: 'none',
    provider: 'не подключён',
    providerName: 'Не подключён',
    model: '',
    database: 'не подключена',
    lastTestStatus: 'none',
    lastTestMessage: '',
    lastError: '',
    apiBaseResolved: null,
    queue: { active_count: 0, queued_count: 0, max_concurrent: 2 },
  };

  function normalizeBaseUrl(raw) {
    const clean = String(raw || '').trim().replace(/\/+$/, '');
    if (!clean) return '';
    if (!/^https?:\/\//i.test(clean)) return '';
    return clean;
  }

  // Если передан ?api=https://... в адресной строке — сохраняем как API_BASE_URL
  (function initQueryApiBase() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      const fromQuery = normalizeBaseUrl(params.get('api'));
      if (fromQuery) {
        localStorage.setItem(API_BASE_STORAGE_KEY, fromQuery);
      }
    } catch (_) {}
  })();

  function isStaticPreviewHost() {
    const proto = window.location && window.location.protocol;
    const host = window.location && window.location.hostname;
    if (proto !== 'https:' && proto !== 'http:') return true;
    if (!host || host === 'unused.url' || host.endsWith('.googleusercontent.com')) return true;
    return false;
  }

  function getConfiguredApiBase() {
    if (window.ANIMESOUL_API_BASE) return normalizeBaseUrl(window.ANIMESOUL_API_BASE);
    if (window.API_BASE_URL) return normalizeBaseUrl(window.API_BASE_URL);
    try {
      const saved = normalizeBaseUrl(localStorage.getItem(API_BASE_STORAGE_KEY));
      if (saved) return saved;
    } catch (_) {}
    return '';
  }

  function setApiBase(url) {
    const clean = normalizeBaseUrl(url);
    if (!clean) {
      return { ok: false, error: 'Укажите корректный URL сервера, начинающийся с https:// или http://' };
    }
    try {
      localStorage.setItem(API_BASE_STORAGE_KEY, clean);
    } catch (_) {}
    window.ANIMESOUL_API_BASE = clean;
    backendHealth.connected = false;
    backendHealth.checked = false;
    backendHealth.lastError = '';
    return { ok: true, apiBase: clean };
  }

  function resetApiBase() {
    try {
      localStorage.removeItem(API_BASE_STORAGE_KEY);
    } catch (_) {}
    delete window.ANIMESOUL_API_BASE;
    backendHealth.connected = false;
    backendHealth.checked = false;
    backendHealth.lastError = '';
  }

  function getApiBase() {
    const configured = getConfiguredApiBase();
    if (configured) return configured;
    if (!isStaticPreviewHost()) {
      // Фронтенд открыт прямо с того же Render/VPS домена, где работает FastAPI
      return '';
    }
    return null;
  }

  function getNotConnectedMessage() {
    const base = getApiBase();
    if (base === null) {
      return 'Статический предпросмотр без подключённого сервера. Разверните FastAPI-бэкенд на Render (см. README.md в архиве) и укажите ваш API_BASE_URL в разделе «Настройки ИИ».';
    }
    if (backendHealth.lastError) {
      return `Сервер ${base || window.location.origin} недоступен: ${backendHealth.lastError}`;
    }
    return `Не удалось подключиться к серверу ${base || window.location.origin}. Проверьте URL и убедитесь, что сервис на Render запущен.`;
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, {
        ...options,
        mode: 'cors',
        signal: controller ? controller.signal : undefined,
      });
      return resp;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Превышено время ожидания ответа сервера (если это Render Free, подождите 20–40 сек и повторите).');
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function safeParseJson(resp) {
    try {
      return await resp.json();
    } catch (_) {
      return {};
    }
  }

  async function checkHealth() {
    const base = getApiBase();
    backendHealth.apiBaseResolved = base;
    backendHealth.checked = true;

    if (base === null) {
      backendHealth.connected = false;
      backendHealth.lastError = 'API_BASE_URL не задан (статический предпросмотр)';
      return backendHealth;
    }

    try {
      const resp = await fetchWithTimeout(
        `${base}/api/health`,
        { headers: { Accept: 'application/json' } },
        25000
      );
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = await safeParseJson(resp);
      if (data.status !== 'ok') {
        throw new Error('Сервер ответил неожиданным форматом (ожидался AnimeSoul FastAPI /api/health)');
      }
      backendHealth = {
        connected: true,
        checked: true,
        version: data.version || '4.0.0',
        aiConfigured: Boolean(data.ai_configured),
        aiSource: data.ai_source || 'none',
        provider: data.ai_provider || 'не подключён',
        providerName: data.ai_provider_name || data.ai_provider || 'Не подключён',
        model: data.ai_model || '',
        database: data.database || 'sqlite',
        lastTestStatus: data.last_test_status || 'none',
        lastTestMessage: data.last_test_message || '',
        lastError: '',
        apiBaseResolved: base,
        queue: data.queue || { active_count: 0, queued_count: 0, max_concurrent: 2 },
      };
    } catch (err) {
      backendHealth.connected = false;
      backendHealth.lastError = err && err.message ? err.message : 'Сетевая ошибка';
    }
    return backendHealth;
  }

  function getHealthSnapshot() {
    return backendHealth;
  }

  // ---- Настройки ИИ (только через защищённый FastAPI backend) ----

  async function getAiSettings() {
    const base = getApiBase();
    if (base === null) {
      return {
        connected: false,
        catalog: PROVIDER_CATALOG_FALLBACK,
        saved_providers: [],
        active_provider: null,
        env_fallback_configured: false,
        error: getNotConnectedMessage(),
      };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/settings`,
        { headers: { Accept: 'application/json' } },
        20000
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await safeParseJson(resp);
      backendHealth.connected = true;
      backendHealth.lastError = '';
      return { connected: true, ...data };
    } catch (err) {
      backendHealth.connected = false;
      backendHealth.lastError = err.message || 'Сервер недоступен';
      return {
        connected: false,
        catalog: PROVIDER_CATALOG_FALLBACK,
        saved_providers: [],
        active_provider: null,
        env_fallback_configured: false,
        error: `Не удалось получить настройки ИИ с сервера: ${err.message}`,
      };
    }
  }

  async function saveAiSettings({ providerId, apiKey, model, baseUrl = '', setActive = true }) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/settings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            provider_id: providerId,
            api_key: apiKey || null,
            model,
            base_url: baseUrl || null,
            set_active: Boolean(setActive),
          }),
        },
        30000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) {
        return { ok: false, error: data.detail || `Ошибка сервера (${resp.status})` };
      }
      await checkHealth();
      return { ok: true, data };
    } catch (err) {
      backendHealth.connected = false;
      backendHealth.lastError = err.message || 'Сетевая ошибка';
      return { ok: false, error: `Сетевая ошибка при сохранении на сервере: ${err.message}` };
    }
  }

  async function activateAiProvider(providerId, model = null) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/settings/activate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ provider_id: providerId, model }),
        },
        20000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, error: data.detail || `Ошибка (${resp.status})` };
      await checkHealth();
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: `Сетевая ошибка: ${err.message}` };
    }
  }

  async function deleteAiProvider(providerId) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/settings/${encodeURIComponent(providerId)}`,
        { method: 'DELETE', headers: { Accept: 'application/json' } },
        20000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, error: data.detail || `Ошибка (${resp.status})` };
      await checkHealth();
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: `Сетевая ошибка: ${err.message}` };
    }
  }

  async function testAiConnection({ providerId, apiKey = '', model = '', baseUrl = '' }) {
    const base = getApiBase();
    if (base === null) {
      return {
        ok: false,
        status: 'error',
        status_label_ru: 'Ошибка подключения',
        checks: {
          server_online: false,
          has_api_key: false,
          provider_connected: false,
          api_key_valid: false,
          model_available: false,
        },
        message: getNotConnectedMessage(),
      };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/test`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            provider_id: providerId,
            api_key: apiKey || null,
            model: model || null,
            base_url: baseUrl || null,
          }),
        },
        45000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) {
        return {
          ok: false,
          status: 'error',
          status_label_ru: 'Ошибка подключения',
          checks: {
            server_online: true,
            has_api_key: Boolean(apiKey),
            provider_connected: false,
            api_key_valid: false,
            model_available: false,
          },
          message: data.detail || `Ошибка проверки (${resp.status})`,
        };
      }
      backendHealth.connected = true;
      await checkHealth();
      return data;
    } catch (err) {
      backendHealth.connected = false;
      backendHealth.lastError = err.message || 'Сетевая ошибка';
      return {
        ok: false,
        status: 'error',
        status_label_ru: 'Ошибка подключения',
        checks: {
          server_online: false,
          has_api_key: false,
          provider_connected: false,
          api_key_valid: false,
          model_available: false,
        },
        message: `Не удалось связаться с сервером: ${err.message}`,
      };
    }
  }

  async function getOpenRouterModels() {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, models: [], error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/openrouter/models`,
        { headers: { Accept: 'application/json' } },
        25000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, models: [], error: data.detail || `Ошибка (${resp.status})` };
      return { ok: true, models: data.models || [] };
    } catch (err) {
      return { ok: false, models: [], error: `Сетевая ошибка: ${err.message}` };
    }
  }

  // ---- Локализация через сервер ----

  async function localizeBatch(items = []) {
    const base = getApiBase();
    if (base === null || !backendHealth.connected || !items.length) return [];
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/localize/batch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ items }),
        },
        20000
      );
      if (!resp.ok) return [];
      const data = await safeParseJson(resp);
      return data.items || [];
    } catch (_) {
      return [];
    }
  }

  // ---- Профили и очередь ----

  async function listReadyProfiles() {
    const base = getApiBase();
    if (base === null) return [];
    try {
      const resp = await fetchWithTimeout(`${base}/api/profiles`, {}, 15000);
      if (!resp.ok) return [];
      return await safeParseJson(resp);
    } catch (_) {
      return [];
    }
  }

  async function getProfile(anilistCharacterId) {
    const base = getApiBase();
    if (base === null) return null;
    try {
      const resp = await fetchWithTimeout(`${base}/api/profiles/${Number(anilistCharacterId)}`, {}, 15000);
      if (!resp.ok) return null;
      return await safeParseJson(resp);
    } catch (_) {
      return null;
    }
  }

  async function requestAnalysis({
    anilistCharacterId,
    animeId = null,
    characterName = '',
    animeTitle = '',
    forceRefresh = false,
  }) {
    const base = getApiBase();
    if (base === null) {
      return {
        anilist_character_id: Number(anilistCharacterId),
        status: 'pending',
        status_label_ru: 'Ожидает подключения сервера ИИ',
        error_message: getNotConnectedMessage(),
        profile: null,
      };
    }

    try {
      const resp = await fetchWithTimeout(
        `${base}/api/profiles/${Number(anilistCharacterId)}/analyze`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            anime_id: animeId ? Number(animeId) : null,
            character_name: characterName,
            anime_title: animeTitle,
            force_refresh: Boolean(forceRefresh),
          }),
        },
        30000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) {
        return {
          anilist_character_id: Number(anilistCharacterId),
          status: 'error',
          status_label_ru: STATUS_LABELS_RU.error,
          error_message: data.detail || `Ошибка сервера (${resp.status})`,
          profile: null,
        };
      }
      return data;
    } catch (err) {
      return {
        anilist_character_id: Number(anilistCharacterId),
        status: 'error',
        status_label_ru: STATUS_LABELS_RU.error,
        error_message: `Сетевая ошибка: ${err.message}`,
        profile: null,
      };
    }
  }

  // ---- Генерация персонального RP-промпта через реальную модель ИИ ----

  async function generateCharacterRpPrompt(payload) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rp/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        },
        90000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, error: data.detail || `Ошибка сервера (${resp.status})` };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: `Сетевая ошибка: ${err.message}` };
    }
  }

  // ---- AnimeSoul RP Studio (реальные ИИ-запросы, OC и библиотека сценариев) ----

  async function listUserOCs() {
    const base = getApiBase();
    if (base === null) return null;
    try {
      const resp = await fetchWithTimeout(`${base}/api/rp-studio/ocs`, { headers: { Accept: 'application/json' } }, 15000);
      if (!resp.ok) return null;
      return await safeParseJson(resp);
    } catch (_) {
      return null;
    }
  }

  async function saveUserOC(ocPayload) {
    const base = getApiBase();
    if (base === null) return null;
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rp-studio/ocs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(ocPayload),
        },
        20000
      );
      if (!resp.ok) return null;
      return await safeParseJson(resp);
    } catch (_) {
      return null;
    }
  }

  async function deleteUserOC(ocId) {
    const base = getApiBase();
    if (base === null) return false;
    try {
      const resp = await fetchWithTimeout(`${base}/api/rp-studio/ocs/${encodeURIComponent(ocId)}`, { method: 'DELETE' }, 15000);
      return resp.ok;
    } catch (_) {
      return false;
    }
  }

  async function listScenarios() {
    const base = getApiBase();
    if (base === null) return null;
    try {
      const resp = await fetchWithTimeout(`${base}/api/rp-studio/scenarios`, { headers: { Accept: 'application/json' } }, 15000);
      if (!resp.ok) return null;
      return await safeParseJson(resp);
    } catch (_) {
      return null;
    }
  }

  async function saveScenario(scPayload) {
    const base = getApiBase();
    if (base === null) return null;
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rp-studio/scenarios`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(scPayload),
        },
        20000
      );
      if (!resp.ok) return null;
      return await safeParseJson(resp);
    } catch (_) {
      return null;
    }
  }

  async function deleteScenario(scId) {
    const base = getApiBase();
    if (base === null) return false;
    try {
      const resp = await fetchWithTimeout(`${base}/api/rp-studio/scenarios/${encodeURIComponent(scId)}`, { method: 'DELETE' }, 15000);
      return resp.ok;
    } catch (_) {
      return false;
    }
  }

  async function rpStudioChat({ messages, scenario }) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rp-studio/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ messages, scenario }),
        },
        90000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, error: data.detail || `Ошибка сервера (${resp.status})` };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: `Сетевая ошибка: ${err.message}` };
    }
  }

  async function rpStudioGeneratePrompt({ scenario, targetModel = 'chatgpt' }) {
    const base = getApiBase();
    if (base === null) {
      return { ok: false, error: getNotConnectedMessage() };
    }
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rp-studio/generate-prompt`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ scenario, target_model: targetModel }),
        },
        95000
      );
      const data = await safeParseJson(resp);
      if (!resp.ok) return { ok: false, error: data.detail || `Ошибка сервера (${resp.status})` };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: `Сетевая ошибка: ${err.message}` };
    }
  }

  return {
    STATUS_LABELS_RU,
    PROVIDER_CATALOG_FALLBACK,
    AI_SECTION_META,
    getApiBase,
    getConfiguredApiBase,
    setApiBase,
    resetApiBase,
    isStaticPreviewHost,
    getNotConnectedMessage,
    checkHealth,
    getHealthSnapshot,
    getAiSettings,
    saveAiSettings,
    activateAiProvider,
    deleteAiProvider,
    testAiConnection,
    getOpenRouterModels,
    localizeBatch,
    listReadyProfiles,
    getProfile,
    requestAnalysis,
    generateCharacterRpPrompt,
    listUserOCs,
    saveUserOC,
    deleteUserOC,
    listScenarios,
    saveScenario,
    deleteScenario,
    rpStudioChat,
    rpStudioGeneratePrompt,
  };
})();
