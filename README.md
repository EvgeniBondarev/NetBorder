<p align="center">
  <img src="img/icon-128.png" width="128" height="128" alt="NetBorder" />
</p>

<h1 align="center">NetBorder</h1>

<p align="center">
  <strong>Внешний трафик — на виду</strong>
</p>

<p align="center">
  Расширение для Chromium (Manifest V3), которое показывает, когда вы на зарубежном сайте,<br />
  считает внешний трафик по дням и предупреждает о приближении к лимиту.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chromium-MV3-FF4E00?style=flat-square" alt="MV3" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Лицензия-MIT-00CC66?style=flat-square" alt="MIT" />
</p>

---

## Скриншоты

### Баннер на внешнем сайте

Полупрозрачная полоса сверху: страна, сессия, дневной объём и живой темп загрузки. Клики проходят сквозь баннер — активна только кнопка «Скрыть».

<p align="center">
  <img src="img/banner-site.png" width="720" alt="Баннер NetBorder на YouTube" />
</p>

### Панель расширения

Диаграмма внутренний / внешний трафик, лимит, разбивка по типам (видео, скрипты…), топ зарубежных доменов, таблица DNS → IP → страна → AS.

<p align="center">
  <img src="img/popup.png" width="360" alt="Popup NetBorder" />
</p>

### Личный кабинет

История за 30 дней, настройки лимита, список скрытых сайтов.

<p align="center">
  <img src="img/options.png" width="720" alt="Страница настроек NetBorder" />
</p>

---

## Возможности

| | |
|---|---|
| 🌐 **Граница сайта** | DoH-резолв (`dns.google`) → GeoLite2 по A-записям; fallback — IP ответа и TLD |
| 📊 **Учёт трафика** | `webRequest` (Content-Length / Content-Range), Performance API, потоковое видео (YouTube) |
| 🎬 **Видео** | Перехват `fetch` на YouTube + сегменты `googlevideo.com` |
| 🟢 **Иконка в панели** | Круглая, цвет по типу страницы: внутренний / внешний / лимит |
| 📈 **Лимит** | Настраиваемый дневной потолок, badge и уведомление при ≥ 80% |
| 🧭 **Баннер** | Shadow DOM, не блокирует страницу, сглаженный темп `+120 КБ/с` |
| 📁 **Отчёт** | Экспорт CSV из popup |
| ⚙️ **Админка** | Options: история, игнор-лист, вкл/выкл баннер |

---

## Как это работает

```mermaid
flowchart LR
  A[Запрос на сайт] --> B[DNS A-записи]
  B --> C[GeoLite2 локально]
  C --> D{Внешний?}
  D -->|да| E[Баннер + счётчики]
  D -->|нет| F[Внутренний трафик]
  G[webRequest / fetch] --> H[Агрегатор]
  H --> I[Popup + Options]
```

1. При открытии страницы определяется **классификация** домена (РФ/СНГ vs остальной мир).
2. Каждый значимый ответ добавляет байты в **дневную статистику** и **сессию вкладки**.
3. Popup и баннер обновляются в реальном времени; данные хранятся в `chrome.storage.local`.

---

## Конфиденциальность

- Обработка **на устройстве**, без отправки истории сайтов на сервер.
- Исключение: **DoH** к `dns.google` только для получения A-записей имени (как `dig`).
- GeoLite2 и ASN — **локальные JSON** в расширении (после `npm run build-geo`).
- «Скрыть» убирает баннер для домена, но **трафик продолжает учитываться**.

---

## Установка

### Пользователю

1. Соберите проект (см. ниже) или возьмите готовую папку `dist`.
2. Откройте `chrome://extensions` → **Режим разработчика**.
3. **Загрузить распакованное** → выберите `dist`.
4. Обновите вкладки (F5) после обновления расширения.

### Сборка

```bash
npm install
npm run generate-icons
npm run build
```

Папка `dist` — готовое расширение.

### GeoLite2 / MaxMind (рекомендуется)

Точная страна, город и оператор (AS) для IP:

1. Скопируйте `.env.example` → `.env`.
2. Укажите [Account ID и License Key](https://www.maxmind.com/en/accounts/current) MaxMind.
3. **Не коммитьте `.env`.**

```bash
npm run download-geo   # CSV: Country, City, ASN
npm run build-geo      # public/geo/ip-geo.json, ip-asn.json
npm run verify-geo     # проверка ключа
npm run verify-dns     # пример: gosuslugi.ru → RU
npm run build
```

Без geo-базы работает упрощённая классификация по **TLD** (`.ru` / `.com`).

> Если ключ MaxMind попал в чат или репозиторий — **отзовите** его и создайте новый.

---

## Разработка

```bash
npm run dev      # watch-сборка
npm run build    # production → dist/
```

Стек: **Vite**, **CRXJS**, **TypeScript**, **Tailwind CSS 4**, **Chart.js**.

| Путь | Назначение |
|------|------------|
| `src/background/` | Service worker, трафик, geo, иконки |
| `src/content/` | Баннер, сбор Performance, hook YouTube |
| `src/popup/` | Панель расширения |
| `src/options/` | Личный кабинет |
| `public/icons/` | Круглые иконки 16–128 px |
| `scripts/` | Иконки, geo, verify-dns |

---

## Проверка

| Сайт | Ожидание |
|------|----------|
| [yandex.ru](https://yandex.ru) | Без баннера, внутренний трафик, зелёная иконка |
| [google.com](https://google.com) / [youtube.com](https://youtube.com) | Баннер, внешний трафик, оранжевая иконка |
| Воспроизведение на YouTube | Рост МБ и темпа `+… КБ/с` в баннере |
| «Скрыть» на домене | Баннер скрыт, статистика считается |

---

## Ограничения

- Chunked-ответы без `Content-Length` / `Content-Range` могут учитываться с задержкой или заниженно (кроме YouTube с fetch-hook).
- Нужны разрешения `webRequest` и `<all_urls>` для подсчёта трафика.
- Размер geo-базы (~50 МБ в `dist`) — первый запуск после `build-geo` тяжелее.

---

## Иконка

<p align="center">
  <img src="img/icon-128.png" width="96" alt="Иконка NetBorder" />
  <img src="public/icons/icon-foreign-32.png" width="32" alt="внешний" />
  <img src="public/icons/icon-domestic-32.png" width="32" alt="внутренний" />
  <img src="public/icons/icon-alert-32.png" width="32" alt="лимит" />
</p>

Варианты для панели браузера: нейтральная, внутренний (зелёный LED), внешний (оранжевый), предупреждение о лимите.

---

## Лицензия

MIT
