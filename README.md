# Meanwhile

Веб-прототип Meanwhile с входом по email-коду и прямыми сообщениями.

## Проверить интерфейс без подключения Supabase

Открой папку в VS Code и запусти локальный веб-сервер (например, расширением Live Server). Если открыть `index.html` напрямую как `file://`, браузер может заблокировать ES-модуль.

## Собрать приложение

После установки Node.js выполни в папке проекта `npm install`, затем `npm run build`. Сборка создаст локальный `app.bundle.js`; браузеру больше не нужно скачивать клиент Supabase с внешнего CDN.

## Подключить Supabase

1. Создай проект Supabase и скопируй Project URL и publishable key.
2. Скопируй `config.example.js` в `config.js` и заполни URL и ключ. `config.js` игнорируется Git. Не используй secret/service_role key в браузере.
3. В Supabase → SQL Editor выполни `supabase-setup.sql`.
4. В Authentication → Email Templates добавь `{{ .Token }}` в шаблоны Magic Link / OTP и Confirm signup.
5. Для отправки на адреса вне команды Supabase подключи SMTP в Authentication → SMTP Settings. Без него встроенная отправка ограничена адресами команды и лимитом проекта.
6. В Authentication → URL Configuration добавь адрес локального сайта в Redirect URLs.
7. Запускай сайт через VS Code Live Server. Не открывай `index.html` как файл: модульный клиент и сетевые запросы требуют HTTP(S).

Для теста переписки создай два аккаунта с разными email, заполни разные username в профиле и открой второго пользователя через «Пользователи» → «Message».
