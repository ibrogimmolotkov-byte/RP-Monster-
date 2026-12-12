# AnimeSoul 4.0 — Full-Stack Энциклопедия аниме, RP Studio и серверная интеграция ИИ

**AnimeSoul 4.0** — мобильно-ориентированное (iPhone Safari + Desktop) веб-приложение с полноценным **FastAPI Backend**, безопасным серверным шифрованием API-ключей (Fernet AES+HMAC), глобальным русифицированным каталогом аниме/персонажей (AniList + Shikimori + Jikan), 15-секционными ИИ-профилями и конструктором миров **RP Studio**.

---

## 1. Ключевые возможности серверной архитектуры 4.0

- **5 ИИ-провайдеров:** Google AI Studio (Gemini API), OpenRouter (с живой загрузкой моделей), OpenAI API, DeepSeek API и любые OpenAI-совместимые API (`custom_openai` с настраиваемым Base URL).
- **Безопасность ключей:** API-ключи никогда не сохраняются в `localStorage` и не попадают в JavaScript браузера — они передаются на сервер и хранятся в зашифрованной таблице `ai_provider_settings` в БД (либо в переменных окружения сервера).
- **Настраиваемый `API_BASE_URL`:** фронтенд подключается к любому развёрнутому серверу (Render / VPS) без зависимости от локального запуска.
- **Настоящая диагностика соединения (`POST /api/ai/test` и `GET /api/ai/status`):** проверяет доступность сервера, наличие ключа, валидность API-ключа через реальный тестовый запрос, доступность выбранной модели и выводит точную причину ошибки.
- **Настоящая генерация RP-промптов:** через `POST /api/rp-studio/chat`, `POST /api/rp-studio/generate-prompt` (13 разделов) и `POST /api/rp/generate` (персональные RP-промпты).

---

## 2. Пошаговое развёртывание на Render (бесплатный тариф)

### Способ А — Автоматический через `render.yaml` (Blueprint)

1. Создайте новый репозиторий на **GitHub** и загрузите в него всё содержимое папки `animesoul-3.0-project` (включая `backend/`, `frontend/`, `requirements.txt` и `render.yaml`).
2. Откройте [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint**.
3. Подключите ваш GitHub-репозиторий — Render автоматически прочитает `render.yaml` и создаст Web Service **`animesoul-4`**.
4. Нажмите **Apply** и дождитесь завершения сборки (1–2 минуты).
5. Render выдаст публичный HTTPS-адрес вида:
   `https://animesoul-4.onrender.com`

### Способ Б — Вручную через Web Service

1. В Render выберите **New +** → **Web Service** → подключите репозиторий.
2. Задайте параметры:
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/api/health`
   - **Plan:** `Free`
3. Добавьте переменные окружения в разделе **Environment** (см. ниже) и нажмите **Create Web Service**.

---

## 3. Настройка переменных окружения (Environment Variables)

| Переменная | Обязательность | Описание |
|---|---|---|
| `ANIMESOUL_ENCRYPTION_KEY` | Рекомендуется | Секретная строка для шифрования API-ключей в БД (в `render.yaml` генерируется автоматически). |
| `CORS_ORIGINS` | Рекомендуется | Разрешённые домены фронтенда (`*` для доступа с любого клиента, Canvas и iPhone Safari, либо конкретный URL через запятую). |
| `DATABASE_URL` | Опционально | По умолчанию используется локальный SQLite (`sqlite:///./animesoul.db`). Для постоянного хранения на Render Free подключите бесплатную PostgreSQL (Render PostgreSQL / Supabase / Neon) — `postgres://` автоматически нормализуется в `postgresql://`. |
| `AI_PROVIDER` | Опционально | Фоллбэк-провайдер по умолчанию: `gemini`, `openrouter`, `openai`, `deepseek` или `custom_openai`. |
| `AI_MODEL` | Опционально | Модель по умолчанию (например, `gemini-2.5-flash`). |
| `AI_API_KEY` | Опционально | Серверный API-ключ по умолчанию. Можно не задавать здесь, а ввести позже прямо в интерфейсе **«Настройки ИИ»** (он сохранится в БД в зашифрованном виде). |
| `AI_BASE_URL` | Опционально | Базовый URL для `custom_openai` (например, `https://api.groq.com/openai/v1`). |

---

## 4. Подключение фронтенда к серверу (`API_BASE_URL`)

Есть 3 удобных способа использовать фронтенд с вашим сервером на Render:

1. **Прямо по адресу Render (рекомендуется для iPhone Safari):**
   FastAPI сам отдаёт весь фронтенд на корневом маршруте `/`. Просто откройте `https://ваш-сервис.onrender.com` в Safari на iPhone и при желании добавьте на экран «Домой» (Поделиться → На экран «Домой»). `API_BASE_URL` определится автоматически.
2. **Через поле `API_BASE_URL` в разделе «Настройки ИИ» (для отдельного хостинга или HTML-предпросмотра):**
   Откройте раздел **«Настройки ИИ»** → в блоке **«Адрес сервера (API_BASE_URL)»** вставьте `https://ваш-сервис.onrender.com` → нажмите **«Подключить сервер»**.
3. **Через параметр URL или глобальную переменную:**
   Откройте страницу с параметром `?api=https://ваш-сервис.onrender.com` или задайте `window.ANIMESOUL_API_BASE = 'https://ваш-сервис.onrender.com'` перед загрузкой `services/backend.js`.

> **Примечание для Render Free:** при простое более 15 минут бесплатный сервис «засыпает». Первый запрос после паузы может занять 20–50 секунд — интерфейс учитывает это и ждёт пробуждения сервера.

---

## 5. Проверка работы API-маршрутов

После развёртывания проверьте сервер через браузер или `curl`:

```bash
# 1. Проверка доступности сервера и БД
curl https://ваш-сервис.onrender.com/api/health

# 2. Структурированный статус ИИ
curl https://ваш-сервис.onrender.com/api/ai/status

# 3. Получение каталога провайдеров и сохранённых (маскированных) настроек
curl https://ваш-сервис.onrender.com/api/ai/settings
```

### Основные маршруты FastAPI:
- `GET /api/health` — статус сервера, версия, БД, активный провайдер, очередь.
- `GET /api/ai/status` — детальный статус 5 индикаторов (сервер, провайдер, ключ, модель).
- `GET /api/ai/settings` / `POST /api/ai/settings` / `POST /api/ai/settings/activate` / `DELETE /api/ai/settings/{provider_id}` — управление провайдерами с шифрованием ключей.
- `POST /api/ai/test` — реальный тестовый запрос к выбранному провайдеру и модели с диагностикой ошибок.
- `GET /api/ai/openrouter/models` — живой список моделей OpenRouter.
- `POST /api/rp/generate` — реальная ИИ-генерация персонального RP-промпта.
- `POST /api/rp-studio/chat` и `POST /api/rp-studio/generate-prompt` — ИИ-конструктор сценариев и генерация 13-раздельных RP-промптов.
- `GET/POST /api/rp-studio/ocs`, `DELETE /api/rp-studio/ocs/{oc_id}` — библиотека своих персонажей (OC).
- `GET/POST /api/rp-studio/scenarios`, `DELETE /api/rp-studio/scenarios/{scenario_id}` — библиотека сценариев.
- `GET /api/anime/{anime_id}/characters`, `GET /api/profiles`, `POST /api/profiles/{id}/analyze`, `POST /api/localize/batch` — каталог, профили и русификация.

---

## 6. Локальный запуск (опционально для разработки)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

Откройте `http://localhost:8000` в браузере.
