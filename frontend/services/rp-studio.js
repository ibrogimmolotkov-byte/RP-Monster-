/**
 * AnimeSoul RP Studio — Клиентский сервис конструктора миров, Cross-Anime сценариев,
 * редактора собственных персонажей (OC) и библиотеки сценариев.
 *
 * Синхронизируется с FastAPI backend (/api/rp-studio/*), а при работе в статическом предпросмотре
 * сохраняет OC и сценарии локально (localStorage — только пользовательские черновики, никаких API-ключей).
 * ИИ-чат и ИИ-генерация промптов выполняются СТРОГО через подключённый API на сервере (без имитации).
 */

window.AnimeSoulRPStudio = (() => {
  const OC_STORAGE_KEY = 'animesoul_rp_studio_ocs_v1';
  const SCENARIO_STORAGE_KEY = 'animesoul_rp_studio_scenarios_v1';

  const MODES = [
    {
      id: 'canon',
      title: 'Канонический мир',
      short: 'Канон',
      desc: 'Оригинальная вселенная аниме, выбор сюжетного периода, канонические персонажи и альтернативные развилки событий.',
    },
    {
      id: 'au',
      title: 'Альтернативная вселенная (AU)',
      short: 'AU-вселенная',
      desc: 'Одно или несколько аниме в новой эпохе или сеттинге (средневековье, современность, будущее) с сохранением характеров героев.',
    },
    {
      id: 'custom',
      title: 'Собственный мир',
      short: 'Свой мир',
      desc: 'Новая авторская вселенная с географией, историей, организациями и конфликтами + любые аниме-герои и ваши OC.',
    },
  ];

  const RP_SETTINGS_META = [
    { key: 'characterRealism', label: 'Реалистичность характеров', defaultVal: 90, left: 'Свободнее', right: 'Строгий канон' },
    { key: 'npcAutonomy', label: 'Самостоятельность NPC', defaultVal: 85, left: 'Пассивные', right: 'Свои цели и память' },
    { key: 'dramaLevel', label: 'Уровень драматизма', defaultVal: 70, left: 'Спокойно', right: 'Высокий накал' },
    { key: 'romanceLevel', label: 'Романтика', defaultVal: 35, left: 'Минимум', right: 'Ключевая линия' },
    { key: 'comedyLevel', label: 'Комедия', defaultVal: 25, left: 'Серьёзно', right: 'Много юмора' },
    { key: 'actionLevel', label: 'Экшен', defaultVal: 70, left: 'Диалоги', right: 'Динамика и бои' },
    { key: 'politicsLevel', label: 'Политика и конфликты', defaultVal: 60, left: 'Локально', right: 'Интриги и фракции' },
    { key: 'worldComplexity', label: 'Сложность мира', defaultVal: 75, left: 'Простой', right: 'Глубокий лор' },
    { key: 'pacingSpeed', label: 'Скорость развития событий', defaultVal: 50, left: 'Медленно', right: 'Динамично' },
    { key: 'playerFreedom', label: 'Свобода действий игрока', defaultVal: 95, left: 'Линейно', right: 'Полная свобода' },
  ];

  const TARGET_MODELS = [
    { id: 'chatgpt', label: 'ChatGPT (GPT-4o / GPT-4.1)' },
    { id: 'gemini', label: 'Google Gemini' },
    { id: 'deepseek', label: 'DeepSeek' },
    { id: 'character_ai', label: 'Character.AI' },
    { id: 'sillytavern', label: 'SillyTavern / System Prompt' },
  ];

  const QUICK_IDEA_PROMPTS = [
    'Кроссовер «Атаки титанов» и «Наруто» в мрачном средневековом королевстве: Микаса, Леви, Наруто и Саске оказываются в одном приграничном гарнизоне.',
    'Канонический мир «Атаки титанов» в период экспедиции за стены, но мой персонаж — аналитик Разведкорпуса, меняющий исход операции.',
    'Современная AU-вселенная: детективное агентство в Токио, где работают Леви Аккерман, L и Курису Макисэ.',
    'Собственный киберпанк-мегаполис с жёсткими корпорациями, куда перенесены герои разных аниме, сохраняющие свои оригинальные характеры.',
  ];

  function createDefaultSettings() {
    const out = {};
    RP_SETTINGS_META.forEach((m) => {
      out[m.key] = m.defaultVal;
    });
    return out;
  }

  function createEmptyScenario() {
    return {
      id: null,
      title: '',
      description: '',
      mode: 'canon',
      universe: {
        selectedAnimes: [], // [{ anilistId, malId, titleRu, titleEn }]
        storyPeriod: '',
        era: '',
        worldLore: '',
        worldRules: '',
        startingSituation: '',
        playerControlRule: 'Игрок управляет только собственным персонажем; ИИ управляет всеми NPC, миром и событиями.',
      },
      characters: [], // [{ id, demoId?, nameRu, nameFull, animeTitleRu, imageLarge, roleNote }]
      ocs: [], // встроенные копии выбранных OC
      relationships: [], // [{ id, fromName, toName, type, description }]
      settings: createDefaultSettings(),
      chatHistory: [
        {
          role: 'assistant',
          content:
            'Добро пожаловать в AnimeSoul RP Studio. Опишите вашу идею сценария в свободной форме — выберите режим (Канонический мир, AU или Собственный мир), назовите желаемую атмосферу или персонажей, и я помогу развить мир, подобрать героев и собрать подробный RP-промпт.',
        },
      ],
      lastSuggestions: null,
      targetModel: 'chatgpt',
      generatedPrompt: '',
    };
  }

  function createEmptyOC(isSelfInsert = false) {
    return {
      id: null,
      name: '',
      is_self_insert: Boolean(isSelfInsert),
      age: '',
      gender: '',
      appearance: '',
      personality: '',
      biography: '',
      habits: '',
      abilities: '',
      goals: '',
      fears: '',
      relationships: '',
      scenario_role: isSelfInsert ? 'Главный герой (на основе игрока)' : '',
    };
  }

  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeLocal(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (_) {
      // Игнорируем ограничения localStorage
    }
  }

  async function loadOCs() {
    if (window.AnimeSoulBackend) {
      const remote = await window.AnimeSoulBackend.listUserOCs();
      if (remote !== null) {
        writeLocal(OC_STORAGE_KEY, remote);
        return remote;
      }
    }
    return readLocal(OC_STORAGE_KEY, []);
  }

  async function saveOC(oc) {
    const clean = {
      ...createEmptyOC(oc.is_self_insert),
      ...oc,
      id: oc.id || `oc_${Date.now().toString(36)}`,
      updated_at: new Date().toISOString(),
    };
    if (window.AnimeSoulBackend) {
      const remote = await window.AnimeSoulBackend.saveUserOC(clean);
      if (remote && remote.id) {
        const list = readLocal(OC_STORAGE_KEY, []).filter((x) => x.id !== remote.id);
        list.unshift(remote);
        writeLocal(OC_STORAGE_KEY, list);
        return { ok: true, item: remote, source: 'server' };
      }
    }
    const list = readLocal(OC_STORAGE_KEY, []).filter((x) => x.id !== clean.id);
    list.unshift(clean);
    writeLocal(OC_STORAGE_KEY, list);
    return { ok: true, item: clean, source: 'local' };
  }

  async function deleteOC(ocId) {
    if (window.AnimeSoulBackend) {
      await window.AnimeSoulBackend.deleteUserOC(ocId);
    }
    const list = readLocal(OC_STORAGE_KEY, []).filter((x) => x.id !== ocId);
    writeLocal(OC_STORAGE_KEY, list);
    return list;
  }

  async function loadScenarios() {
    if (window.AnimeSoulBackend) {
      const remote = await window.AnimeSoulBackend.listScenarios();
      if (remote !== null) {
        writeLocal(SCENARIO_STORAGE_KEY, remote);
        return remote;
      }
    }
    return readLocal(SCENARIO_STORAGE_KEY, []);
  }

  async function saveScenario(sc) {
    const clean = {
      ...sc,
      id: sc.id || `sc_${Date.now().toString(36)}`,
      title: (sc.title || '').trim() || 'Новый сценарий RP Studio',
      created_at: sc.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (window.AnimeSoulBackend) {
      const remote = await window.AnimeSoulBackend.saveScenario({
        id: clean.id,
        title: clean.title,
        description: clean.description || '',
        mode: clean.mode || 'canon',
        universe: clean.universe || {},
        characters: clean.characters || [],
        ocs: clean.ocs || [],
        relationships: clean.relationships || [],
        settings: clean.settings || createDefaultSettings(),
        chat_history: clean.chatHistory || clean.chat_history || [],
        target_model: clean.targetModel || clean.target_model || 'chatgpt',
        generated_prompt: clean.generatedPrompt || clean.generated_prompt || '',
      });
      if (remote && remote.id) {
        const list = readLocal(SCENARIO_STORAGE_KEY, []).filter((x) => x.id !== remote.id);
        list.unshift(remote);
        writeLocal(SCENARIO_STORAGE_KEY, list);
        return { ok: true, item: remote, source: 'server' };
      }
    }
    const list = readLocal(SCENARIO_STORAGE_KEY, []).filter((x) => x.id !== clean.id);
    list.unshift(clean);
    writeLocal(SCENARIO_STORAGE_KEY, list);
    return { ok: true, item: clean, source: 'local' };
  }

  async function deleteScenario(scId) {
    if (window.AnimeSoulBackend) {
      await window.AnimeSoulBackend.deleteScenario(scId);
    }
    const list = readLocal(SCENARIO_STORAGE_KEY, []).filter((x) => x.id !== scId);
    writeLocal(SCENARIO_STORAGE_KEY, list);
    return list;
  }

  return {
    MODES,
    RP_SETTINGS_META,
    TARGET_MODELS,
    QUICK_IDEA_PROMPTS,
    createDefaultSettings,
    createEmptyScenario,
    createEmptyOC,
    loadOCs,
    saveOC,
    deleteOC,
    loadScenarios,
    saveScenario,
    deleteScenario,
  };
})();
