import {socialUI} from './social.js';
import { webTyping, webCalls } from './web-chat.js';
import { createFeed } from './feed.js';
import { setupSecurity } from './security.js';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
// Retry only idempotent reads. Never replay a message, login, upload or mutation.
async function resilientFetch(input, init = {}) {
  const url = new URL(input.url || input, location.href);
  const method = (init.method || input.method || 'GET').toUpperCase();
  const rpc = /^\/rest\/v1\/rpc\/(mw_timeline|mw_chat_previews|get_chat_profiles|reel_counts|admin_is_panel_admin)$/;
  const read = url.origin === new URL(SUPABASE_URL).origin &&
    ((['GET','HEAD'].includes(method) && url.pathname.startsWith('/rest/v1/')) ||
     (method === 'POST' && rpc.test(url.pathname) && typeof init.body === 'string'));
  if (!read) return fetch(input,init);
  const signal = init.signal || input.signal;
  try {
    const response = await fetch(input,init);
    if (![502,503,504].includes(response.status) || signal?.aborted) return response;
    response.body?.cancel().catch(()=>{});
  } catch (error) {
    if (signal?.aborted || error.name !== 'TypeError') throw error;
  }
  await new Promise(resolve=>setTimeout(resolve,350+Math.random()*350));
  return fetch(input,init);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  global: { fetch: resilientFetch },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: localStorage },
});

const views = ['sessionRestoreView', 'welcomeView', 'languageView', 'emailView', 'passwordView', 'codeView', 'factorView', 'appView'];
let submittedEmail = '';
let isDeveloper = false;
let isPanelAdmin = false;
let onboardingLanguage = 'ru';
let profileSetupResolve = null;
let sessionRestoreAbandoned = false;
let sessionRestoreAttempt = 0;
const DEVELOPER_USER_ID = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889';
const developerUserIds = new Set([DEVELOPER_USER_ID]);
const mainDeveloperUserIds = new Set([DEVELOPER_USER_ID]);
const sponsorUserIds = new Set();
function isVerifiedDeveloper(userId) { return developerUserIds.has(userId); }
function isVerifiedSponsor(userId) { return sponsorUserIds.has(userId); }
async function loadVerifiedDevelopers() {
  const [{data,error},mainDevelopers,sponsors]=await Promise.all(
    ['developer_accounts','main_developer_accounts','sponsor_accounts'].map(table=>supabase.from(table).select('user_id'))
  );
  if (error) throw error;
  developerUserIds.clear();
  developerUserIds.add(DEVELOPER_USER_ID);
  (data || []).forEach(row => developerUserIds.add(row.user_id));
  if (mainDevelopers.error) throw mainDevelopers.error;
  mainDeveloperUserIds.clear();
  mainDeveloperUserIds.add(DEVELOPER_USER_ID);
  (mainDevelopers.data || []).forEach(row => mainDeveloperUserIds.add(row.user_id));
  if (sponsors.error) throw sponsors.error;
  sponsorUserIds.clear();
  (sponsors.data || []).forEach(row => sponsorUserIds.add(row.user_id));
}
async function loadPanelAdminStatus() {
  const { data, error } = await supabase.rpc('admin_is_panel_admin');
  if (error) throw error;
  isPanelAdmin = data === true;
  const panel = document.getElementById('newsAdminPanel');
  if (panel) panel.hidden = !isPanelAdmin;
  const rootControls = document.querySelectorAll('.root-only-control');
  rootControls.forEach(control => { control.hidden = currentUser.id !== DEVELOPER_USER_ID; });
  const mainDeveloperControl = document.getElementById('grantMainDeveloperRole');
  if (mainDeveloperControl) mainDeveloperControl.disabled = currentUser.id !== DEVELOPER_USER_ID;
}

function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Local file storage can be disabled by the browser. */ }
}

const englishText = {
  'Войти по юзернейму и паролю': 'Sign in with username and password', 'Вход по юзернейму': 'Username sign-in',
  'После проверки пароля пришлём код на привязанную почту.': 'After checking your password we’ll email a code to your linked address.',
  'Подтверди вход': 'Confirm sign-in', 'Введи шесть цифр из приложения-аутентификатора.': 'Enter the six digits from your authenticator app.',
  'Сменить аккаунт': 'Switch account', 'Пароль': 'Password', 'Получить код': 'Get code', 'Безопасность': 'Security',
  'Двухфакторная защита': 'Two-factor authentication', 'Код 2FA': '2FA code', 'Подключить 2FA': 'Enable 2FA', 'Отключить 2FA': 'Disable 2FA',
  'Новый пароль': 'New password', 'Повтори пароль': 'Repeat password', 'Сохранить пароль': 'Save password',
  'Почта остаётся обязательной. Задай пароль от 12 символов.': 'Email confirmation is still required. Use at least 12 characters.',
  'Дополнительная проверка после кода из письма.': 'Extra verification after your email code.',
  '2FA включена. При новом входе потребуется код из приложения.': '2FA enabled. New logins require an authenticator code.',
  'Отсканируй QR-код в приложении-аутентификаторе или добавь секрет вручную. Сохрани его в безопасном месте.': 'Scan the QR code in your authenticator or enter the secret manually. Keep it safe.',
  'Лента': 'Feed', 'Подписки': 'Following', 'Команда': 'Team', 'Публикации': 'Posts', 'Опубликовать': 'Post',
  'Редактировать': 'Edit', 'Удалить': 'Delete', 'Сохранить изменения': 'Save changes', 'Удалить эту публикацию?': 'Delete this post?',
  'Не удалось удалить публикацию.': 'Could not delete the post.',
  'Заголовок (необязательно)': 'Title (optional)', 'Что нового?': 'What’s happening?', 'Поиск по чатам': 'Search chats',
  'В общую ленту': 'Community post', 'От команды': 'Team update', 'Здесь публикуют разработчики и спонсоры Meanwhile.': 'Only Meanwhile developers and sponsors post here.',
  'Только чарты. Выбери платформу.': 'Charts only. Choose a platform.',
  'Музыкальные чарты': 'Music charts', 'Яндекс Музыка': 'Yandex Music', 'Чарт Яндекс Музыки': 'Yandex Music Chart',
  'Популярные треки Яндекс Музыки': 'Popular tracks on Yandex Music',
  'Открыть чарт ↗': 'Open chart ↗', 'Глобальный чарт Spotify': 'Spotify global chart',
  'Еженедельный глобальный чарт YouTube': 'YouTube global weekly chart',
  'Этот человек является частью разработчиков Meanwhile': 'This person is part of the Meanwhile development team',
  'например, pre1ent': 'for example, pre1ent',
  'Этот юзернейм уже занят. Попробуй другой.': 'This username is taken. Try another.',
  'Укажи корректный юзернейм: 3–24 латинских символа, цифры или _.': 'Enter a valid username: 3–24 letters, numbers, or underscores.',
  'Настройка': 'Setup', 'Выбери язык': 'Choose your language',
  'Язык можно будет изменить позже в настройках.': 'You can change the language later in Settings.',
  'Язык приложения': 'App language', 'Последний шаг': 'One last step',
  'Как тебя зовут?': 'What is your name?',
  'Имя увидят другие пользователи. Фамилию можно не указывать.': 'Other people will see your name. Last name is optional.',
  'Имя': 'First name', 'Укажи имя, чтобы продолжить.': 'Enter your name to continue.',
  'Не удалось сохранить имя. Проверь подключение и попробуй ещё раз.': 'Could not save your name. Check your connection and try again.',
  'общайся безопасно': 'Chat safely',
  'Твои разговоры начинаются здесь.': 'Your conversations start here.',
  'Войти': 'Sign in', 'Назад': 'Back',
  'вход или регистрация': 'Sign in or create an account',
  'Твоя почта': 'Your email',
  'Пришлём одноразовый код. Пароль не нужен.': 'We’ll send a one-time code. No password needed.',
  'Электронная почта': 'Email address', 'Продолжить': 'Continue',
  'проверка почты': 'Verify your email', 'Введи код': 'Enter your code',
  'Код отправлен на': 'Code sent to', 'Код из письма': 'Email code',
  'Восемь цифр кода': 'Eight-digit code', 'Подтвердить': 'Verify',
  'Отправить код ещё раз': 'Resend code',
  'Развернуть меню': 'Expand menu', 'Свернуть меню': 'Collapse menu',
  'Чаты': 'Chats', 'Календарь': 'Calendar', 'Музыка': 'Music',
  'Питомец': 'Pet', 'Мой питомец': 'My pet',
  'Настрой кота-компаньона: он будет подпрыгивать рядом с твоим именем.': 'Customize your companion cat. It will bounce next to your name.',
  'Кот-компаньон': 'Companion cat', 'Можно менять его внешний вид ниже.': 'Change its look below.',
  'Окрас': 'Fur', 'Серый котик': 'Gray', 'Кремовый': 'Cream', 'Розовый': 'Pink', 'Графитовый': 'Charcoal',
  'Хвост': 'Tail', 'Длинный, машет': 'Long, swishing', 'Поднятый': 'Raised', 'Короткий': 'Short',
  'Цвет глаз': 'Eye color', 'Карие': 'Brown', 'Зелёные': 'Green', 'Голубые': 'Blue', 'Янтарные': 'Amber',
  'Общайтесь и растите кота вместе': 'Chat together and grow a cat', 'Ваш общий кот': 'Your shared cat',
  'Имя кота': 'Cat name', 'Сохранить имя': 'Save name', 'Имя сохранено.': 'Name saved.',
  'Имя общего кота': 'Shared cat name', 'Переименовать общего кота': 'Rename shared cat', 'Сохранить': 'Save', 'Отмена': 'Cancel',
  'Настройки': 'Settings', 'Пользователи': 'People',
  'РЕЖИМ РАЗРАБОТЧИКА': 'DEVELOPER MODE',
  'Создать группу или канал': 'Create a group or channel',
  'Фильтр чатов': 'Chat filter', 'Все': 'All', 'Личные': 'Personal',
  'Группы': 'Groups', 'Избранное': 'Favorites',
  'Сохраняй важные сообщения здесь': 'Save important messages here',
  'В этом разделе пока нет чатов.': 'There are no chats in this section yet.',
  'Чат': 'Chat', 'в сети': 'online', 'статус пока неизвестен': 'status unavailable',
  'Привет! ♡': 'Hi! ♡', 'Привет! Как дела? ♡': 'Hi! How are you? ♡',
  'Всё супер! А у тебя? ☺': 'Great! How about you? ☺',
  'Выбрать фото': 'Choose photos', 'Записать голосовое сообщение': 'Record a voice message',
  'Голосовое сообщение': 'Voice message', 'Сфотографировать': 'Take a photo',
  'Поделиться геолокацией': 'Share location', 'Геолокация': 'Location',
  'Открыть вложения': 'Open attachments', 'Закрыть вложения': 'Close attachments',
  'Отправить': 'Send', 'Сообщение…': 'Message…',
  'Проверь фото': 'Review photo', 'Отменить': 'Cancel',
  'Удерживай, чтобы отправить': 'Hold to send',
  'Удерживай, чтобы отправить фото': 'Hold to send photo',
  'Оформление': 'Appearance', 'Выбрать фото профиля': 'Choose profile photo',
  'Фото применится после предпросмотра и удержания кнопки подтверждения.': 'Your photo will be applied after previewing and holding the confirmation button.',
  'Выбери фон для открытого чата или загрузи свой.': 'Choose a wallpaper for the open chat or upload your own.',
  'Розовый вечер': 'Pink dusk', 'Лаванда': 'Lavender', 'Океан': 'Ocean',
  'Загрузить фото для фона': 'Upload chat wallpaper', 'Убрать свой фон': 'Remove custom wallpaper',
  'Отпусти раньше — отправка отменится': 'Release early to cancel sending',
  'Удерживай…': 'Keep holding…', 'Фото отправлены': 'Photos sent',
  'Фото отправлено': 'Photo sent', 'Фото': 'Photo',
  'Отправленное фото': 'Sent photo', 'Предпросмотр фото': 'Photo preview',
  'Идёт запись… нажми микрофон ещё раз, чтобы отправить': 'Recording… tap the microphone again to send',
  'Календарь месяца': 'Monthly calendar', 'Предыдущий месяц': 'Previous month',
  'Следующий месяц': 'Next month', 'Дни месяца': 'Days of the month',
  'Пн': 'Mon', 'Вт': 'Tue', 'Ср': 'Wed', 'Чт': 'Thu', 'Пт': 'Fri', 'Сб': 'Sat', 'Вс': 'Sun',
  'Напоминание': 'Reminder', 'Запиши, что нужно не забыть…': 'Write down what you need to remember…',
  'Сохранить заметку': 'Save note', 'Записи на этот день': 'Notes for this day',
  'Пока нет напоминаний.': 'No reminders yet.', 'Удалить напоминание': 'Delete reminder',
  'Поиск треков': 'Search tracks', 'Мой микс дня': 'My daily mix', 'Недавно слушали': 'Recently played',
  'Плейлисты　›': 'Playlists　›',
  'Мой профиль': 'My profile', 'Merry Meanwhile': 'Merry Meanwhile', 'Общие': 'General',
  'Приватность': 'Privacy', 'Отображаемое имя': 'Display name',
  'Фамилия': 'Last name', '(необязательно)': '(optional)', 'Юзернейм': 'Username',
  '3–24 символа: латинские буквы, цифры или _': '3–24 characters: letters, numbers, or _',
  'Описание': 'Bio', 'Сохранить профиль': 'Save profile',
  'Небольшие сезонные эффекты в чатах.': 'Small seasonal effects in chats.',
  'Снег в чатах': 'Snow in chats',
  'Показывать падающие снежинки в списке и окне чата.': 'Show falling snow in the chat list and conversation.',
  'Включить снег в чатах': 'Enable snow in chats', 'Язык': 'Language',
  'Русский': 'Russian', 'Регион': 'Region', 'Россия': 'Russia',
  'Казахстан': 'Kazakhstan', 'Беларусь': 'Belarus', 'Другой': 'Other',
  'Календарь и напоминания': 'Calendar and reminders',
  'Выбирай день и сохраняй заметки к нему.': 'Choose a day and save notes for it.',
  'Открыть календарь →': 'Open calendar →',
  'Показывать почту регистрации': 'Show sign-in email',
  'Разрешить другим видеть адрес твоей почты.': 'Allow others to see your email address.',
  'Показывать аватарку': 'Show profile photo', 'Показывать описание': 'Show bio',
  'Кто может писать': 'Who can message you', 'Контакты': 'Contacts', 'Мои контакты': 'My contacts', 'Никто': 'Nobody',
  'Номер телефона': 'Phone number', 'Был(а) в сети и онлайн': 'Last seen & online', 'Фото профиля': 'Profile photos',
  'Пересланные сообщения': 'Forwarded messages', 'Звонки': 'Calls', 'Голосовые сообщения': 'Voice messages',
  'Сообщения': 'Messages', 'День рождения': 'Birthday', 'Подарки': 'Gifts', 'Сохранённая музыка': 'Saved music', 'Приглашения': 'Invites',
  'Выбери, кому доступна каждая часть профиля и общения.': 'Choose who can see each part of your profile and contact you.',
  'Показывать публикации': 'Show posts', 'За всё время': 'Any time', 'За последние 24 часа': 'Last 24 hours', 'За неделю': 'Last week', 'За месяц': 'Last month',
  'Публикаций за этот период пока нет.': 'No posts in this period yet.', 'Записать кружок': 'Record video note',
  'Кружок готов — проверить': 'Video note ready — review', 'Удалить черновик кружка': 'Discard video note draft',
  'Камера выключена': 'Camera is off', 'Нажми «Начать запись», чтобы включить камеру.': 'Tap “Start recording” to turn on the camera.',
  'Начать запись': 'Start recording', 'Остановить запись': 'Stop recording', 'Кружок записан. Проверь перед отправкой.': 'Video note recorded. Review before sending.',
  'Кружок не сохранён.': 'Video note was discarded.', 'Предпросмотр кружка': 'Video note preview', 'Проверь кружок': 'Review video note',
  'Удерживай, чтобы отправить кружок': 'Hold to send video note', 'Кружок отправлен': 'Video note sent',
  'Кружок': 'Video note', 'Идёт запись…': 'Recording…',
  'Показать ещё': 'Show more', 'Публикаций пока нет.': 'No posts yet.',
  'Запись кружков недоступна в этом браузере. Открой Meanwhile через localhost или HTTPS.': 'Video notes are unavailable in this browser. Open Meanwhile over localhost or HTTPS.',
  'Нет доступа к камере или микрофону. Разреши их в браузере и попробуй снова.': 'Camera or microphone access was denied. Allow access in the browser and try again.',
  'Не получилось включить камеру. Проверь подключение устройства.': 'Could not turn on the camera. Check your device connection.',
  'Реакции в предпросмотре сохраняются только на этом устройстве.': 'Reactions in preview are saved only on this device.',
  'Реакции на новость': 'Reactions to announcement', 'Нравится': 'Like', 'Не нравится': 'Dislike', 'Сердце': 'Heart',
  'Восстановление входа занимает дольше обычного. Нажми «Войти», чтобы продолжить.': 'Restoring your session is taking longer than usual. Tap “Sign in” to continue.',
  'Не удалось восстановить вход. Нажми «Войти», чтобы войти заново.': 'Could not restore your sign-in. Tap “Sign in” to log in again.',
  'Не удалось восстановить вход. Проверь подключение и нажми «Войти», чтобы попробовать снова.': 'Could not restore your sign-in. Check your connection and tap “Sign in” to try again.',
  'Выйти': 'Sign out', 'Профиль': 'Profile',
  'Открой профиль, чтобы посмотреть информацию и подписаться.': 'Open a profile to see details and follow.',
  'Найти по имени или @юзернейму': 'Search by name or @username',
  '⌕  Поиск треков': '⌕  Search tracks',
  '⌕  Найти по имени или @юзернейму': '⌕  Search by name or @username',
  'Найти пользователя по имени или юзернейму': 'Search people by name or username',
  'Пользователь не найден.': 'No user found.', '← Все пользователи': '← All people',
  'Что создаём?': 'What are we creating?',
  'Группа': 'Group', 'Канал': 'Channel',
  'группа': 'group', 'канал': 'channel',
  'Группа — общий чат, где участники могут переписываться.': 'A group is a shared chat where members can message each other.',
  'Канал — место для публикаций и объявлений.': 'A channel is a place for posts and announcements.',
  'Название': 'Name', 'Например, Друзья': 'For example, Friends',
  'О чём этот чат?': 'What is this chat about?', 'Создать': 'Create', 'Закрыть': 'Close',
  'Группа создана': 'Group created', 'Канал создан': 'Channel created',
  'Канал создан. Здесь будут публикации.': 'Channel created. Posts will appear here.',
  'Группа создана. Напиши первое сообщение.': 'Group created. Send the first message.',
  'Открыть моё местоположение': 'Open my location',
  'Профиль сохранён.': 'Profile saved.', 'Общайся безопасно': 'Chat securely',
  'Используй 3–24 латинских символа, цифры или _.': 'Use 3–24 letters, numbers, or underscores.',
  'Это локальный тест: письмо не отправляется. Введи заданный код разработчика.': 'This is a local test: no email is sent. Enter the developer code.',
  'Почта или код не подходят для локального режима разработчика.': 'Email or code is incorrect for local developer mode.',
  'Локальный режим не отправляет письма. Код задан в app.js.': 'Local mode does not send emails. The code is set in app.js.',
  'Прочитано': 'Read', 'Отправлено, не прочитано': 'Sent, unread',
  'Запись голоса недоступна в этом браузере. Открой Meanwhile через localhost или HTTPS.': 'Voice recording is unavailable in this browser. Open Meanwhile over localhost or HTTPS.',
  'Нет доступа к микрофону. Разреши его в браузере и попробуй снова.': 'Microphone access was denied. Allow it in the browser and try again.',
  'Не получилось включить микрофон. Проверь подключение устройства.': 'Could not start the microphone. Check your device connection.',
  'Геолокация недоступна в этом браузере.': 'Location is unavailable in this browser.',
  'Доступ к геолокации не разрешён в браузере.': 'Location access was denied in the browser.',
  'Не удалось получить геолокацию. Проверь настройки устройства.': 'Could not get your location. Check your device settings.',
  'Пробный пользователь Meanwhile. Люблю общаться и находить новые идеи.': 'Meanwhile demo user. I like chatting and discovering new ideas.',
  'подписчиков': 'followers', 'подписки': 'following', 'Подписаться': 'Follow',
  'Вы подписаны': 'Following', 'Сообщение': 'Message', 'подписки на меня': 'following me',
  'подписан': 'following', 'пробный профиль': 'demo profile',
  'ранняя версия': 'early access',
  'Новости': 'News', 'Новости Meanwhile': 'Meanwhile news', 'Объявления и обновления проекта': 'Project announcements and updates',
  'Панель разработчика': 'Developer panel', 'Найди аккаунт по точному юзернейму и выдай ему значок разработчика или спонсора. Спонсоры тоже могут публиковать новости.': 'Find an account by exact username and grant a developer or sponsor badge. Sponsors can also publish news.',
  'Юзернейм пользователя': 'User username', 'Разработчик': 'Developer', 'Спонсор': 'Sponsor', 'Выдать значок': 'Grant badge',
  'Юзернейм не найден. Проверь написание.': 'Username not found. Check the spelling.', 'Не удалось выдать значок. Проверь подключение.': 'Could not grant the badge. Check your connection.',
  'Значок разработчика выдан.': 'Developer badge granted.', 'Значок спонсора выдан. Теперь пользователь может публиковать новости.': 'Sponsor badge granted. This user can now publish news.',
  'Не удалось выполнить поиск. Попробуй ещё раз.': 'Search failed. Please try again.', 'Официальный спонсор Meanwhile': 'Official Meanwhile sponsor',
  'Заголовок': 'Title', 'Текст объявления': 'Announcement text', 'Опубликовать новость': 'Publish announcement',
  'Что нового в Meanwhile?': 'What is new in Meanwhile?', 'Напиши новость для пользователей…': 'Write an announcement for users…',
  'Новости публикуют только подтверждённые разработчики. Здесь можно читать объявления.': 'Only verified developers can publish news. You can read announcements here.',
  'Пока новостей нет.': 'No announcements yet.', 'Не удалось загрузить новости. Проверь подключение.': 'Could not load news. Check your connection.',
  'Не удалось опубликовать. Проверь доступ разработчика.': 'Could not publish. Check developer access.', 'Новость опубликована.': 'Announcement published.',
  'Проверяю вход…': 'Restoring your session…',
  'Проверка сессии заняла слишком долго. Войди по почте — данные профиля сохранятся.': 'Session check took too long. Sign in by email; your profile will stay saved.',
  'Не удалось восстановить сессию. Войди по почте, чтобы продолжить.': 'Could not restore the session. Sign in by email to continue.',
  'Восстановление входа заняло слишком много времени. Нажми «Войти», чтобы открыть форму входа.': 'Session restore took too long. Select “Sign in” to open the login form.',
  'Введи почту, чтобы получить код для входа.': 'Enter your email to receive a sign-in code.',
  'Не удалось восстановить сессию. Введи почту, чтобы войти заново.': 'Could not restore the session. Enter your email to sign in again.',
  '(в разработке)': '(in development)',
};
const russianText = Object.fromEntries(Object.entries(englishText).map(([russian, english]) => [english, russian]));

let activeLanguage = 'ru';
const originalLocalizedText = new WeakMap();
const originalLocalizedAttributes = new WeakMap();
function localizedText(value) {
  const key = String(value ?? '').trim();
  return activeLanguage === 'en' ? (englishText[key] || key) : (russianText[key] || key);
}
function applyLanguageTo(root = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const original = originalLocalizedText.get(node) ?? node.nodeValue;
    if (!original.trim()) continue;
    if (!originalLocalizedText.has(node)) originalLocalizedText.set(node, original);
    const leading = original.match(/^\s*/)?.[0] || '';
    const trailing = original.match(/\s*$/)?.[0] || '';
    node.nodeValue = `${leading}${localizedText(original)}${trailing}`;
  }
  const elements = [root, ...root.querySelectorAll('[placeholder],[aria-label],[title],[alt]')];
  elements.forEach(element => ['placeholder', 'aria-label', 'title', 'alt'].forEach(attribute => {
    if (!element.hasAttribute(attribute)) return;
    let originals = originalLocalizedAttributes.get(element);
    if (!originals) { originals = new Map(); originalLocalizedAttributes.set(element, originals); }
    const current = element.getAttribute(attribute);
    if (!originals.has(attribute)) originals.set(attribute, current);
    else if (localizedText(originals.get(attribute)) !== current) originals.set(attribute, current);
    const translated = localizedText(originals.get(attribute));
    // Rewriting an unchanged attribute retriggers the observer and can create an endless loop.
    if (current !== translated) element.setAttribute(attribute, translated);
  }));
}
function applyAppLanguage(language) {
  activeLanguage = language === 'en' ? 'en' : 'ru';
  document.documentElement.lang = activeLanguage;
  applyLanguageTo(document.body);
}
const languageObserver = new MutationObserver(records => {
  records.forEach(record => {
    if (record.type === 'attributes') {
      applyLanguageTo(record.target);
      return;
    }
    record.addedNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) applyLanguageTo(node.parentElement || document.body);
      else if (node.nodeType === Node.ELEMENT_NODE) applyLanguageTo(node);
    });
  });
});
languageObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['placeholder', 'aria-label', 'title', 'alt'] });

function formatMessageTime(date = new Date()) {
  return date.toLocaleTimeString(activeLanguage === 'en' ? 'en-US' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });
}
function setMessageRead(message, isRead = true) {
  const status = message.querySelector('.message-checks');
  if (!status) return;
  status.classList.toggle('is-read', isRead);
  status.setAttribute('aria-label', localizedText(isRead ? 'Прочитано' : 'Отправлено, не прочитано'));
}
function addMessageMeta(message, { time, outgoing = false, read = false, sentAt } = {}) {
  const avatar = document.createElement('span');
  avatar.className = 'message-avatar';
  avatar.dataset.sender = outgoing ? 'self' : 'contact';
  avatar.setAttribute('aria-hidden', 'true');
  refreshMessageAvatar(avatar);

  const content = document.createElement('span');
  content.className = 'message-content';
  content.textContent = message.textContent;
  message.replaceChildren(content);

  const meta = document.createElement('span');
  meta.className = 'message-meta';
  const timeElement = document.createElement('time');
  timeElement.className = 'message-time';
  timeElement.textContent = time || formatMessageTime(sentAt || new Date());
  if (sentAt) timeElement.dateTime = sentAt.toISOString();
  meta.append(timeElement);
  if (outgoing) {
    const checks = document.createElement('span');
    checks.className = 'message-checks';
    checks.setAttribute('role', 'img');
    meta.append(checks);
    message.append(avatar, content, meta);
    setMessageRead(message, read);
  } else {
    message.append(avatar, content, meta);
  }
}
function refreshMessageAvatar(avatar) {
  if (!avatar) return;
  if (avatar.dataset.sender === 'self') {
    setAvatarContent(avatar, { avatarData: currentUser.avatarData || '', avatarLabel: currentUser.displayName?.[0] || 'К' });
    avatar.classList.add('is-own-avatar');
    return;
  }
  const contactName = (document.getElementById('activeChatName')?.textContent || 'Аня').replace(/[★♡]/g, '').trim();
  setAvatarContent(avatar, { avatarLabel: contactName[0] || 'А' });
  avatar.classList.remove('is-own-avatar');
}
function refreshMessageAvatars(root = document) {
  root.querySelectorAll('.message-avatar').forEach(refreshMessageAvatar);
}
function createMessageBubble(text, { outgoing = false, read = false } = {}) {
  const bubble = document.createElement('p');
  bubble.className = outgoing ? 'bubble mine' : 'bubble';
  bubble.textContent = text;
  addMessageMeta(bubble, { outgoing, read, sentAt: new Date() });
  if (outgoing && activeConversationIsPersonal) recordPersonalChatActivity(activeConversationId);
  return bubble;
}

let currentUser = {
  displayName: '', surname: '', username: '', bio: '', email: '', avatarData: '',
};
let privacySettings = {
  phoneNumber: 'nobody', lastSeen: 'nobody', photos: 'everybody', forwarded: 'nobody', calls: 'nobody',
  voice: 'contacts', whoCanMessage: 'contacts', birthday: 'nobody', gifts: 'everybody', bio: 'everybody',
  music: 'nobody', invites: 'nobody', email: 'nobody',
  ...readStored('meanwhile-privacy', {}),
};
if (typeof privacySettings.showEmail === 'boolean' && !readStored('meanwhile-privacy', {}).email) privacySettings.email = privacySettings.showEmail ? 'everybody' : 'nobody';
if (typeof privacySettings.showAvatar === 'boolean' && !readStored('meanwhile-privacy', {}).photos) privacySettings.photos = privacySettings.showAvatar ? 'everybody' : 'nobody';
if (typeof privacySettings.showBio === 'boolean' && typeof readStored('meanwhile-privacy', {}).bio !== 'string') privacySettings.bio = privacySettings.showBio ? 'everybody' : 'nobody';
privacySettings.showEmail = privacySettings.email !== 'nobody';
privacySettings.showAvatar = privacySettings.photos !== 'nobody';
privacySettings.showBio = privacySettings.bio !== 'nobody';
let generalSettings = { language: 'ru', region: 'ru', ...readStored('meanwhile-general', {}) };
generalSettings.language = generalSettings.language === 'en' ? 'en' : 'ru';
onboardingLanguage = generalSettings.language;
applyAppLanguage(generalSettings.language);
let snowEnabled = Boolean(readStored('meanwhile-snow', false));
let reminders = readStored('meanwhile-reminders', []);
let createdChats = readStored('meanwhile-chats', []);
if (!Array.isArray(createdChats)) createdChats = [];
let chatPets = readStored('meanwhile-chat-pets', {});
if (!chatPets || typeof chatPets !== 'object' || Array.isArray(chatPets)) chatPets = {};
let activeConversationId = '';
let activeConversationIsPersonal = false;
let activeRecipientId = null;
Object.defineProperty(window, 'meanwhileCallTarget', { configurable: true, get: () => activeRecipientId });
let activeRealtimeChannel = null;
let profileRealtimeChannel = null;
let conversationPresenceChannel = null;
let activityHeartbeat = null;
let cryptoPrivateKey = null;
let cryptoPublicKeyJwk = null;
let cryptoDialogResolve = null;
let cryptoDialogMode = '';
let cryptoDraft = null;
const renderedCloudMessageIds = new Set();

const petFurColors = { gray: '#b9aaa0', cream: '#e8d1b5', pink: '#e6a8bd', charcoal: '#77747a' };
const petEyeColors = { brown: '#503323', green: '#52ae83', blue: '#63a9e8', amber: '#d89b31' };
const petTailPaths = {
  swish: 'M132 81 C150 78 161 67 160 53 C159 44 150 43 147 52 C144 61 140 65 132 67',
  up: 'M132 81 C150 74 155 61 151 43 C149 33 140 35 141 45 C142 57 139 63 132 67',
  short: 'M132 82 C143 80 149 75 150 69 C151 63 145 61 142 67 C140 71 136 73 132 73',
};
let petSettings = { fur: 'gray', tail: 'swish', eyes: 'brown', name: 'Мурчик', ...readStored('meanwhile-pet', {}) };
function companionCatMarkup(settings = petSettings) {
  const fur = petFurColors[settings.fur] || petFurColors.gray;
  const eyes = petEyeColors[settings.eyes] || petEyeColors.brown;
  const tail = petTailPaths[settings.tail] || petTailPaths.swish;
  return `<svg class="pet-cat-art" viewBox="0 0 180 120" aria-hidden="true">
    <g class="pet-cat-tail"><path d="${tail}" fill="none" stroke="#563c2d" stroke-width="13" stroke-linecap="round"/><path d="${tail}" fill="none" stroke="${fur}" stroke-width="8" stroke-linecap="round"/><path d="M151 59l5 2" stroke="#74645e" stroke-width="3" stroke-linecap="round"/></g>
    <path class="pet-cat-body" d="M36 96C25 89 24 71 27 55l4-17q3-7 9-1l9 11 12-19q4-6 10 1l11 14c21-5 44 2 55 16 12 14 9 31-1 40-4 4-9 5-14 0l-2 7h-10l-2-6H88l-2 6H76l-2-6H55l-2 6H44l-1-7c-3-1-5-2-7-4Z" fill="${fur}" stroke="#563c2d" stroke-width="4" stroke-linejoin="round"/>
    <path d="M48 43q3-7 6 0M62 36q3 7 6 0M113 48q7-4 13 0M120 54q7-4 12 0" fill="none" stroke="#85756f" stroke-width="4" stroke-linecap="round"/>
    <circle cx="62" cy="64" r="4.5" fill="${eyes}"/><circle cx="91" cy="64" r="4.5" fill="${eyes}"/>
    <path d="m73 72 4 3 4-3M77 75v4m0 0q-5 4-9 0m9 0q5 4 9 0" fill="none" stroke="#563c2d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M68 74 51 72m17 6-17 3m40-7 17-2m-17 6 17 3" fill="none" stroke="#563c2d" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`;
}
function renderCompanionCats() {
  document.querySelectorAll('[data-pet-cat]').forEach(cat => { cat.innerHTML = companionCatMarkup(); });
  const name = document.getElementById('sidebarCompanionName');
  if (name) name.textContent = currentUser.displayName || 'Кирилл';
  const petName = document.getElementById('petShowcaseName');
  if (petName) petName.textContent = petSettings.name || 'Мурчик';
}
function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function daysBetweenKeys(first, second) {
  if (!first || !second) return Infinity;
  const toUtc = key => {
    const [year, month, day] = key.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(second) - toUtc(first)) / 86400000);
}
function freshChatPet(chatId) {
  const hash = [...chatId].reduce((total, character) => total + character.charCodeAt(0), 0);
  const fur = Object.keys(petFurColors)[hash % Object.keys(petFurColors).length];
  const eyes = Object.keys(petEyeColors)[(hash + 1) % Object.keys(petEyeColors).length];
  const label = document.querySelector(`[data-chat-id="${CSS.escape(chatId)}"] .chat-copy b`)?.textContent?.replace(/[♡★]/g, '').trim();
  return { streak: 0, lastActivityDate: '', elixirs: 0, earnedElixirAt: 0, fur, eyes, tail: 'swish', name: label ? `Кот ${label}` : 'Общий кот' };
}
function visibleChatStreak(pet) {
  return pet.lastActivityDate && daysBetweenKeys(pet.lastActivityDate, dayKey()) <= 1 ? pet.streak : 0;
}
function formatStreakDays(days) {
  if (activeLanguage === 'en') return `${days} ${days === 1 ? 'day' : 'days'}`;
  const lastTwo = days % 100;
  const last = days % 10;
  const unit = lastTwo >= 11 && lastTwo <= 14 ? 'дней' : last === 1 ? 'день' : last >= 2 && last <= 4 ? 'дня' : 'дней';
  return `${days} ${unit}`;
}
let chatPetPanelCollapsed = readStored('meanwhile-chat-pet-collapsed', false) === true;
const chatPetPanelToggle = document.getElementById('toggleChatPetPanel');
chatPetPanelToggle.addEventListener('click', () => {
  chatPetPanelCollapsed = !chatPetPanelCollapsed;
  writeStored('meanwhile-chat-pet-collapsed', chatPetPanelCollapsed);
  renderPersonalChatPet();
});
function renderPersonalChatPet() {
  const panel = document.getElementById('chatStreakPanel');
  const toggle = document.getElementById('toggleChatPetPanel');
  panel.hidden = !activeConversationIsPersonal;
  panel.classList.toggle('is-collapsed', chatPetPanelCollapsed);
  panel.inert = chatPetPanelCollapsed;
  panel.setAttribute('aria-hidden', String(chatPetPanelCollapsed || !activeConversationIsPersonal));
  toggle.hidden = !activeConversationIsPersonal;
  toggle.setAttribute('aria-expanded', String(!chatPetPanelCollapsed));
  toggle.textContent = chatPetPanelCollapsed ? '🐈' : '⌄';
  toggle.setAttribute('aria-label', chatPetPanelCollapsed ? 'Показать общего кота' : 'Скрыть общего кота');
  if (!activeConversationIsPersonal) return;
  const pet = { ...freshChatPet(activeConversationId), ...(chatPets[activeConversationId] || {}) };
  const streak = visibleChatStreak(pet);
  const level = streak >= 14 ? 5 : streak >= 7 ? 4 : streak >= 4 ? 3 : streak >= 2 ? 2 : 1;
  const cat = document.getElementById('chatStreakCat');
  cat.dataset.growth = String(level);
  cat.innerHTML = companionCatMarkup(pet);
  document.getElementById('chatPetName').textContent = pet.name || 'Общий кот';
  document.getElementById('chatStreakCount').textContent = formatStreakDays(streak);
  document.getElementById('chatElixirCount').textContent = `Эликсиры: ${pet.elixirs || 0}`;
  document.getElementById('chatStreakText').textContent = streak
    ? (activeLanguage === 'en' ? 'Keep chatting every day to help your cat grow.' : 'Общайтесь каждый день, чтобы кот рос.')
    : (activeLanguage === 'en' ? 'Send a message today to start your streak.' : 'Напишите сегодня, чтобы начать серию.');
}
const chatPetNameForm = document.getElementById('chatPetNameForm');
const chatPetNameInput = document.getElementById('chatPetNameInput');
document.getElementById('editChatPetName').addEventListener('click', () => {
  const pet = { ...freshChatPet(activeConversationId), ...(chatPets[activeConversationId] || {}) };
  chatPetNameInput.value = pet.name || 'Общий кот';
  chatPetNameForm.hidden = false;
  chatPetNameInput.focus();
});
document.getElementById('cancelChatPetName').addEventListener('click', () => { chatPetNameForm.hidden = true; });
const sharedCatAppearance = document.getElementById('sharedCatAppearance');
document.getElementById('editSharedCatAppearance').addEventListener('click', () => {
  const pet = { ...freshChatPet(activeConversationId), ...(chatPets[activeConversationId] || {}) };
  document.getElementById('sharedCatFur').value = pet.fur;
  document.getElementById('sharedCatTail').value = pet.tail;
  document.getElementById('sharedCatEyes').value = pet.eyes;
  sharedCatAppearance.hidden = !sharedCatAppearance.hidden;
});
sharedCatAppearance.addEventListener('submit', event => {
  event.preventDefault();
  chatPets[activeConversationId] = { ...freshChatPet(activeConversationId), ...(chatPets[activeConversationId] || {}), fur: document.getElementById('sharedCatFur').value, tail: document.getElementById('sharedCatTail').value, eyes: document.getElementById('sharedCatEyes').value };
  writeStored('meanwhile-chat-pets', chatPets);
  sharedCatAppearance.hidden = true;
  renderPersonalChatPet();
});
chatPetNameForm.addEventListener('submit', event => {
  event.preventDefault();
  const name = chatPetNameInput.value.trim();
  if (!name || !activeConversationIsPersonal) return;
  chatPets[activeConversationId] = { ...freshChatPet(activeConversationId), ...(chatPets[activeConversationId] || {}), name };
  writeStored('meanwhile-chat-pets', chatPets);
  chatPetNameForm.hidden = true;
  renderPersonalChatPet();
});
function recordPersonalChatActivity(chatId) {
  if (!chatId) return;
  const pet = { ...freshChatPet(chatId), ...(chatPets[chatId] || {}) };
  const today = dayKey();
  const gap = daysBetweenKeys(pet.lastActivityDate, today);
  if (gap === 1) pet.streak += 1;
  else if (gap > 1 && pet.elixirs > 0) pet.elixirs -= 1;
  else if (gap > 1 || !pet.streak) pet.streak = 1;
  const milestone = Math.floor(pet.streak / 10) * 10;
  if (milestone > pet.earnedElixirAt) {
    pet.elixirs += Math.floor((milestone - pet.earnedElixirAt) / 10);
    pet.earnedElixirAt = milestone;
  }
  pet.lastActivityDate = today;
  chatPets[chatId] = pet;
  writeStored('meanwhile-chat-pets', chatPets);
  renderPersonalChatPet();
}
const petControls = {
  fur: document.getElementById('petFur'),
  tail: document.getElementById('petTail'),
  eyes: document.getElementById('petEyes'),
};
Object.entries(petControls).forEach(([key, control]) => {
  control.value = petSettings[key];
  control.addEventListener('change', () => {
    petSettings = { ...petSettings, [key]: control.value };
    writeStored('meanwhile-pet', petSettings);
    renderCompanionCats();
  });
});
renderCompanionCats();
const petNameInput = document.getElementById('petName');
petNameInput.value = petSettings.name;
document.getElementById('petNameForm').addEventListener('submit', event => {
  event.preventDefault();
  const name = petNameInput.value.trim();
  if (!name) return;
  petSettings = { ...petSettings, name };
  writeStored('meanwhile-pet', petSettings);
  renderCompanionCats();
  document.getElementById('petNameNotice').textContent = localizedText('Имя сохранено.');
});

function show(id) {
  for (const view of views) {
    const element = document.getElementById(view);
    if (element) element.hidden = view !== id;
  }
}
function message(id, text, error = false) {
  const el = document.getElementById(id);
  el.textContent = text;
  el.classList.toggle('error', error);
}

document.getElementById('startButton').addEventListener('click', () => {
  sessionRestoreAbandoned = true;
  document.getElementById('sessionRestoreNotice').hidden = true;
  onboardingLanguage = generalSettings.language;
  updateOnboardingLanguageChoices();
  show('languageView');
});

function updateOnboardingLanguageChoices() {
  document.querySelectorAll('[data-onboarding-language]').forEach(button => {
    const selected = button.dataset.onboardingLanguage === onboardingLanguage;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}
document.querySelectorAll('[data-onboarding-language]').forEach(button => button.addEventListener('click', () => {
  onboardingLanguage = button.dataset.onboardingLanguage;
  updateOnboardingLanguageChoices();
}));
document.getElementById('continueLanguageButton').addEventListener('click', () => {
  generalSettings = { ...generalSettings, language: onboardingLanguage };
  writeStored('meanwhile-general', generalSettings);
  applyAppLanguage(onboardingLanguage);
  show('emailView');
  document.getElementById('email').focus();
});

document.querySelectorAll('[data-back]').forEach(button => {
  button.addEventListener('click', () => show(button.dataset.back));
});

document.getElementById('emailForm').addEventListener('submit', async event => {
  event.preventDefault();
  submittedEmail = document.getElementById('email').value.trim().toLowerCase();
  document.getElementById('sentTo').textContent = submittedEmail;
  const submit = document.querySelector('#emailForm .spring-go');
  submit.disabled = true;
  message('emailNotice', 'Отправляю код…');
  const { error } = await supabase.auth.signInWithOtp({ email: submittedEmail, options: { shouldCreateUser: true } })
    .catch(error => ({ error })).finally(() => { submit.disabled = false; });
  if (document.getElementById('emailView').hidden) return;
  if (error) { message('emailNotice', `Не получилось отправить код: ${error.message}`, true); return; }
  message('codeNotice', 'Код отправлен. Проверь почту и папку «Спам».');
  otpInput.value = '';
  syncCode();
  show('codeView');
  document.getElementById('code').focus();
});

const security = setupSecurity(supabase, {
  show, message, signOut, finish: user => finishAuthenticatedSession(user),
  resetCode: () => { otpInput.value = ''; syncCode(); },
});

document.getElementById('codeForm').addEventListener('submit', async event => {
  event.preventDefault();
  const enteredCode = document.getElementById('code').value.trim();
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
  message('codeNotice', 'Проверяю код…');
  const { data, error } = await security.verifyEmail(submittedEmail, enteredCode);
  if (error || !data.user) { message('codeNotice', `Код не подошёл: ${error?.message || 'попробуй ещё раз'}`, true); return; }
  message('codeNotice', 'Сохраняю профиль…');
  await security.authorize();
  otpInput.value = '';
  syncCode();
  } catch (finishError) {
    message('codeNotice', `Не удалось завершить вход: ${finishError.message}`, true);
  } finally {
    submit.disabled = false;
  }
});

document.getElementById('resendButton').addEventListener('click', () => security.resend(submittedEmail));

document.querySelectorAll('[data-tab]').forEach(button => {
  button.addEventListener('click', () => button.dataset.tab==='reels' ? social.watch() : showTab(button.dataset.tab));
});
document.getElementById('sidebarToggle').addEventListener('click', () => {
  const sidebar = document.getElementById('appSidebar');
  const collapsed = sidebar.classList.toggle('collapsed');
  document.getElementById('appView').style.setProperty('--sidebar-width', collapsed ? '76px' : '220px');
  document.getElementById('sidebarToggle').setAttribute('aria-expanded', String(!collapsed));
  document.getElementById('sidebarToggle').setAttribute('aria-label', collapsed ? 'Развернуть меню' : 'Свернуть меню');
});

// Demo profiles use the same reusable card, so more users can be added here later.
const demoUsers = [
  {
    id: 'kirill',
    name: [currentUser.displayName, currentUser.surname].filter(Boolean).join(' '),
    handle: `@${currentUser.username}`,
    bio: currentUser.bio,
    email: currentUser.email,
    avatarLabel: currentUser.displayName?.[0] || 'К',
    avatarData: currentUser.avatarData || '',
    followers: 0,
    following: 0,
  },
];

async function saveCloudProfile() {
  if (!currentUser.id) return null;
  const { error } = await supabase.from('profiles').upsert({
    id: currentUser.id,
    first_name: currentUser.displayName || 'Пользователь',
    last_name: currentUser.surname || null,
    username: currentUser.username,
    bio: currentUser.bio || '',
    avatar_url: currentUser.avatarData || null,
  });
  if (error) console.error('Profile sync failed:', error.message);
  return error || null;
}
function requestProfileSetup() {
  const dialog = document.getElementById('profileOnboardingDialog');
  const firstName = document.getElementById('onboardingFirstName');
  firstName.value = currentUser.displayName === 'Пользователь' ? '' : currentUser.displayName || '';
  document.getElementById('onboardingSurname').value = currentUser.surname || '';
  document.getElementById('onboardingUsername').value = currentUser.username || '';
  document.getElementById('profileOnboardingError').textContent = '';
  dialog.showModal();
  firstName.focus();
  return new Promise(resolve => { profileSetupResolve = resolve; });
}
document.getElementById('profileOnboardingDialog').addEventListener('cancel', event => event.preventDefault());
document.getElementById('profileOnboardingForm').addEventListener('submit', async event => {
  event.preventDefault();
  const firstName = document.getElementById('onboardingFirstName');
  const name = firstName.value.trim();
  const usernameInput = document.getElementById('onboardingUsername');
  const username = usernameInput.value.trim().replace(/^@/, '').toLowerCase();
  const errorMessage = document.getElementById('profileOnboardingError');
  if (!name) {
    errorMessage.textContent = localizedText('Укажи имя, чтобы продолжить.');
    firstName.focus();
    return;
  }
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    errorMessage.textContent = localizedText('Укажи корректный юзернейм: 3–24 латинских символа, цифры или _.');
    usernameInput.focus();
    return;
  }
  const submit = document.getElementById('profileOnboardingSubmit');
  submit.disabled = true;
  errorMessage.textContent = '';
  const previous = { displayName: currentUser.displayName, surname: currentUser.surname, username: currentUser.username };
  currentUser.displayName = name;
  currentUser.surname = document.getElementById('onboardingSurname').value.trim();
  currentUser.username = username;
  const error = await saveCloudProfile();
  submit.disabled = false;
  if (error) {
    Object.assign(currentUser, previous);
    errorMessage.textContent = error.code === '23505'
      ? localizedText('Этот юзернейм уже занят. Попробуй другой.')
      : localizedText('Не удалось сохранить имя. Проверь подключение и попробуй ещё раз.');
    return;
  }
  writeStored('meanwhile-profile', currentUser);
  Object.assign(demoUsers[0], {
    id: currentUser.id, name: [currentUser.displayName, currentUser.surname].filter(Boolean).join(' '),
    handle: `@${currentUser.username}`, bio: currentUser.bio || '', email: currentUser.email,
    avatarLabel: currentUser.displayName[0] || '•', avatarData: currentUser.avatarData || '',
    isDeveloper: isVerifiedDeveloper(currentUser.id),
  });
  renderUserDirectory();
  document.getElementById('profileOnboardingDialog').close();
  profileSetupResolve?.();
  profileSetupResolve = null;
});
async function finishAuthenticatedSession(user) {
  const isSessionRestore = !document.getElementById('sessionRestoreView').hidden;
  currentUser.id = user.id;
  currentUser.email = user.email || submittedEmail;
  const [{data:existingProfile,error:lookupError}] = await Promise.all([
    supabase.from('profiles')
    .select('first_name,last_name,username,bio,avatar_url').eq('id', user.id).maybeSingle(),
    loadVerifiedDevelopers(), loadPanelAdminStatus()
  ]);
  if (isSessionRestore && sessionRestoreAbandoned) return;
  isDeveloper = isVerifiedDeveloper(currentUser.id);

  if (isSessionRestore && sessionRestoreAbandoned) return;
  if (lookupError) throw lookupError;
  const needsName = !existingProfile?.first_name || existingProfile.first_name === 'Пользователь';
  const needsUsername = !existingProfile?.username;
  if (existingProfile) {
    currentUser.displayName = needsName ? '' : existingProfile.first_name;
    currentUser.surname = existingProfile.last_name || '';
    currentUser.username = needsUsername ? '' : existingProfile.username;
    currentUser.bio = existingProfile.bio || '';
    currentUser.avatarData = existingProfile.avatar_url || '';
  } else {
    currentUser.displayName = '';
    currentUser.surname = '';
    currentUser.username = '';
    currentUser.bio = '';
    currentUser.avatarData = '';
  }
  if (needsName || needsUsername) await requestProfileSetup();
  if (isSessionRestore && sessionRestoreAbandoned) return;
  if (!currentUser.displayName?.trim() || !currentUser.username?.trim()) {
    throw new Error('Для входа нужны имя и уникальный юзернейм.');
  }
  writeStored('meanwhile-profile', currentUser);
  Object.assign(demoUsers[0], {
    id: currentUser.id, email: currentUser.email, isDeveloper,
    name: [currentUser.displayName, currentUser.surname].filter(Boolean).join(' '),
    handle: '@' + currentUser.username, bio: currentUser.bio,
    avatarData: currentUser.avatarData, avatarLabel: currentUser.displayName[0]
  });
  try { await ensureMessageCrypto(); }
  catch (cryptoError) { throw new Error(`Не удалось включить шифрование: ${cryptoError.message}`); }
  finally {
    cryptoDraft = null;
    cryptoDialogResolve = null;
    document.getElementById('cryptoRecoveryInput').value = '';
    document.getElementById('cryptoRecoveryCode').textContent = '';
  }
  if (isSessionRestore && sessionRestoreAbandoned) return;
  fillProfileForm();
  document.getElementById('developerBadge').hidden = !isDeveloper;
  updateFeedControls();
  document.getElementById('newsAdminPanel').hidden = !isPanelAdmin;
  show('appView');
  showTab('chats');
  startActivityHeartbeat();
  subscribeToProfileUpdates();
  await loadCloudProfiles();
  social.route();
}
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
function bytesToBase64(bytes) {
  let binary = '';
  new Uint8Array(bytes).forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}
function base64ToBytes(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}
function recoveryKeyNormalize(value) { return value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function createRecoveryKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const random = crypto.getRandomValues(new Uint8Array(28));
  const raw = [...random].map(byte => alphabet[byte % alphabet.length]).join('');
  return raw.match(/.{1,4}/g).join('-');
}
async function deriveRecoveryKey(secret, salt, version) {
  const material = await crypto.subtle.importKey('raw', textEncoder.encode(recoveryKeyNormalize(secret)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: version === 2 ? 600000 : 310000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptPrivateBackup(privateJwk, recoveryCode) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await deriveRecoveryKey(recoveryCode, salt, 2);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, wrappingKey, textEncoder.encode(JSON.stringify(privateJwk)));
  return { version: 2, salt: bytesToBase64(salt), nonce: bytesToBase64(nonce), ciphertext: bytesToBase64(ciphertext) };
}
async function decryptPrivateBackup(backup, recoveryCode) {
  const wrappingKey = await deriveRecoveryKey(recoveryCode, base64ToBytes(backup.salt), backup.version);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(backup.nonce) }, wrappingKey, base64ToBytes(backup.ciphertext));
  return JSON.parse(textDecoder.decode(plaintext));
}
function requestCryptoRecovery(mode, code = '') {
  const dialog = document.getElementById('cryptoRecoveryDialog');
  const input = document.getElementById('cryptoRecoveryInput');
  cryptoDialogMode = mode;
  document.getElementById('cryptoRecoveryError').textContent = '';
  document.getElementById('cryptoRecoveryCode').hidden = mode !== 'create';
  document.getElementById('cryptoRecoveryCode').textContent = code;
  document.getElementById('cryptoRecoveryInputLabel').textContent = mode === 'create' ? 'Вставь ключ сюда, чтобы подтвердить сохранение' : 'Ключ восстановления';
  document.getElementById('cryptoRecoveryTitle').textContent = mode === 'create' ? 'Сохрани ключ восстановления' : 'Восстанови ключи чата';
  document.getElementById('cryptoRecoveryDescription').textContent = mode === 'create'
    ? 'Сохрани этот ключ вне устройства. Он нужен, чтобы открыть переписки на новом устройстве. Без него восстановить чаты будет нельзя. Никому его не отправляй.'
    : 'Введи ключ восстановления, который сохранил при настройке шифрования. Он расшифрует резервную копию ключа на этом устройстве.';
  document.getElementById('cryptoRecoverySubmit').textContent = mode === 'create' ? 'Я сохранил ключ' : 'Восстановить чаты';
  input.value = '';
  dialog.showModal();
  if (mode === 'restore') input.focus();
  return new Promise(resolve => { cryptoDialogResolve = resolve; });
}
document.getElementById('cryptoRecoveryDialog').addEventListener('cancel', event => event.preventDefault());
document.getElementById('cryptoRecoveryForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('cryptoRecoveryInput');
  const value = input.value.trim();
  if (cryptoDialogMode === 'create') {
    if (recoveryKeyNormalize(value) !== recoveryKeyNormalize(cryptoDraft.recoveryCode)) {
      document.getElementById('cryptoRecoveryError').textContent = 'Для продолжения подтверди, что сохранил ключ.';
      return;
    }
    document.getElementById('cryptoRecoveryDialog').close();
    cryptoDialogResolve?.({ recoveryCode: cryptoDraft.recoveryCode });
    return;
  }
  try {
    const privateJwk = await decryptPrivateBackup(cryptoDraft.backup, value);
    document.getElementById('cryptoRecoveryDialog').close();
    cryptoDialogResolve?.({ privateJwk });
  } catch {
    document.getElementById('cryptoRecoveryError').textContent = 'Ключ не подошёл. Проверь его и попробуй ещё раз.';
    input.select();
  }
});
function openDeviceKeyDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('meanwhile-device-keys', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys', { keyPath: 'userId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function loadDevicePrivateKey(userId) {
  try {
    const db = await openDeviceKeyDatabase();
    const value = await new Promise((resolve, reject) => {
      const request = db.transaction('keys', 'readonly').objectStore('keys').get(userId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return value;
  } catch { return null; }
}
async function saveDevicePrivateKey(userId, publicKey, privateKey) {
  try {
    const db = await openDeviceKeyDatabase();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('keys', 'readwrite');
      transaction.objectStore('keys').put({ userId, publicKey, privateKey });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    return true;
  } catch { return false; }
}
async function ensureMessageCrypto() {
  if (!currentUser.id || !crypto?.subtle) throw new Error('В этом браузере нет поддержки безопасного шифрования. Обнови браузер и открой сайт через localhost или HTTPS.');
  sessionStorage.removeItem('meanwhile-private-key');
  const { data: profile, error } = await supabase.rpc('mw_my_keys').single();
  if (error) throw error;
  const deviceKey = await loadDevicePrivateKey(currentUser.id);
  const remoteKey = profile.public_key ? JSON.parse(profile.public_key) : null;
  if (deviceKey?.privateKey && remoteKey && deviceKey.publicKey?.n === remoteKey.n && deviceKey.publicKey.e === remoteKey.e) {
    cryptoPublicKeyJwk = remoteKey;
    cryptoPrivateKey = deviceKey.privateKey;
    return;
  }
  if (Boolean(remoteKey) !== Boolean(profile.private_key_backup)) throw new Error('Неполная резервная копия. Ключи сохранены без изменений.');
  let privateJwk;
  if (!profile?.public_key || !profile?.private_key_backup) {
    const pair = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey);
    privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    cryptoDraft = { recoveryCode: createRecoveryKey() };
    const confirmed = await requestCryptoRecovery('create', cryptoDraft.recoveryCode);
    const backup = await encryptPrivateBackup(privateJwk, confirmed.recoveryCode);
    const { error: saveError } = await supabase.from('profiles').update({ public_key: JSON.stringify(publicKey), private_key_backup: backup })
      .eq('id', currentUser.id).is('public_key', null).select('id').single();
    if (saveError) throw saveError;
    cryptoPublicKeyJwk = publicKey;
  } else {
    cryptoPublicKeyJwk = JSON.parse(profile.public_key);
    cryptoDraft = { backup: profile.private_key_backup };
    const restored = await requestCryptoRecovery('restore');
    privateJwk = restored.privateJwk;
  }
  if (privateJwk.n !== cryptoPublicKeyJwk.n || privateJwk.e !== cryptoPublicKeyJwk.e) throw new Error('Ключ не соответствует профилю.');
  cryptoPrivateKey = await crypto.subtle.importKey('jwk', privateJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  await saveDevicePrivateKey(currentUser.id, cryptoPublicKeyJwk, cryptoPrivateKey);
}
async function encryptChatMessage(plainText, recipientId) {
  if (!cryptoPrivateKey || !cryptoPublicKeyJwk) throw new Error('Сначала разблокируй ключи чата.');
  const { data: recipientKey, error } = await supabase.rpc('get_profile_public_key', { profile_id: recipientId });
  if (error) throw error;
  if (!recipientKey) throw new Error('У собеседника ещё не настроено шифрование. Попроси его войти в Meanwhile и сохранить ключ восстановления.');
  const recipientPublicJwk = JSON.parse(recipientKey);
  const fingerprintBytes = await crypto.subtle.digest('SHA-256', textEncoder.encode(JSON.stringify(recipientPublicJwk)));
  const fingerprint = bytesToBase64(fingerprintBytes);
  const trustedKeys = readStored('meanwhile-trusted-chat-keys', {});
  if (trustedKeys[recipientId] && trustedKeys[recipientId] !== fingerprint) {
    throw new Error('Ключ шифрования собеседника изменился. Пока не отправляй сообщения и свяжись с ним, чтобы проверить ключ.');
  }
  if (!trustedKeys[recipientId]) {
    trustedKeys[recipientId] = fingerprint;
    writeStored('meanwhile-trusted-chat-keys', trustedKeys);
  }
  const recipientPublicKey = await crypto.subtle.importKey('jwk', recipientPublicJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const ownPublicKey = await crypto.subtle.importKey('jwk', cryptoPublicKeyJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const messageKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const rawKey = await crypto.subtle.exportKey('raw', messageKey);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const id = crypto.randomUUID();
  const additionalData = chatContext(id, currentUser.id, recipientId);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData }, messageKey, textEncoder.encode(plainText));
  const ownWrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, ownPublicKey, rawKey);
  const otherWrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, recipientPublicKey, rawKey);
  return { id, ciphertext: bytesToBase64(ciphertext), nonce: bytesToBase64(nonce), encrypted_keys: { version: 2, [currentUser.id]: bytesToBase64(ownWrapped), [recipientId]: bytesToBase64(otherWrapped) } };
}
function chatContext(id, sender, recipient) {
  return textEncoder.encode(JSON.stringify(['Meanwhile', 2, id, sender, recipient]));
}
async function decryptChatMessage(row) {
  if (!row.ciphertext || !row.nonce || !row.encrypted_keys) return row.body;
  if (!cryptoPrivateKey) return '🔒 Зашифрованное сообщение. Разблокируй ключи чата.';
  try {
    const wrapped = row.encrypted_keys[currentUser.id];
    if (!wrapped) throw new Error('No message key');
    const rawKey = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, cryptoPrivateKey, base64ToBytes(wrapped));
    const messageKey = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
    const additionalData = row.encrypted_keys.version === 2
      ? chatContext(row.id, row.sender_id, row.recipient_id) : undefined;
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(row.nonce), additionalData }, messageKey, base64ToBytes(row.ciphertext));
    return textDecoder.decode(plaintext);
  } catch { return '🔒 Не удалось открыть сообщение: нужен правильный ключ восстановления.'; }
}
async function loadCloudProfiles() {
  if (!currentUser.id) return;
  const [{data,error},{data:messages,error:messagesError}]=await Promise.all([
    supabase.rpc('get_chat_profiles'),supabase.rpc('mw_chat_previews')
  ]);
  if (error) { console.error('People load failed:', error.message); return; }
  const profiles = data || [];
  const profileIds = profiles.map(profile => profile.id);
  const lastSeenById = new Map();
  const lastMessageById = new Map();
  if (profileIds.length) {
    const { data: activity, error: activityError } = await supabase.from('profiles')
      .select('id,last_seen_at').in('id', profileIds);
    if (!activityError) (activity || []).forEach(row => lastSeenById.set(row.id, row.last_seen_at));
    if (messagesError) console.warn('Chat previews could not be loaded:', messagesError.message);
    for (const row of messages || []) {
      const otherId = row.sender_id === currentUser.id ? row.recipient_id : row.sender_id;
      if (profileIds.includes(otherId) && !lastMessageById.has(otherId)) lastMessageById.set(otherId, row);
    }
  }
  profiles.sort((a, b) => new Date(lastMessageById.get(b.id)?.created_at || 0) - new Date(lastMessageById.get(a.id)?.created_at || 0));
  const existingUsers = new Map(demoUsers.filter(user => user.id !== currentUser.id).map(user => [user.id, user]));
  demoUsers.splice(1);
  for (const profile of profiles) {
    const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
    const user = { ...(existingUsers.get(profile.id) || {}), id: profile.id, name, isDeveloper: isVerifiedDeveloper(profile.id), isSponsor: isVerifiedSponsor(profile.id), handle: `@${profile.username || 'user'}`, bio: profile.bio || '', avatarData: profile.avatar_url || '', avatarLabel: name[0] || '•', lastSeenAt: lastSeenById.get(profile.id) || null, email: '', followers: 0, following: 0 };
    demoUsers.push(user);
    let item = document.querySelector(`[data-chat-kind="personal"][data-recipient-id="${profile.id}"]`);
    if (!item) {
      item = document.createElement('button');
      item.className = 'chat-item';
      item.type = 'button';
      item.dataset.chatKind = 'personal';
      item.dataset.recipientId = profile.id;
      item.dataset.chatId = `dm-${[currentUser.id, profile.id].sort().join('-')}`;
      item.innerHTML = '<span class="avatar"></span><span class="chat-copy"><span class="chat-primary"><b></b><time></time></span><small class="chat-preview"></small></span>';
      chatList.append(item);
      chatItems.push(item);
    }
    item.dataset.chat = name;
    item.dataset.chatHandle = user.handle;
    item.dataset.lastMessageAt = lastMessageById.get(profile.id)?.created_at || '';
    if (!item.querySelector('.chat-preview')) item.querySelector('.chat-copy').innerHTML = '<span class="chat-primary"><b></b><time></time></span><small class="chat-preview"></small>';
    setAvatarContent(item.querySelector('.avatar'), user);
    item.querySelector('b').textContent = name;
    const message = lastMessageById.get(profile.id);
    let preview = activeLanguage === 'en' ? 'No messages yet' : 'Нет сообщений';
    let time = '';
    if (message) {
      let text = message.ciphertext ? await decryptChatMessage(message) : message.body;
      if (message.sender_id === currentUser.id) text = `${activeLanguage === 'en' ? 'You: ' : 'Вы: '}${text}`;
      preview = String(text || '').replace(callMarker,'').replace(/\\s+/g, ' ').trim();
      if (preview.length > 72) preview = `${preview.slice(0, 69)}…`;
      time = new Date(message.created_at).toLocaleTimeString(activeLanguage === 'en' ? 'en-US' : 'ru-RU', { hour: 'numeric', minute: '2-digit' });
    }
    item.querySelector('.chat-preview').textContent = preview;
    item.querySelector('time').textContent = time;
    item.querySelector('time').dateTime = message?.created_at || '';
    const title = item.querySelector('b');
    title.replaceChildren(document.createTextNode(name));
    const mark = developerMark(user.isDeveloper);
    if (mark) title.append(' ', mark);
    const sponsor = sponsorMark(user.isSponsor);
    if (sponsor) title.append(' ', sponsor);
    item.setAttribute('aria-label', `${name}, ${preview}${time ? `, ${time}` : ''}`);
  }
  const personalRows = [...document.querySelectorAll('[data-chat-kind="personal"]')];
  personalRows.sort((a, b) => (b.dataset.lastMessageAt || '').localeCompare(a.dataset.lastMessageAt || ''));
  personalRows.forEach(item => chatList.append(item));
  renderUserDirectory();
  if (activeChatFilter >= 0) filterChats(chatFilterButtons[activeChatFilter].dataset.chatFilter);
}
function lastSeenLabel(value) {
  if (!value) return localizedText('статус пока неизвестен');
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return localizedText('был(а) меньше минуты назад');
  if (minutes < 60) return activeLanguage === 'en'
    ? `last seen ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
    : `был(а) ${minutes} ${minutes === 1 ? 'минуту' : minutes < 5 ? 'минуты' : 'минут'} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return activeLanguage === 'en'
    ? `last seen ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
    : `был(а) ${hours} ${hours === 1 ? 'час' : hours < 5 ? 'часа' : 'часов'} назад`;
  const days = Math.floor(hours / 24);
  return activeLanguage === 'en' ? `last seen ${days} ${days === 1 ? 'day' : 'days'} ago` : `был(а) ${days} дн. назад`;
}
function setConversationPresence(isOnline, lastSeenAt) {
  if (isOnline) {
    conversationPresence.textContent = localizedText('в сети');
    conversationPresence.classList.add('is-online');
  } else {
    conversationPresence.textContent = lastSeenLabel(lastSeenAt);
    conversationPresence.classList.remove('is-online');
  }
}
async function saveLastSeen() {
  if (!currentUser.id || !navigator.onLine) return;
  const lastSeenAt = new Date().toISOString();
  const { error } = await supabase.from('profiles').update({ last_seen_at: lastSeenAt }).eq('id', currentUser.id);
  if (error) console.warn('Last-seen update failed:', error.message);
}
function startActivityHeartbeat() {
  if (activityHeartbeat) clearInterval(activityHeartbeat);
  void saveLastSeen();
  activityHeartbeat = setInterval(() => {
    if (document.visibilityState === 'visible') void saveLastSeen();
    if (activeRecipientId) {
      const person = demoUsers.find(item => item.id === activeRecipientId);
      const online = conversationPresenceChannel && Object.values(conversationPresenceChannel.presenceState()).flat().some(meta => meta.user_id === activeRecipientId);
      setConversationPresence(Boolean(online), person?.lastSeenAt);
    }
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void saveLastSeen();
  });
  window.addEventListener('pagehide', () => { void saveLastSeen(); });
}

function subscribeToProfileUpdates() {
  if (!currentUser.id) return;
  if (profileRealtimeChannel) void supabase.removeChannel(profileRealtimeChannel);
  profileRealtimeChannel = supabase.channel(`profiles-${currentUser.id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, ({ new: row }) => {
      if (!row?.id) return;
      if (row.id === currentUser.id) {
        currentUser.displayName = row.first_name || currentUser.displayName;
        currentUser.surname = row.last_name || '';
        currentUser.username = row.username || currentUser.username;
        currentUser.bio = row.bio || '';
        currentUser.avatarData = row.avatar_url || '';
        writeStored('meanwhile-profile', currentUser);
        updateOwnProfilePreview();
        refreshMessageAvatars();
      }
      const person = demoUsers.find(item => item.id === row.id);
      if (person) {
        person.name = [row.first_name, row.last_name].filter(Boolean).join(' ');
        person.handle = `@${row.username || 'user'}`;
        person.bio = row.bio || '';
        person.avatarData = row.avatar_url || '';
        person.avatarLabel = person.name[0] || '•';
        person.lastSeenAt = row.last_seen_at || null;
        if (row.id === activeRecipientId) {
          const online = conversationPresenceChannel && Object.values(conversationPresenceChannel.presenceState()).flat().some(meta => meta.user_id === row.id);
          setConversationPresence(Boolean(online), person.lastSeenAt);
        }
        document.querySelectorAll('[data-recipient-id]').forEach(item => {
          if (item.dataset.recipientId === row.id) setAvatarContent(item.querySelector('.avatar'), person);
        });
        refreshMessageAvatars();
        renderUserDirectory();
      }
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: row }) => {
      if (row && [row.sender_id, row.recipient_id].includes(currentUser.id)) {
        loadCloudProfiles().catch(error => console.error('Realtime chat list refresh failed:', error));
      }
    }).subscribe();
}

function setAvatarContent(element, user) {
  if (!element) return;
  element.replaceChildren();
  const fallback = user.avatarLabel || user.name?.[0] || 'К';
  const avatar = user.avatarData || '';
  let allowedStorageUrl = false;
  try {
    const imageUrl = new URL(avatar);
    const supabaseHost = new URL(SUPABASE_URL).host;
    allowedStorageUrl = imageUrl.protocol === 'https:' && imageUrl.host === supabaseHost &&
      /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/avatars\//.test(imageUrl.pathname);
  } catch {}
  const allowedDataUrl = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,/i.test(avatar);
  if (!allowedStorageUrl && !allowedDataUrl) {
    element.textContent = fallback;
    return;
  }
  const image = document.createElement('img');
  image.decoding='async';
  image.loading='lazy';
  image.src = avatar;
  image.alt = '';
  image.addEventListener('error', () => {
    if (image.parentElement === element) element.textContent = fallback;
  }, { once: true });
  element.append(image);
}
function developerMark(isDeveloperUser) {
  if (!isDeveloperUser) return null;
  const mark = document.createElement('span');
  mark.className = 'developer-mark';
  mark.title = localizedText('Этот человек является частью разработчиков Meanwhile');
  mark.setAttribute('aria-label', mark.title);
  mark.innerHTML = '<svg class="developer-tools" viewBox="0 0 24 24" aria-hidden="true"><path d="m7.2 4.2 2.4 2.4-5.3 5.3a2 2 0 0 1-2.8-2.8l5.7-4.9ZM16.8 4.2l-2.4 2.4 5.3 5.3a2 2 0 0 0 2.8-2.8l-5.7-4.9ZM7 7l10 10M17 7 7 17"/></svg><span class="developer-check" aria-hidden="true">✓</span>';
  return mark;
}
function sponsorMark(isSponsorUser) {
  if (!isSponsorUser) return null;
  const mark = document.createElement('span');
  mark.className = 'sponsor-mark';
  mark.title = 'Официальный спонсор Meanwhile';
  mark.setAttribute('aria-label', mark.title);
  mark.textContent = '✦';
  return mark;
}
function setDeveloperMark(element, isDeveloperUser) {
  if (!element) return;
  element.hidden = !isDeveloperUser;
  if (isDeveloperUser) {
    element.innerHTML = '<svg class="developer-tools" viewBox="0 0 24 24" aria-hidden="true"><path d="m7.2 4.2 2.4 2.4-5.3 5.3a2 2 0 0 1-2.8-2.8l5.7-4.9ZM16.8 4.2l-2.4 2.4 5.3 5.3a2 2 0 0 0 2.8-2.8l-5.7-4.9ZM7 7l10 10M17 7 7 17"/></svg><span class="developer-check" aria-hidden="true">✓</span>';
    element.title = localizedText('Этот человек является частью разработчиков Meanwhile');
    element.setAttribute('aria-label', element.title);
  }
}

const { load: loadNews, controls: updateFeedControls } = createFeed({
  admin:()=>isPanelAdmin, db: supabase, me: currentUser, authorPage: openUserProfile, avatar: setAvatarContent, t: localizedText,
  staff: id => isVerifiedDeveloper(id) || isVerifiedSponsor(id),
  badges(element, id) {
    if (isVerifiedDeveloper(id)) element.append(' ', developerMark(true));
    if (isVerifiedSponsor(id)) element.append(' ', sponsorMark(true));
  },
});

const adminForm = document.getElementById('grantRoleForm');
const adminUsername = document.getElementById('grantRoleUsername');
const adminNotice = document.getElementById('grantRoleNotice');
const adminRoleInputs = {
  developer: document.getElementById('grantDeveloperRole'),
  mainDeveloper: document.getElementById('grantMainDeveloperRole'),
  sponsor: document.getElementById('grantSponsorRole'),
  blocked: document.getElementById('blockUserRole'),
  deleteUser: document.getElementById('deleteUserRole'),
  grantPanel: document.getElementById('grantPanelRole'),
  revokePanel: document.getElementById('revokePanelRole'),
};
async function loadAdminTargetState() {
  if (!isPanelAdmin) return;
  const username = adminUsername.value.trim().replace(/^@/, '');
  if (!username) return;
  const { data, error } = await supabase.rpc('admin_get_user_state', { target_username: username });
  if (error) { adminNotice.textContent = 'Не удалось загрузить пользователя.'; return; }
  const target = data?.[0];
  if (!target) { adminNotice.textContent = 'Пользователь не найден.'; return; }
  adminRoleInputs.developer.checked = target.is_developer;
  adminRoleInputs.mainDeveloper.checked = target.is_main_developer;
  adminRoleInputs.sponsor.checked = target.is_sponsor;
  adminRoleInputs.blocked.checked = target.is_blocked;
  adminRoleInputs.grantPanel.checked = false;
  adminRoleInputs.revokePanel.checked = false;
  adminRoleInputs.deleteUser.checked = false;
  adminNotice.textContent = `Настройки @${target.username} загружены.${target.has_panel_access ? ' Есть доступ к панели.' : ''}`;
}
adminUsername?.addEventListener('blur', () => { void loadAdminTargetState(); });
adminRoleInputs.grantPanel?.addEventListener('change', () => { if (adminRoleInputs.grantPanel.checked) adminRoleInputs.revokePanel.checked = false; });
adminRoleInputs.revokePanel?.addEventListener('change', () => { if (adminRoleInputs.revokePanel.checked) adminRoleInputs.grantPanel.checked = false; });
adminForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!isPanelAdmin) return;
  const username = adminUsername.value.trim().replace(/^@/, '');
  const submit = adminForm.querySelector('button[type="submit"]');
  const panelAccess = adminRoleInputs.grantPanel.checked ? true : adminRoleInputs.revokePanel.checked ? false : null;
  if (adminRoleInputs.deleteUser.checked) {
    if (!window.confirm(`Удалить аккаунт @${username}? Это действие нельзя отменить.`)) return;
    submit.disabled = true;
    try {
      const { error } = await supabase.functions.invoke('admin-delete-user', { body: { username } });
      if (error) throw error;
      adminNotice.textContent = `Аккаунт @${username} удалён.`;
      adminForm.reset();
    } catch { adminNotice.textContent = 'Не удалось удалить пользователя. Проверь права и подключение.'; }
    finally { submit.disabled = false; }
    return;
  }
  submit.disabled = true;
  adminNotice.textContent = '';
  try {
    const { error } = await supabase.rpc('admin_update_user', {
      target_username: username,
      grant_developer: adminRoleInputs.developer.checked,
      grant_sponsor: adminRoleInputs.sponsor.checked,
      is_blocked: adminRoleInputs.blocked.checked,
      grant_panel_access: panelAccess,
      grant_main_developer: currentUser.id === DEVELOPER_USER_ID ? adminRoleInputs.mainDeveloper.checked : null,
    });
    if (error) throw error;
    await loadVerifiedDevelopers();
    await loadPanelAdminStatus();
    updateFeedControls();
    adminNotice.textContent = 'Изменения сохранены.';
    await loadAdminTargetState();
  } catch (error) {
    adminNotice.textContent = error.message?.includes('username_not_found') ? 'Пользователь не найден.' :
      error.message?.includes('root_only_panel_access') ? 'Только главный администратор может управлять доступом к панели.' :
      error.message?.includes('root_only_main_developer') ? 'Назначать главного разработчика может только @pre1ent.' :
      error.message?.includes('root_protected') ? 'Главный администратор защищён от блокировки и снятия значка.' :
      'Не удалось сохранить изменения. Проверь подключение и права.';
  } finally { submit.disabled = false; }
});

async function imageFileToDataUrl(file, maxSide = 1400) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', .84);
}

const profileDirectory = document.getElementById('profileDirectory');
const profileCardSlot = document.getElementById('profileCardSlot');
const userSearch = document.getElementById('userSearch');
const userSearchEmpty = document.getElementById('userSearchEmpty');
let userSearchTimer = 0;
let directoryResults = [];
let userSearchRequestId = 0;
function renderUserDirectory(users = directoryResults) {
  profileDirectory.replaceChildren();
  users.forEach(user => {
    const item = document.createElement('button');
    item.className = 'profile-directory-item';
    item.type = 'button';
    item.dataset.name = user.name.toLocaleLowerCase(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
    item.dataset.handle = user.handle.toLocaleLowerCase(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
    item.innerHTML = '<span class="directory-avatar" aria-hidden="true"></span><span class="directory-copy"><b></b><small></small></span><span class="directory-arrow" aria-hidden="true">→</span>';
    setAvatarContent(item.querySelector('.directory-avatar'), user);
    item.querySelector('.directory-avatar').hidden = !privacySettings.showAvatar;
    item.querySelector('b').textContent = user.name;
    const handle = item.querySelector('small');
    handle.textContent = user.handle;
    const mark = developerMark(user.isDeveloper || isVerifiedDeveloper(user.id));
    if (mark) handle.append(' ', mark);
    const sponsor = sponsorMark(user.isSponsor || isVerifiedSponsor(user.id));
    if (sponsor) handle.append(' ', sponsor);
    item.addEventListener('click', () => openUserProfile(user));
    profileDirectory.append(item);
  });
  userSearchEmpty.hidden = users.length > 0 || userSearch.value.trim().length < 2;
}
userSearch.addEventListener('input', () => {
  clearTimeout(userSearchTimer);
  const requestId = ++userSearchRequestId;
  const query = userSearch.value.trim().replace(/^@/, '');
  directoryResults = [];
  renderUserDirectory([]);
  if (query.length < 2 || !currentUser.id) return;
  userSearchEmpty.hidden = true;
  userSearchEmpty.textContent = localizedText('Пользователь не найден.');
  userSearchTimer = window.setTimeout(async () => {
    const { data, error } = await supabase.rpc('search_profiles', { search_username: query });
    if (requestId !== userSearchRequestId) return;
    if (error) {
      console.error('Username search failed:', error.message);
      userSearchEmpty.hidden = false;
      userSearchEmpty.textContent = localizedText('Не удалось выполнить поиск. Попробуй ещё раз.');
      return;
    }
    directoryResults = (data || []).map(profile => {
      const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
      const user = { id: profile.id, name, isDeveloper: profile.is_developer, isSponsor: profile.is_sponsor, handle: `@${profile.username}`, bio: profile.bio || '', avatarData: profile.avatar_url || '', avatarLabel: name[0] || '•', email: '', followers: 0, following: 0 };
      const existing = demoUsers.find(item => item.id === user.id);
      if (existing) Object.assign(existing, user); else demoUsers.push(user);
      return user;
    });
    renderUserDirectory(directoryResults);
  }, 220);
});
renderUserDirectory([]);

let profileOrigin = 'profile';
function openMyTimeline(origin) {
  openUserProfile({id: currentUser.id}, origin);
}
document.getElementById('myPage').onclick = () => openMyTimeline('profile');
document.getElementById('myTimeline').onclick = () => openMyTimeline('news');
async function openUserProfile(user, origin = 'profile') {
  social.leave();
  document.querySelectorAll('[data-panel]').forEach(p=>p.hidden=true);
  profileOrigin = origin;
  const own = user.id === currentUser.id;
  if (own) {
    user = {id: currentUser.id, name:[currentUser.displayName,currentUser.surname].filter(Boolean).join(' '),
      handle:'@'+currentUser.username,bio:currentUser.bio,avatarData:currentUser.avatarData,followers:0,following:0};
  } else if (!demoUsers.some(person => person.id === user.id)) demoUsers.push(user);
  document.getElementById('profilesPanel').hidden = true;
  document.getElementById('newsPanel').hidden = true;
  const page = document.getElementById('userProfilePanel');
  page.hidden = false;
  page.scrollTop = 0;
  void loadNews(user.id);
  profileCardSlot.innerHTML = `
    <article class="profile-card public-profile">
      <div class="profile-cover"></div>
      <div class="profile-person">
        <div class="profile-person-avatar" aria-hidden="true"></div>
        <div class="profile-identity"><h2></h2><p class="profile-handle-line"></p></div>
      </div>
      <p class="profile-bio"></p>
      <p class="profile-email" hidden></p>
      <div class="profile-stats">
        <p><b class="profile-follower-count" aria-live="polite"></b> подписчиков</p>
        <p><b>0</b> подписки</p>
      </div>
      <div class="profile-actions">
        <button class="profile-follow" type="button" aria-pressed="false">
          <span class="profile-follow-fill" aria-hidden="true"></span>
          <span class="profile-follow-label profile-follow-label-on">Follow</span>
          <span class="profile-follow-label profile-follow-label-off">Following</span>
        </button>
        <button class="profile-message" type="button" tabindex="-1">Message</button>
      </div>
    </article>`;

  const card = profileCardSlot.querySelector('.profile-card');
  card.querySelector('h2').textContent = user.name;
  if (own) {
    card.querySelector('.profile-actions').hidden = true;
    const edit = document.createElement('button');
    edit.className = 'edit-own';
    edit.textContent = localizedText('Редактировать профиль');
    edit.onclick = () => { showSettingsPage('my-profile'); showTab('settings'); };
    card.append(edit);
  }
  const handle = card.querySelector('.profile-handle-line');
  handle.textContent = user.handle;
  const mark = developerMark(user.isDeveloper || isVerifiedDeveloper(user.id));
  if (mark) handle.append(' ', mark);
  const sponsor = sponsorMark(user.isSponsor || isVerifiedSponsor(user.id));
  if (sponsor) handle.append(' ', sponsor);
  setAvatarContent(card.querySelector('.profile-person-avatar'), user);
  card.querySelector('.profile-bio').textContent = user.bio;
  card.querySelector('.profile-person-avatar').hidden = !privacySettings.showAvatar;
  card.querySelector('.profile-bio').hidden = !privacySettings.showBio;
  const emailLine = card.querySelector('.profile-email');
  emailLine.hidden = !privacySettings.showEmail || !user.email;
  emailLine.textContent = user.email || '';
  const counter = card.querySelector('.profile-follower-count');
  counter.textContent = user.followers.toLocaleString(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
  const follow = card.querySelector('.profile-follow');
  const messageButton = card.querySelector('.profile-message');
  messageButton.hidden = privacySettings.whoCanMessage === 'nobody';
  social.profile(user,card,own);
  let following = false;
  let followSaving = false;
  let spring = { x: 0, velocity: 0, target: 0 };
  let frame = 0;
  const [followingResult, followerCount, followingCount] = await Promise.all([
    supabase.from('follows').select('follower_id').eq('follower_id', currentUser.id).eq('following_id', user.id).maybeSingle(),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', user.id),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', user.id),
  ]);
  following = Boolean(followingResult.data);
  user.followers = followerCount.count ?? user.followers;
  user.following = followingCount.count ?? user.following;
  counter.textContent = user.followers.toLocaleString(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
  follow.setAttribute('aria-pressed', String(following));
  follow.classList.toggle('is-following', following);
  spring.target = following ? 1 : 0;

  function animateFollow() {
    cancelAnimationFrame(frame);
    let previous = performance.now();
    const render = now => {
      const dt = Math.min((now - previous) / 1000, 0.032);
      previous = now;
      const force = 300 * (spring.target - spring.x) - 22 * spring.velocity;
      spring.velocity += force * dt;
      spring.x += spring.velocity * dt;
      if (Math.abs(spring.target - spring.x) < 0.001 && Math.abs(spring.velocity) < 0.01) {
        spring.x = spring.target;
        spring.velocity = 0;
      }
      const progress = Math.max(0, Math.min(1, spring.x));
      const total = card.querySelector('.profile-actions').clientWidth;
      const half = (total - 8) / 2;
      follow.style.width = `${total + (half - total) * progress}px`;
      card.querySelector('.profile-follow-fill').style.opacity = 1 - progress;
      card.querySelector('.profile-follow-label-on').style.opacity = 1 - progress;
      card.querySelector('.profile-follow-label-on').style.transform = `translateY(${-progress * 12}px)`;
      card.querySelector('.profile-follow-label-off').style.opacity = progress;
      card.querySelector('.profile-follow-label-off').style.transform = `translateY(${(1 - progress) * 12}px)`;
      messageButton.style.width = `${half}px`;
      messageButton.style.opacity = progress;
      messageButton.style.transform = `translateX(${(1 - progress) * 24}px) scale(${0.9 + 0.1 * progress})`;
      messageButton.style.pointerEvents = following ? 'auto' : 'none';
      messageButton.tabIndex = following ? 0 : -1;
      card.querySelector('.profile-person-avatar').style.transform = `scale(${1 + Math.sin(progress * Math.PI) * 0.08})`;
      if (spring.velocity || Math.abs(spring.target - spring.x) >= 0.001) frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
  }

  card.querySelector('.profile-stats p:nth-child(2) b').textContent = user.following.toLocaleString(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
  if(own)return;
  animateFollow();

  follow.addEventListener('click', async () => {
    if (followSaving || user.id === currentUser.id) return;
    followSaving = true;
    const nextFollowing = !following;
    const request = nextFollowing
      ? supabase.from('follows').insert({ follower_id: currentUser.id, following_id: user.id })
      : supabase.from('follows').delete().eq('follower_id', currentUser.id).eq('following_id', user.id);
    const { error } = await request;
    followSaving = false;
    if (error) {
      console.error('Follow change failed:', error.message);
      return;
    }
    following = nextFollowing;
    user.followers += following ? 1 : -1;
    user.followers = Math.max(0, user.followers);
    spring.target = following ? 1 : 0;
    follow.setAttribute('aria-pressed', String(following));
    follow.classList.toggle('is-following', following);
    counter.textContent = user.followers.toLocaleString(activeLanguage === 'en' ? 'en-US' : 'ru-RU');
    counter.classList.remove('count-roll');
    void counter.offsetWidth;
    counter.classList.add('count-roll');
    animateFollow();
  });
  messageButton.addEventListener('click', async () => {
    let directChat = [...chatList.querySelectorAll('[data-recipient-id]')].find(item => item.dataset.recipientId === user.id);
    if (!directChat) {
      directChat = document.createElement('button');
      directChat.className = 'chat-item'; directChat.type = 'button'; directChat.dataset.chatKind = 'personal'; directChat.dataset.recipientId = user.id;
      directChat.dataset.chatId = `dm-${[currentUser.id, user.id].sort().join('-')}`; directChat.dataset.chat = user.name;
      directChat.innerHTML = '<span class="avatar"></span><span class="chat-copy"><b></b><small></small></span>';
      setAvatarContent(directChat.querySelector('.avatar'), user);
      directChat.querySelector('b').textContent = user.name;
      directChat.querySelector('small').textContent = user.handle;
      chatList.append(directChat); chatItems.push(directChat);
    }
    showTab('chats');
    directChat.click();
  });
}

document.getElementById('profileBack').addEventListener('click', () => showTab(profileOrigin));
async function signOut() {
  clearInterval(activityHeartbeat);
  cryptoPrivateKey = null;
  cryptoPublicKeyJwk = null;
  sessionStorage.removeItem('meanwhile-private-key');
  localStorage.removeItem('meanwhile-profile');
  show('welcomeView');
  await supabase.removeAllChannels();
  const {error} = await supabase.auth.signOut({scope:'local'});
  if (error) {
    document.getElementById('sessionRestoreNotice').hidden = false;
    message('sessionRestoreNotice', 'Не удалось выйти. Проверь подключение и повтори вход.');
    return;
  }
  location.reload();
}
document.getElementById('profileSignOutButton').addEventListener('click', signOut);

function showTab(tab) {
  social.tab(tab);
  document.getElementById('conversationPanel').hidden = true;
  document.getElementById('userProfilePanel').hidden = true;
  document.getElementById('chatListPanel').hidden = tab !== 'chats';
  document.querySelectorAll('[data-panel]').forEach(panel => {
    panel.hidden = panel.dataset.panel !== tab;
  });
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.classList.toggle('selected', button.dataset.tab === tab);
  });
  if (tab === 'chats') {
    fitChatFilters();
    selectChatFilter(activeChatFilter < 0 ? 0 : activeChatFilter, true);
  }
  if (tab === 'settings') showSettingsPage(activeSettingsPage);
  if (tab !== 'settings' && !document.getElementById('enrollForm').hidden) document.getElementById('cancelEnroll').click();
  if (tab === 'calendar') renderCalendar();
  if (tab === 'news') {
    void loadNews();
    void loadVerifiedDevelopers().then(() => {
      isDeveloper = isVerifiedDeveloper(currentUser.id);
      document.getElementById('newsAdminPanel').hidden = !isPanelAdmin;
      updateFeedControls();
    }).catch(() => message('newsNotice', 'Не удалось обновить значки.', true));
  }
  updateSnowVisibility();
}

const chatFilters = document.getElementById('chatFilters');
const chatFilterButtons = [...chatFilters.querySelectorAll('[data-chat-filter]')];
const chatFilterPill = document.getElementById('chatFilterPill');
const chatList = document.getElementById('chatList');
const chatItems = [...document.querySelectorAll('[data-chat-kind]')];
const chatEmpty = document.getElementById('chatEmpty');

function appendCreatedChat(chat) {
  const item = document.createElement('button');
  item.className = 'chat-item created-chat-item';
  item.type = 'button';
  item.dataset.chat = chat.name;
  item.dataset.chatKind = 'groups';
  item.dataset.chatId = chat.id;
  item.dataset.chatType = chat.type;
  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.textContent = chat.type === 'channel' ? '◉' : '♧';
  const copy = document.createElement('span');
  copy.className = 'chat-copy';
  const title = document.createElement('b');
  title.textContent = chat.name;
  const kind = document.createElement('small');
  kind.className = 'chat-item-type';
  kind.textContent = chat.type === 'channel' ? 'Канал' : 'Группа';
  const description = document.createElement('small');
  description.textContent = chat.description || (chat.type === 'channel' ? 'Канал создан' : 'Группа создана');
  copy.append(title, kind, description);
  item.append(avatar, copy);
  chatList.append(item);
  chatItems.push(item);
  return item;
}
createdChats.forEach(appendCreatedChat);
let activeChatFilter = -1;
let filterFrame = 0;
let previousFilterFrame = 0;
const filterEdgeA = { x: 0, velocity: 0, target: 0, stiffness: 170, damping: 19 };
const filterEdgeB = { x: 0, velocity: 0, target: 0, stiffness: 170, damping: 19 };

function fitChatFilters() {
  const style = getComputedStyle(chatFilters.parentElement);
  const available = chatFilters.parentElement.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const scale = Math.min(1, available / Math.max(1, chatFilters.offsetWidth));
  chatFilters.style.setProperty('--filter-scale', String(scale));
}

const chatQuery = document.getElementById('chatQuery');
chatQuery.oninput = () => filterChats(chatFilterButtons[activeChatFilter]?.dataset.chatFilter || 'all');
function filterChats(filter) {
  const query = chatQuery.value.trim().toLowerCase();
  let visible = 0;
  chatItems.forEach(item => {
    const matches = (filter === 'all' || item.dataset.chatKind === filter) && (item.textContent + ' ' + (item.dataset.chatHandle || '')).toLowerCase().includes(query);
    item.hidden = !matches;
    if (matches) visible++;
  });
  chatEmpty.hidden = visible > 0;
}

function selectChatFilter(index, snap = false) {
  const direction = activeChatFilter < 0 || index > activeChatFilter ? 1 : -1;
  activeChatFilter = index;
  const selected = chatFilterButtons[index];
  chatFilterButtons.forEach((button, position) => {
    const isSelected = position === index;
    button.setAttribute('aria-selected', String(isSelected));
    button.tabIndex = isSelected ? 0 : -1;
  });
  filterChats(selected.dataset.chatFilter);

  const barRect = chatFilters.getBoundingClientRect();
  const buttonRect = selected.getBoundingClientRect();
  const scale = Number(chatFilters.style.getPropertyValue('--filter-scale')) || 1;
  const left = (buttonRect.left - barRect.left) / scale;
  filterEdgeA.target = left;
  filterEdgeB.target = left + buttonRect.width / scale;
  if (direction > 0) {
    Object.assign(filterEdgeB, { stiffness: 620, damping: 40 });
    Object.assign(filterEdgeA, { stiffness: 170, damping: 19 });
  } else {
    Object.assign(filterEdgeA, { stiffness: 620, damping: 40 });
    Object.assign(filterEdgeB, { stiffness: 170, damping: 19 });
  }
  if (snap || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    filterEdgeA.x = filterEdgeA.target;
    filterEdgeB.x = filterEdgeB.target;
    filterEdgeA.velocity = 0;
    filterEdgeB.velocity = 0;
    chatFilterPill.style.transform = `translateX(${filterEdgeA.x}px)`;
    chatFilterPill.style.width = `${Math.max(0, filterEdgeB.x - filterEdgeA.x)}px`;
    return;
  }
  cancelAnimationFrame(filterFrame);
  previousFilterFrame = 0;
  const animate = now => {
    if (!previousFilterFrame) previousFilterFrame = now - 1000 / 60;
    const dt = Math.min((now - previousFilterFrame) / 1000, 0.032);
    previousFilterFrame = now;
    for (const edge of [filterEdgeA, filterEdgeB]) {
      const acceleration = edge.stiffness * (edge.target - edge.x) - edge.damping * edge.velocity;
      edge.velocity += acceleration * dt;
      edge.x += edge.velocity * dt;
      if (Math.abs(edge.target - edge.x) < 0.1 && Math.abs(edge.velocity) < 1) {
        edge.x = edge.target;
        edge.velocity = 0;
      }
    }
    chatFilterPill.style.transform = `translateX(${filterEdgeA.x.toFixed(2)}px)`;
    chatFilterPill.style.width = `${Math.max(0, filterEdgeB.x - filterEdgeA.x).toFixed(2)}px`;
    const moving = [filterEdgeA, filterEdgeB].some(edge =>
      Math.abs(edge.target - edge.x) >= 0.1 || Math.abs(edge.velocity) >= 1
    );
    if (moving) filterFrame = requestAnimationFrame(animate);
  };
  filterFrame = requestAnimationFrame(animate);
}

chatFilterButtons.forEach((button, index) => {
  button.addEventListener('click', () => selectChatFilter(index));
  button.addEventListener('keydown', event => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % chatFilterButtons.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + chatFilterButtons.length) % chatFilterButtons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = chatFilterButtons.length - 1;
    else return;
    event.preventDefault();
    chatFilterButtons[next].focus();
    selectChatFilter(next);
  });
});
document.getElementById('chatListPanel').addEventListener('transitionend', event => {
  if (event.propertyName === 'padding-left' && activeChatFilter >= 0) {
    fitChatFilters();
    selectChatFilter(activeChatFilter, true);
  }
});
window.addEventListener('resize', () => {
  fitChatFilters();
  if (activeChatFilter >= 0) selectChatFilter(activeChatFilter, true);
});

const settingsTabs = [...document.querySelectorAll('[data-settings-tab]')];
let activeSettingsPage = 'my-profile';
function showSettingsPage(page) {
  if (page !== 'security' && !document.getElementById('enrollForm').hidden) document.getElementById('cancelEnroll').click();
  activeSettingsPage = page;
  document.querySelectorAll('[data-settings-content]').forEach(section => {
    section.hidden = section.dataset.settingsContent !== page;
  });
  settingsTabs.forEach(tab => {
    const selected = tab.dataset.settingsTab === page;
    tab.classList.toggle('selected', selected);
    tab.setAttribute('aria-selected', String(selected));
  });
}
settingsTabs.forEach(tab => tab.addEventListener('click', () => showSettingsPage(tab.dataset.settingsTab)));
showSettingsPage(activeSettingsPage);

let appearanceSettings = { wallpaper: 'rose', customWallpaper: '', ...readStored('meanwhile-appearance', {}) };
function applyChatWallpaper() {
  const conversation = document.getElementById('conversationPanel');
  const key = appearanceSettings.customWallpaper ? 'custom' : appearanceSettings.wallpaper;
  conversation.dataset.wallpaper = key;
  conversation.style.backgroundImage = appearanceSettings.customWallpaper ? `linear-gradient(rgba(37,25,31,.48),rgba(37,25,31,.58)),url("${appearanceSettings.customWallpaper}")` : '';
  document.querySelectorAll('[data-chat-wallpaper]').forEach(button => {
    const selected = !appearanceSettings.customWallpaper && button.dataset.chatWallpaper === appearanceSettings.wallpaper;
    button.setAttribute('aria-pressed', String(selected));
  });
}
document.querySelectorAll('[data-chat-wallpaper]').forEach(button => button.addEventListener('click', () => {
  appearanceSettings = { ...appearanceSettings, wallpaper: button.dataset.chatWallpaper, customWallpaper: '' };
  writeStored('meanwhile-appearance', appearanceSettings);
  applyChatWallpaper();
}));
applyChatWallpaper();

const profileFormFields = {
  displayName: document.getElementById('profileDisplayName'),
  surname: document.getElementById('profileSurname'),
  username: document.getElementById('profileUsername'),
  bio: document.getElementById('profileBio'),
};
function updateOwnProfilePreview() {
  const fullName = [currentUser.displayName, currentUser.surname].filter(Boolean).join(' ');
  document.getElementById('ownNamePreview').textContent = fullName;
  document.getElementById('ownHandlePreview').textContent = `@${currentUser.username}`;
  setDeveloperMark(document.getElementById('ownDeveloperMark'), isVerifiedDeveloper(currentUser.id));
  setAvatarContent(document.getElementById('ownAvatarPreview'), { avatarLabel: currentUser.displayName?.[0] || 'К', avatarData: currentUser.avatarData || '' });
  document.getElementById('ownAvatarPreview').hidden = !privacySettings.showAvatar;
  const bioPreview = document.getElementById('ownBioPreview');
  bioPreview.textContent = currentUser.bio;
  bioPreview.hidden = !privacySettings.showBio || !currentUser.bio;
  const emailPreview = document.getElementById('ownEmailPreview');
  emailPreview.textContent = currentUser.email;
  emailPreview.hidden = !privacySettings.showEmail || !currentUser.email;
  renderCompanionCats();
}
function fillProfileForm() {
  profileFormFields.displayName.value = currentUser.displayName;
  profileFormFields.surname.value = currentUser.surname;
  profileFormFields.username.value = currentUser.username;
  profileFormFields.bio.value = currentUser.bio;
  updateOwnProfilePreview();
}
fillProfileForm();
document.getElementById('profileEditForm').addEventListener('submit', async event => {
  event.preventDefault();
  const username = profileFormFields.username.value.trim().replace(/^@/, '').toLowerCase();
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    profileFormFields.username.setCustomValidity('Используй 3–24 латинских символа, цифры или _.');
    profileFormFields.username.reportValidity();
    return;
  }
  profileFormFields.username.setCustomValidity('');
  const previousProfile = {
    displayName: currentUser.displayName,
    surname: currentUser.surname,
    username: currentUser.username,
    bio: currentUser.bio,
  };
  currentUser.displayName = profileFormFields.displayName.value.trim();
  currentUser.surname = profileFormFields.surname.value.trim();
  currentUser.username = username;
  currentUser.bio = profileFormFields.bio.value.trim();
  const saveError = await saveCloudProfile();
  const saveNotice = document.getElementById('profileSaveNotice');
  if (saveError) {
    Object.assign(currentUser, previousProfile);
    fillProfileForm();
    saveNotice.textContent = saveError.code === '23505'
      ? 'Этот юзернейм уже занят. Попробуй другой.'
      : 'Не удалось сохранить профиль. Проверь подключение и попробуй ещё раз.';
    return;
  }
  writeStored('meanwhile-profile', currentUser);
  Object.assign(demoUsers[0], {
    name: [currentUser.displayName, currentUser.surname].filter(Boolean).join(' '),
    handle: `@${currentUser.username}`,
    bio: currentUser.bio,
    email: currentUser.email,
    avatarLabel: currentUser.displayName[0] || 'К',
    avatarData: currentUser.avatarData || '',
  });
  renderUserDirectory();
  updateOwnProfilePreview();
  refreshMessageAvatars();
  saveNotice.textContent = 'Профиль сохранён.';
});
profileFormFields.username.addEventListener('input', () => profileFormFields.username.setCustomValidity(''));

const avatarPicker = document.getElementById('avatarPicker');
document.getElementById('chooseAvatarButton').addEventListener('click', () => avatarPicker.click());
avatarPicker.addEventListener('change', async () => {
  const file=avatarPicker.files[0];
  avatarPicker.value='';
  if (!file)return;
  {
      const previousAvatar = currentUser.avatarData || '';
      try {
        const avatarData = await social.crop(file);
        if(!avatarData)return;
        const blob = await (await fetch(avatarData)).blob();
        const objectPath = `${currentUser.id}/avatar-${Date.now()}.jpg`;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(objectPath, blob, {
          contentType: 'image/jpeg', cacheControl: '3600', upsert: true,
        });
        if (uploadError) throw uploadError;
        const { data: publicUrl } = supabase.storage.from('avatars').getPublicUrl(objectPath);
        currentUser.avatarData = publicUrl.publicUrl;
        const profileError = await saveCloudProfile();
        if (profileError) throw profileError;
      } catch (error) {
        currentUser.avatarData = previousAvatar;
        alert("Не удалось сохранить аватарку");
        message('profileSaveNotice', `Не удалось сохранить аватарку для других пользователей: ${error.message}`, true);
        return;
      }
      writeStored('meanwhile-profile', currentUser);
      demoUsers[0].avatarData = currentUser.avatarData;
      social.refreshAvatar();
      updateOwnProfilePreview();
      renderUserDirectory();
      refreshMessageAvatars();
    }
});

const wallpaperPicker = document.getElementById('wallpaperPicker');
document.getElementById('chooseWallpaperButton').addEventListener('click', () => wallpaperPicker.click());
wallpaperPicker.addEventListener('change', () => {
  if (wallpaperPicker.files?.length) openMediaPreview(wallpaperPicker.files, {
    title: 'Проверь фон чата', holdLabel: 'Удерживай, чтобы применить',
    onConfirm: async file => {
      appearanceSettings = { ...appearanceSettings, wallpaper: 'custom', customWallpaper: await imageFileToDataUrl(file) };
      writeStored('meanwhile-appearance', appearanceSettings);
      applyChatWallpaper();
    },
  });
  wallpaperPicker.value = '';
});
document.getElementById('resetWallpaperButton').addEventListener('click', () => {
  appearanceSettings = { ...appearanceSettings, wallpaper: 'rose', customWallpaper: '' };
  writeStored('meanwhile-appearance', appearanceSettings);
  applyChatWallpaper();
});

const privacyControls = {
  phoneNumber: document.getElementById('privacyPhoneNumber'),
  lastSeen: document.getElementById('privacyLastSeen'),
  photos: document.getElementById('privacyPhotos'),
  forwarded: document.getElementById('privacyForwarded'),
  calls: document.getElementById('privacyCalls'),
  voice: document.getElementById('privacyVoice'),
  whoCanMessage: document.getElementById('whoCanMessageSetting'),
  birthday: document.getElementById('privacyBirthday'),
  gifts: document.getElementById('privacyGifts'),
  bio: document.getElementById('privacyBio'),
  music: document.getElementById('privacyMusic'),
  invites: document.getElementById('privacyInvites'),
  email: document.getElementById('privacyEmail'),
};
Object.entries(privacyControls).forEach(([key, control]) => { control.value = privacySettings[key] || 'nobody'; });
function savePrivacySettings() {
  privacySettings = Object.fromEntries(Object.entries(privacyControls).map(([key, control]) => [key, control.value]));
  privacySettings.showEmail = privacySettings.email !== 'nobody';
  privacySettings.showAvatar = privacySettings.photos !== 'nobody';
  privacySettings.showBio = privacySettings.bio !== 'nobody';
  writeStored('meanwhile-privacy', privacySettings);
  renderUserDirectory();
  updateOwnProfilePreview();
}
Object.values(privacyControls).forEach(control => control.addEventListener('change', savePrivacySettings));

const languageSetting = document.getElementById('languageSetting');
const regionSetting = document.getElementById('regionSetting');
languageSetting.value = generalSettings.language;
regionSetting.value = generalSettings.region;
function saveGeneralSettings() {
  generalSettings = { language: languageSetting.value, region: regionSetting.value };
  writeStored('meanwhile-general', generalSettings);
  applyAppLanguage(generalSettings.language);
  renderUserDirectory();
  renderCalendar();
  renderReminders();
  renderPersonalChatPet();
}
languageSetting.addEventListener('change', saveGeneralSettings);
regionSetting.addEventListener('change', saveGeneralSettings);
document.querySelector('[data-open-calendar]').addEventListener('click', () => showTab('calendar'));

const snowLayer = document.getElementById('snowLayer');
const snowToggle = document.getElementById('snowToggle');
snowToggle.checked = snowEnabled;
function makeSnowflakes() {
  if (snowLayer.childElementCount) return;
  for (let i = 0; i < 30; i++) {
    const flake = document.createElement('span');
    flake.className = 'snowflake';
    flake.textContent = '•';
    flake.style.setProperty('--snow-left', `${Math.random() * 100}%`);
    flake.style.setProperty('--snow-size', `${3 + Math.random() * 6}px`);
    flake.style.setProperty('--snow-duration', `${7 + Math.random() * 9}s`);
    flake.style.setProperty('--snow-delay', `${-Math.random() * 16}s`);
    flake.style.setProperty('--snow-drift', `${Math.round(Math.random() * 100 - 50)}px`);
    snowLayer.append(flake);
  }
}
function updateSnowVisibility() {
  if (!snowLayer) return;
  const appIsVisible = !document.getElementById('appView').hidden;
  const chatsAreVisible = !document.getElementById('chatListPanel').hidden || !document.getElementById('conversationPanel').hidden;
  const shouldSnow = snowEnabled && appIsVisible && chatsAreVisible;
  snowLayer.hidden = !shouldSnow;
  if (shouldSnow) makeSnowflakes();
}
snowToggle.addEventListener('change', () => {
  snowEnabled = snowToggle.checked;
  writeStored('meanwhile-snow', snowEnabled);
  updateSnowVisibility();
});

const calendarDays = document.getElementById('calendarDays');
const calendarMonth = document.getElementById('calendarMonth');
const reminderList = document.getElementById('reminderList');
const reminderEmpty = document.getElementById('reminderEmpty');
const reminderText = document.getElementById('reminderText');
let calendarCursor = new Date();
calendarCursor.setDate(1);
let selectedDateKey = dateKey(new Date());
if (!Array.isArray(reminders)) reminders = [];
function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function dateFromKey(key) { return new Date(`${key}T12:00:00`); }
function renderCalendar() {
  calendarMonth.textContent = calendarCursor.toLocaleDateString(activeLanguage === 'en' ? 'en-US' : 'ru-RU', { month: 'long', year: 'numeric' });
  calendarDays.replaceChildren();
  const firstDay = (new Date(calendarCursor.getFullYear(), calendarCursor.getMonth(), 1).getDay() + 6) % 7;
  const daysInMonth = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + 1, 0).getDate();
  const todayKey = dateKey(new Date());
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
  for (let cell = 0; cell < totalCells; cell++) {
    const dayNumber = cell - firstDay + 1;
    if (dayNumber < 1 || dayNumber > daysInMonth) {
      const empty = document.createElement('span');
      empty.className = 'calendar-day-empty';
      calendarDays.append(empty);
      continue;
    }
    const day = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth(), dayNumber);
    const key = dateKey(day);
    const button = document.createElement('button');
    button.className = 'calendar-day';
    button.type = 'button';
    button.textContent = String(dayNumber);
    button.setAttribute('aria-label', day.toLocaleDateString(activeLanguage === 'en' ? 'en-US' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }));
    button.setAttribute('aria-pressed', String(key === selectedDateKey));
    if (key === selectedDateKey) button.classList.add('selected');
    if (key === todayKey) button.classList.add('today');
    if (reminders.some(reminder => reminder.date === key)) button.classList.add('has-reminder');
    button.addEventListener('click', () => {
      selectedDateKey = key;
      renderCalendar();
      renderReminders();
    });
    calendarDays.append(button);
  }
  renderReminders();
}
function renderReminders() {
  const selectedDate = dateFromKey(selectedDateKey);
  document.getElementById('selectedDateTitle').textContent = selectedDate.toLocaleDateString(activeLanguage === 'en' ? 'en-US' : 'ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  reminderList.replaceChildren();
  const todaysReminders = reminders.filter(reminder => reminder.date === selectedDateKey);
  reminderEmpty.hidden = todaysReminders.length > 0;
  todaysReminders.forEach(reminder => {
    const item = document.createElement('li');
    item.className = 'reminder-item';
    const text = document.createElement('span');
    text.textContent = reminder.text;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Удалить напоминание');
    remove.addEventListener('click', () => {
      reminders = reminders.filter(entry => entry.id !== reminder.id);
      writeStored('meanwhile-reminders', reminders);
      renderCalendar();
    });
    item.append(text, remove);
    reminderList.append(item);
  });
}
document.getElementById('calendarPrevious').addEventListener('click', () => {
  calendarCursor.setMonth(calendarCursor.getMonth() - 1);
  renderCalendar();
});
document.getElementById('calendarNext').addEventListener('click', () => {
  calendarCursor.setMonth(calendarCursor.getMonth() + 1);
  renderCalendar();
});
document.getElementById('reminderForm').addEventListener('submit', event => {
  event.preventDefault();
  const text = reminderText.value.trim();
  if (!text) return;
  reminders.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, date: selectedDateKey, text });
  writeStored('meanwhile-reminders', reminders);
  reminderText.value = '';
  renderCalendar();
});
renderCalendar();

document.querySelectorAll('.spring-input input').forEach(input => {
  const wrapper = input.closest('.spring-input');
  const mirror = wrapper.querySelector('.spring-mirror');
  let rendered = '';
  let characters = [];
  function drawLetters() {
    const value = input.value;
    if (value === rendered) return;
    let prefix = 0;
    while (prefix < rendered.length && prefix < value.length && rendered[prefix] === value[prefix]) prefix++;
    let suffix = 0;
    while (suffix < rendered.length - prefix && suffix < value.length - prefix && rendered[rendered.length - 1 - suffix] === value[value.length - 1 - suffix]) suffix++;

    const removed = characters.splice(prefix, rendered.length - prefix - suffix);
    const positions = removed.map(span => span.offsetLeft);
    removed.forEach((span, index) => {
      span.style.left = positions[index] + 'px';
      span.style.top = span.offsetTop + 'px';
      span.classList.remove('spring-in');
      span.classList.add('spring-out');
      setTimeout(() => span.remove(), 340);
    });
    const inserted = [...value.slice(prefix, value.length - suffix)].map((character, offset) => {
      const span = document.createElement('span');
      span.className = 'spring-char spring-in';
      span.textContent = character === ' ' ? '\u00a0' : character;
      span.style.setProperty('--delay', `${Math.min(offset, 30) * 18}ms`);
      return span;
    });
    const reference = characters[prefix] || null;
    inserted.forEach(span => mirror.insertBefore(span, reference));
    characters.splice(prefix, 0, ...inserted);
    rendered = value;
    const placeholder = mirror.querySelector('.spring-placeholder');
    if (placeholder) placeholder.hidden = Boolean(value);
  }
  input.addEventListener('focus', () => wrapper.classList.add('focused'));
  input.addEventListener('blur', () => wrapper.classList.remove('focused'));
  function syncEmail() {
    drawLetters();
    mirror.scrollLeft = input.scrollLeft;
    requestAnimationFrame(() => { mirror.scrollLeft = input.scrollLeft; });
  }
  for (const name of ['input', 'change', 'focus', 'scroll']) input.addEventListener(name, syncEmail);
  window.addEventListener('pageshow', syncEmail);
  syncEmail();
  wrapper.classList.add('mirror-active');
});

const otpInput = document.getElementById('code');
function syncCode() {
  const value = otpInput.value.replace(/\D/g, '').slice(0, 8);
  if (otpInput.value !== value) otpInput.value = value;
  let delay = 0;
  const digits = document.querySelectorAll('.otp-digit');
  [...digits].forEach((digit, index) => {
    const next = value[index] || '';
    const previous = digit.querySelector('.otp-char:not(.otp-char-out)');
    if ((previous?.dataset.value || '') !== next) {
      if (previous) {
        previous.classList.remove('otp-char-in');
        previous.classList.add('otp-char-out');
        window.setTimeout(() => previous.remove(), 300);
      }
      if (next) {
        const character = document.createElement('span');
        character.className = 'otp-char otp-char-in';
        character.style.animationDelay = (delay++ * 35) + 'ms';
        character.dataset.value = next;
        character.textContent = next;
        digit.append(character);
      }
    }
    digit.classList.toggle('active', index === Math.min(value.length, 7));
  });
}
otpInput.addEventListener('paste', event => {
  const digits = event.clipboardData?.getData('text').replace(/\D/g, '');
  if (digits?.length !== 8) return;
  event.preventDefault();
  otpInput.value = digits;
  syncCode();
});
for (const name of ['input', 'change', 'focus']) otpInput.addEventListener(name, syncCode);
window.addEventListener('pageshow', syncCode);
syncCode();
otpInput.parentElement.classList.add('mirror-active');

const createChatDialog = document.getElementById('createChatDialog');
const createChatForm = document.getElementById('createChatForm');
const newChatType = document.getElementById('newChatType');
const newChatName = document.getElementById('newChatName');
const newChatDescription = document.getElementById('newChatDescription');
function updateNewChatHint() {
  document.getElementById('newChatHint').textContent = newChatType.value === 'channel'
    ? 'Канал — место для публикаций и объявлений.'
    : 'Группа — общий чат, где участники могут переписываться.';
}
document.getElementById('createChatButton').addEventListener('click', () => {
  createChatDialog.showModal();
  newChatName.focus();
});
document.getElementById('closeCreateChat').addEventListener('click', () => createChatDialog.close());
newChatType.addEventListener('change', updateNewChatHint);
createChatDialog.addEventListener('click', event => {
  if (event.target === createChatDialog) createChatDialog.close();
});
createChatForm.addEventListener('submit', event => {
  event.preventDefault();
  const name = newChatName.value.trim();
  if (!name) return;
  const chat = {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: newChatType.value,
    name,
    description: newChatDescription.value.trim(),
  };
  createdChats.push(chat);
  writeStored('meanwhile-chats', createdChats);
  appendCreatedChat(chat);
  createChatForm.reset();
  updateNewChatHint();
  createChatDialog.close();
  const groupsIndex = chatFilterButtons.findIndex(button => button.dataset.chatFilter === 'groups');
  if (groupsIndex >= 0) selectChatFilter(groupsIndex);
});

const conversationMessages = document.getElementById('messages');
conversationMessages.querySelectorAll('.bubble').forEach(bubble => {
  addMessageMeta(bubble, {
    time: bubble.dataset.time,
    outgoing: bubble.classList.contains('mine'),
    read: bubble.dataset.read === 'true',
  });
});
const initialConversationMessages = [...conversationMessages.children].map(item => item.cloneNode(true));
const conversationPresence = document.getElementById('conversationPresence');
let joinCall;
const callMarker=/\n\[mw-call:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\]$/i;
async function inviteToCall(c,pending){
  const joinUrl=new URL(window.location.href);
  joinUrl.searchParams.set('mwJoin',c.id);
  joinUrl.searchParams.set('mwFrom',c.me);
  const text=(c.video?'Видеозвонок':'Аудиозвонок')+' · Присоединяйся, пока вызов идёт. Ссылка: '+joinUrl.toString()+'\n[mw-call:'+c.id+']';
  const encrypted=await encryptChatMessage(text,c.peer);
  if(!pending()||c.me!==currentUser.id)return;
  const {data,error}=await supabase.from('messages').insert({
    sender_id:c.me,recipient_id:c.peer,body:'[encrypted]',...encrypted
  }).select('id,sender_id,recipient_id,body,ciphertext,nonce,encrypted_keys,created_at').single();
  if(error)throw error;
  if(activeRecipientId===c.peer)await appendCloudMessage(data);
}
async function appendCloudMessage(row) {
  if (renderedCloudMessageIds.has(row.id)) return;
  renderedCloudMessageIds.add(row.id);
  const outgoing = row.sender_id === currentUser.id;
  const bubble = document.createElement('p');
  bubble.className = outgoing ? 'bubble mine' : 'bubble';
  const content=String(await decryptChatMessage(row) || '');
  if(activeRecipientId!==(outgoing?row.recipient_id:row.sender_id))return;
  const invite=content.match(callMarker);
  const linkMatch=invite&&content.match(/https?:\/\/[^\s]+/);
  bubble.textContent=content.replace(callMarker,'').replace(linkMatch?.[0]||'','').trim();
  if(linkMatch){
    const link=document.createElement('a');
    link.href=linkMatch[0];
    link.textContent='Открыть ссылку на звонок';
    link.target='_blank';
    link.rel='noopener';
    link.style.cssText='display:block;margin-top:8px;color:#ffe0ef;text-decoration:underline;overflow-wrap:anywhere';
    bubble.append(link);
  }
  if(invite&&!outgoing&&joinCall){
    const button=document.createElement('button');
    button.type='button';
    button.style.cssText='margin-top:8px;padding:12px;border:0;border-radius:20px;background:#ff80b8;color:#210817;font:inherit;font-weight:700;cursor:pointer';
    button.textContent='Присоединиться';
    button.onclick=()=>joinCall(row.sender_id,invite[1],button);
    bubble.append(button);
  }
  addMessageMeta(bubble, { outgoing, sentAt: new Date(row.created_at) });
  conversationMessages.append(bubble);
  bubble.scrollIntoView({ block: 'end' });
}
async function openRealtimeChat(recipientId) {
  if (activeRealtimeChannel) await supabase.removeChannel(activeRealtimeChannel);
  renderedCloudMessageIds.clear();
  const { data, error } = await supabase.from('messages').select('id,sender_id,recipient_id,body,ciphertext,nonce,encrypted_keys,created_at')
    .or(`and(sender_id.eq.${currentUser.id},recipient_id.eq.${recipientId}),and(sender_id.eq.${recipientId},recipient_id.eq.${currentUser.id})`)
    .order('created_at', { ascending: true });
  conversationMessages.replaceChildren();
  if (error) { console.error('Messages load failed:', error.message); return; }
  for (const row of (data || [])) await appendCloudMessage(row);
  activeRealtimeChannel = supabase.channel(`dm-${[currentUser.id, recipientId].sort().join('-')}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
      const row = payload.new;
      if (activeRecipientId === recipientId && [row.sender_id, row.recipient_id].includes(currentUser.id) && [row.sender_id, row.recipient_id].includes(recipientId)) appendCloudMessage(row);
    }).subscribe();
  const chatChannelId = [currentUser.id, recipientId].sort().join('-');
  if (conversationPresenceChannel) await supabase.removeChannel(conversationPresenceChannel);
  conversationPresenceChannel = supabase.channel(`dm-presence-${chatChannelId}`, {
    config: { presence: { key: currentUser.id } },
  }).on('presence', { event: 'sync' }, () => {
    const states = conversationPresenceChannel.presenceState();
    const isOnline = Object.values(states).flat().some(meta => meta.user_id === recipientId);
    const person = demoUsers.find(item => item.id === recipientId);
    setConversationPresence(isOnline, person?.lastSeenAt);
  }).subscribe(status => {
    if (status === 'SUBSCRIBED') void conversationPresenceChannel.track({ user_id: currentUser.id, online_at: new Date().toISOString() });
  });
  const person = demoUsers.find(item => item.id === recipientId);
  setConversationPresence(false, person?.lastSeenAt);
}
chatList.addEventListener('click', async event => {
  const button = event.target.closest('[data-chat]');
  if (!button || !chatList.contains(button)) return;
  if (conversationPresenceChannel) { await supabase.removeChannel(conversationPresenceChannel); conversationPresenceChannel = null; }
  if (activeRealtimeChannel) { await supabase.removeChannel(activeRealtimeChannel); activeRealtimeChannel = null; }
  const createdChat = createdChats.find(chat => chat.id === button.dataset.chatId);
  document.getElementById('activeChatName').textContent = button.dataset.chat;
  activeConversationId = createdChat?.id || button.dataset.chatId || button.dataset.chat || 'conversation';
  activeConversationIsPersonal = button.dataset.chatKind === 'personal';
  activeRecipientId = button.dataset.recipientId || null;
  const chatUser = demoUsers.find(user => user.id === activeRecipientId);
  const conversationAvatar = document.getElementById('activeChatAvatar');
  if (chatUser) {
    setAvatarContent(conversationAvatar, chatUser);
    conversationAvatar.hidden = false;
  } else {
    conversationAvatar.replaceChildren();
    conversationAvatar.textContent = createdChat ? (createdChat.type === 'channel' ? '▤' : '♧') : '★';
    conversationAvatar.hidden = false;
  }
  const handleLine = document.getElementById('activeChatHandleLine');
  handleLine.hidden = !chatUser?.handle;
  document.getElementById('activeChatHandle').textContent = chatUser?.handle || '';
  setDeveloperMark(document.getElementById('activeChatDeveloperMark'), Boolean(chatUser?.isDeveloper || isVerifiedDeveloper(chatUser?.id)));
  if (createdChat) {
    conversationMessages.replaceChildren();
    const note = createMessageBubble(createdChat.description || (createdChat.type === 'channel' ? 'Канал создан. Здесь будут публикации.' : 'Группа создана. Напиши первое сообщение.'));
    conversationMessages.append(note);
    conversationPresence.textContent = createdChat.type === 'channel' ? 'канал' : 'группа';
  } else {
    if (activeRecipientId && currentUser.id) await openRealtimeChat(activeRecipientId);
    else {
      conversationMessages.replaceChildren(...initialConversationMessages.map(item => item.cloneNode(true)));
      conversationPresence.textContent = localizedText('Избранное');
    }
  }
  refreshMessageAvatars(conversationMessages);
  document.getElementById('chatListPanel').hidden = true;
  document.getElementById('conversationPanel').hidden = false;
  chatPetNameForm.hidden = true;
  renderPersonalChatPet();
  updateSnowVisibility();
});
document.getElementById('backToChats').addEventListener('click', () => {
  if (activeRealtimeChannel) { supabase.removeChannel(activeRealtimeChannel); activeRealtimeChannel = null; }
  document.getElementById('conversationPanel').hidden = true;
  document.getElementById('chatListPanel').hidden = false;
  updateSnowVisibility();
});
function returnToChatList() {
  if (document.getElementById('conversationPanel').hidden) return;
  if (activeRealtimeChannel) { void supabase.removeChannel(activeRealtimeChannel); activeRealtimeChannel = null; }
  document.getElementById('conversationPanel').hidden = true;
  document.getElementById('chatListPanel').hidden = false;
  updateSnowVisibility();
}
let chatSwipeStart = null;
document.getElementById('conversationPanel').addEventListener('touchstart', event => {
  if (event.touches.length !== 1 || event.target.closest('input,textarea,button,select,a,dialog')) return;
  const touch = event.touches[0];
  chatSwipeStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });
document.getElementById('conversationPanel').addEventListener('touchend', event => {
  if (!chatSwipeStart || event.changedTouches.length !== 1) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - chatSwipeStart.x;
  const dy = touch.clientY - chatSwipeStart.y;
  chatSwipeStart = null;
  if (window.matchMedia('(max-width: 700px)').matches && dx > 85 && Math.abs(dx) > Math.abs(dy) * 1.25) returnToChatList();
}, { passive: true });
document.getElementById('messageForm').addEventListener('submit', async event => {
  event.preventDefault();
  const field = document.getElementById('messageInput');
  const value = field.value.trim();
  if (!value) return;
  let bubble;
  if (activeRecipientId && currentUser.id) {
    const recipient = activeRecipientId;
    let encrypted;
    try { encrypted = await encryptChatMessage(value, recipient); }
    catch (cryptoError) { message('recordingHint', `Не отправлено: ${cryptoError.message}`, true); document.getElementById('recordingHint').hidden = false; return; }
    const { data, error } = await supabase.from('messages').insert({ sender_id: currentUser.id, recipient_id: recipient, body: '[encrypted]', ...encrypted }).select('id,sender_id,recipient_id,body,ciphertext,nonce,encrypted_keys,created_at').single();
    if (error) { message('recordingHint', `Не отправлено: ${error.message}`, true); document.getElementById('recordingHint').hidden = false; return; }
    document.getElementById('recordingHint').hidden=true;
    if (recipient !== activeRecipientId || renderedCloudMessageIds.has(data.id)) {
      if (field.value === value && recipient === activeRecipientId) field.value = '';
      return;
    }
    bubble = createMessageBubble(value, { outgoing: true });
    bubble.dataset.cloudMessageId = data.id;
    renderedCloudMessageIds.add(data.id);
    document.getElementById('messages').append(bubble);
  } else {
    bubble = createMessageBubble(value, { outgoing: true });
    document.getElementById('messages').append(bubble);
  }
  field.value = '';
  bubble.scrollIntoView({ behavior: 'smooth', block: 'end' });
});

// Goo-меню вложений: пружинная физика использует stiffness/damping из описания компонента.
const attachmentMenu = document.getElementById('attachmentMenu');
const attachmentToggle = document.getElementById('attachmentToggle');
const attachmentActions = [...attachmentMenu.querySelectorAll('.goo-action')];
const attachmentBlobs = [...attachmentMenu.querySelectorAll('.goo-blob')];
const attachmentPoints = [{ x: 35, y: 25 }, { x: 135, y: 25 }, { x: -20, y: 75 }, { x: 90, y: 105 }, { x: 190, y: 75 }];
const attachmentSprings = attachmentActions.map((button, index) => ({
  button, blob: attachmentBlobs[index], x: 30, y: 145, vx: 0, vy: 0, opacity: 0,
}));
let attachmentMenuOpen = false;
let attachmentFrame = 0;
let activeRecorder = null;
let activeRecordingStream = null;
let recordedChunks = [];
const recordingHint = document.getElementById('recordingHint');

function setAttachmentMenu(open) {
  attachmentMenuOpen = open;
  attachmentMenu.classList.toggle('is-open', open);
  attachmentMenu.setAttribute('aria-hidden', String(!open));
  attachmentMenu.inert = !open;
  attachmentToggle.setAttribute('aria-expanded', String(open));
  attachmentToggle.setAttribute('aria-label', open ? 'Закрыть вложения' : 'Открыть вложения');
  attachmentActions.forEach(button => { button.tabIndex = open ? 0 : -1; });
  if (open && !attachmentFrame) attachmentFrame = requestAnimationFrame(stepAttachmentMenu);
  if (!open && attachmentSprings.every(item => item.opacity < .02)) {
    cancelAnimationFrame(attachmentFrame);
    attachmentFrame = 0;
  }
}

function stepAttachmentMenu() {
  const dt = 1 / 60;
  let moving = false;
  attachmentSprings.forEach((item, index) => {
    const point = attachmentPoints[index];
    const targetX = attachmentMenuOpen ? 30 + point.x : 30;
    const targetY = attachmentMenuOpen ? point.y : 145;
    const stiffness = attachmentMenuOpen ? 230 : 520;
    const damping = attachmentMenuOpen ? 15 : 34;
    item.vx += ((targetX - item.x) * stiffness - item.vx * damping) * dt;
    item.vy += ((targetY - item.y) * stiffness - item.vy * damping) * dt;
    item.x += item.vx * dt;
    item.y += item.vy * dt;
    const distance = Math.hypot(item.x - 30, item.y - 145);
    const targetOpacity = attachmentMenuOpen ? Math.max(0, Math.min(1, (distance - 10) / 42)) : 0;
    item.opacity += (targetOpacity - item.opacity) * Math.min(1, dt * 18);
    const speed = Math.hypot(item.vx, item.vy);
    const stretch = 1 + Math.min(speed / 2200, .22);
    const angle = Math.atan2(item.vy, item.vx) * 180 / Math.PI;
    const transform = `translate(${item.x - 30}px, ${item.y - 145}px) rotate(${angle}deg) scale(${stretch}, ${1 / stretch})`;
    item.button.style.transform = transform;
    item.blob.style.transform = transform;
    item.button.style.opacity = item.opacity;
    item.button.style.pointerEvents = attachmentMenuOpen && item.opacity > .55 ? 'auto' : 'none';
    if (Math.abs(targetX - item.x) > .2 || Math.abs(targetY - item.y) > .2 || speed > 3 || Math.abs(targetOpacity - item.opacity) > .02) moving = true;
  });
  if (moving || attachmentMenuOpen) attachmentFrame = requestAnimationFrame(stepAttachmentMenu);
  else attachmentFrame = 0;
}

attachmentToggle.addEventListener('click', () => setAttachmentMenu(!attachmentMenuOpen));
document.addEventListener('pointerdown', event => {
  if (attachmentMenuOpen && !document.getElementById('composerWrap').contains(event.target)) setAttachmentMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && attachmentMenuOpen) setAttachmentMenu(false);
});

function showAttachmentNotice(text) {
  recordingHint.textContent = text;
  recordingHint.hidden = false;
  window.clearTimeout(showAttachmentNotice.timer);
  showAttachmentNotice.timer = window.setTimeout(() => {
    if (!activeRecorder) recordingHint.hidden = true;
  }, 3500);
}

function appendRichMessage(label, node) {
  const bubble = createMessageBubble(label, { outgoing: true });
  bubble.querySelector('.message-content').replaceChildren(node);
  conversationMessages.append(bubble);
  bubble.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return bubble;
}

const mediaPreviewDialog = document.getElementById('mediaPreviewDialog');
// Keep the shared confirmation dialog outside hidden panels so avatar and wallpaper previews can open from Settings.
document.body.append(mediaPreviewDialog);
const mediaPreviewList = document.getElementById('mediaPreviewList');
const mediaPreviewTitle = document.getElementById('mediaPreviewTitle');
const holdSendButton = document.getElementById('holdSendButton');
const holdSendFill = document.getElementById('holdSendFill');
const holdSendInvert = document.getElementById('holdSendInvert');
const mediaPreviewHint = document.getElementById('mediaPreviewHint');
let pendingMediaFiles = [];
let pendingPreviewUrls = [];
let pendingPreviewAction = null;
let pendingPreviewOptions = {};
let holdSendProgress = 0;
let holdSendVelocity = 0;
let holdSendHolding = false;
let holdSendFrame = 0;
let holdSendMorphFrame = 0;
let holdSendLastFrame = 0;
let holdSendMorphLastFrame = 0;
let holdSendWidth = 0;
let holdSendWidthVelocity = 0;
let holdSendTimer = 0;
let holdSendCompleted = false;

function resetHoldSend() {
  if (holdSendFrame) cancelAnimationFrame(holdSendFrame);
  if (holdSendMorphFrame) cancelAnimationFrame(holdSendMorphFrame);
  if (holdSendTimer) window.clearTimeout(holdSendTimer);
  holdSendFrame = 0;
  holdSendMorphFrame = 0;
  holdSendTimer = 0;
  holdSendLastFrame = 0;
  holdSendMorphLastFrame = 0;
  holdSendProgress = 0;
  holdSendVelocity = 0;
  holdSendWidth = 0;
  holdSendWidthVelocity = 0;
  holdSendHolding = false;
  holdSendCompleted = false;
  holdSendButton.classList.remove('is-holding', 'is-cancelled', 'done');
  holdSendButton.style.width = '';
  const holdLabel = pendingPreviewOptions.holdLabel || 'Удерживай, чтобы отправить фото';
  holdSendButton.setAttribute('aria-label', holdLabel);
  holdSendButton.querySelector('.hold-send-base span').textContent = holdLabel;
  holdSendInvert.querySelector('span').textContent = holdLabel;
  holdSendFill.style.width = '0%';
  holdSendInvert.style.clipPath = 'inset(0 100% 0 0)';
  mediaPreviewHint.textContent = 'Отпусти раньше — отправка отменится';
}

function clearPendingMediaPreview() {
  if (holdSendFrame) cancelAnimationFrame(holdSendFrame);
  if (holdSendMorphFrame) cancelAnimationFrame(holdSendMorphFrame);
  if (holdSendTimer) window.clearTimeout(holdSendTimer);
  pendingPreviewUrls.forEach(url => URL.revokeObjectURL(url));
  pendingPreviewUrls = [];
  pendingMediaFiles = [];
  pendingPreviewAction = null;
  pendingPreviewOptions = {};
  mediaPreviewList.replaceChildren();
  resetHoldSend();
}

function openMediaPreview(files, options = {}) {
  const mediaKind = options.mediaKind || 'image';
  const accepted = [...files].filter(file => mediaKind === 'video' ? file.type.startsWith('video/') : file.type.startsWith('image/')).slice(0, options.single ? 1 : undefined);
  if (!accepted.length) return;
  clearPendingMediaPreview();
  pendingMediaFiles = accepted;
  pendingPreviewAction = options.onConfirm || null;
  pendingPreviewOptions = options;
  mediaPreviewTitle.textContent = options.title || (mediaKind === 'video' ? localizedText('Проверь кружок') : accepted.length > 1 ? `Проверь фото (${accepted.length})` : localizedText('Проверь фото'));
  accepted.forEach((file, index) => {
    const url = URL.createObjectURL(file);
    pendingPreviewUrls.push(url);
    const figure = document.createElement('figure');
    figure.className = 'media-preview-item';
    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = url;
      video.controls = true;
      video.playsInline = true;
      video.className = 'circle-sent-video';
      video.setAttribute('aria-label', localizedText('Предпросмотр кружка'));
      figure.append(video);
    } else {
      const image = document.createElement('img');
      image.src = url;
      image.alt = file.name ? `Предпросмотр фото: ${file.name}` : `Предпросмотр фото ${index + 1}`;
      figure.append(image);
    }
    mediaPreviewList.append(figure);
  });
  resetHoldSend();
  mediaPreviewDialog.showModal();
}

function renderHoldSendProgress() {
  const progress = Math.max(0, Math.min(1, holdSendProgress));
  holdSendFill.style.width = `${progress * 100}%`;
  holdSendInvert.style.clipPath = `inset(0 ${(1 - progress) * 100}% 0 0)`;
}

function sendPreviewedImages() {
  if (!pendingMediaFiles.length || holdSendTimer) return;
  holdSendCompleted = true;
  holdSendHolding = false;
  holdSendWidth = holdSendButton.getBoundingClientRect().width;
  holdSendWidthVelocity = 0;
  holdSendProgress = 1;
  holdSendButton.classList.remove('is-holding');
  holdSendButton.classList.add('done');
  holdSendButton.setAttribute('aria-label', 'Фото отправлено');
  holdSendMorphLastFrame = 0;
  holdSendMorphFrame = requestAnimationFrame(stepHoldSendMorph);
  renderHoldSendProgress();
  mediaPreviewHint.textContent = pendingPreviewAction ? 'Подтверждено' : pendingPreviewOptions.mediaKind === 'video' ? localizedText('Кружок отправлен') : 'Фото отправлены';
  holdSendTimer = window.setTimeout(() => {
    const files = [...pendingMediaFiles];
    const urls = [...pendingPreviewUrls];
    const action = pendingPreviewAction;
    pendingMediaFiles = [];
    pendingPreviewUrls = [];
    pendingPreviewAction = null;
    Promise.resolve(action ? action(files[0]) : files.forEach((file, index) => {
      if (file.type.startsWith('video/')) {
        const video = document.createElement('video');
        video.src = URL.createObjectURL(file);
        video.controls = true;
        video.playsInline = true;
        video.className = 'circle-sent-video';
        appendRichMessage('Кружок', video);
      } else {
        const image = document.createElement('img');
        image.src = urls[index];
        image.alt = file.name ? `Отправленное фото: ${file.name}` : `Отправленное фото ${index + 1}`;
        appendRichMessage('Фото', image);
      }
    })).finally(() => {
      holdSendTimer = 0;
      if (mediaPreviewDialog.open) mediaPreviewDialog.close();
    });
  }, 650);
}

function stepHoldSendMorph(timestamp) {
  const dt = holdSendMorphLastFrame ? Math.min((timestamp - holdSendMorphLastFrame) / 1000, 1 / 30) : 1 / 60;
  holdSendMorphLastFrame = timestamp;
  // Morph spring: 320 stiffness, 20 damping from the Hold to publish source.
  holdSendWidthVelocity += ((58 - holdSendWidth) * 320 - holdSendWidthVelocity * 20) * dt;
  holdSendWidth += holdSendWidthVelocity * dt;
  holdSendButton.style.width = `${holdSendWidth}px`;
  if (Math.abs(58 - holdSendWidth) > .25 || Math.abs(holdSendWidthVelocity) > .5) {
    holdSendMorphFrame = requestAnimationFrame(stepHoldSendMorph);
  } else {
    holdSendWidth = 58;
    holdSendButton.style.width = '58px';
    holdSendMorphFrame = 0;
    holdSendMorphLastFrame = 0;
  }
}

function stepHoldSend(timestamp) {
  const dt = holdSendLastFrame ? Math.min((timestamp - holdSendLastFrame) / 1000, 1 / 30) : 1 / 60;
  holdSendLastFrame = timestamp;
  if (holdSendHolding) {
    holdSendProgress = Math.min(1, holdSendProgress + dt / 1.2);
    holdSendVelocity = 0;
    if (holdSendProgress >= 1) {
      sendPreviewedImages();
      return;
    }
  } else {
    // Release spring: 260 stiffness, 14 damping from the Hold to publish source.
    holdSendVelocity += (-holdSendProgress * 260 - holdSendVelocity * 14) * dt;
    holdSendProgress += holdSendVelocity * dt;
  }
  renderHoldSendProgress();
  if (holdSendHolding || Math.abs(holdSendProgress) > .002 || Math.abs(holdSendVelocity) > .04) {
    holdSendFrame = requestAnimationFrame(stepHoldSend);
  } else {
    holdSendProgress = 0;
    holdSendVelocity = 0;
    holdSendFrame = 0;
    holdSendLastFrame = 0;
    renderHoldSendProgress();
  }
}

function startHoldSend(event) {
  if (holdSendCompleted || !pendingMediaFiles.length || holdSendHolding) return;
  holdSendHolding = true;
  holdSendButton.classList.remove('is-cancelled');
  holdSendButton.classList.add('is-holding');
  mediaPreviewHint.textContent = 'Удерживай…';
  if (event?.pointerId !== undefined) {
    try { holdSendButton.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
  }
  if (!holdSendFrame) holdSendFrame = requestAnimationFrame(stepHoldSend);
}

function stopHoldSend() {
  if (!holdSendHolding) return;
  holdSendHolding = false;
  holdSendButton.classList.remove('is-holding');
  mediaPreviewHint.textContent = 'Отпусти раньше — отправка отменится';
  if (holdSendProgress < 1) {
    holdSendButton.classList.remove('is-cancelled');
    void holdSendButton.offsetWidth;
    holdSendButton.classList.add('is-cancelled');
  }
}

holdSendButton.tabIndex = 0;
holdSendButton.addEventListener('pointerdown', event => {
  event.preventDefault();
  startHoldSend(event);
});
holdSendButton.addEventListener('pointerup', stopHoldSend);
holdSendButton.addEventListener('pointercancel', stopHoldSend);
holdSendButton.addEventListener('lostpointercapture', stopHoldSend);
holdSendButton.addEventListener('keydown', event => {
  if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
    event.preventDefault();
    startHoldSend();
  }
});
holdSendButton.addEventListener('keyup', event => {
  if (event.key === ' ' || event.key === 'Enter') stopHoldSend();
});
holdSendButton.addEventListener('click', event => event.preventDefault());
document.getElementById('cancelMediaPreview').addEventListener('click', () => mediaPreviewDialog.close());
mediaPreviewDialog.addEventListener('cancel', () => {
  if (holdSendHolding) stopHoldSend();
});
mediaPreviewDialog.addEventListener('close', clearPendingMediaPreview);

document.getElementById('cameraPicker').addEventListener('change', event => {
  openMediaPreview(event.currentTarget.files || []);
  event.currentTarget.value = '';
});
document.getElementById('photoPicker').addEventListener('change', event => {
  openMediaPreview(event.currentTarget.files || []);
  event.currentTarget.value = '';
});

let circleCameraStream = null;
let circleRecorder = null;
let circleRecorderChunks = [];
let circleRecordTimer = 0;
let circleRecordStartedAt = 0;
let circleDraftFile = null;
let discardCircleOnStop = false;
const circleRecordDialog = document.getElementById('circleRecordDialog');
const circleCameraPreview = document.getElementById('circleCameraPreview');
const circleRecordStatus = document.getElementById('circleRecordStatus');
const circleStartButton = document.getElementById('startCircleRecord');
const circleDraftStrip = document.getElementById('circleDraftStrip');

function releaseCircleCamera() {
  if (circleRecordTimer) window.clearInterval(circleRecordTimer);
  circleRecordTimer = 0;
  circleCameraStream?.getTracks().forEach(track => track.stop());
  circleCameraStream = null;
  circleCameraPreview.srcObject = null;
  document.getElementById('circleCameraPlaceholder').hidden = false;
}

function formatCircleDuration(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

async function openCircleRecorder() {
  setAttachmentMenu(false);
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showAttachmentNotice('Запись кружков недоступна в этом браузере. Открой Meanwhile через localhost или HTTPS.');
    return;
  }
  discardCircleOnStop = false;
  circleStartButton.textContent = localizedText('Начать запись');
  circleRecordStatus.textContent = localizedText('Нажми «Начать запись», чтобы включить камеру.');
  document.getElementById('circleRecordIndicator').hidden = true;
  circleRecordDialog.showModal();
  try {
    circleCameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } }, audio: true });
    circleCameraPreview.srcObject = circleCameraStream;
    document.getElementById('circleCameraPlaceholder').hidden = true;
  } catch (error) {
    circleRecordStatus.textContent = error?.name === 'NotAllowedError' ? localizedText('Нет доступа к камере или микрофону. Разреши их в браузере и попробуй снова.') : localizedText('Не получилось включить камеру. Проверь подключение устройства.');
  }
}

function discardCircleDraft() {
  circleDraftFile = null;
  circleDraftStrip.hidden = true;
  document.getElementById('circleDraftLabel').textContent = localizedText('Кружок готов — проверить');
}

function saveCircleDraft(file) {
  if (!file?.size) return;
  circleDraftFile = file;
  circleDraftStrip.hidden = false;
  document.getElementById('circleDraftLabel').textContent = `${localizedText('Кружок готов — проверить')} · ${formatCircleDuration(Math.max(1, Math.floor((Date.now() - circleRecordStartedAt) / 1000)))}`;
  circleRecordStatus.textContent = localizedText('Кружок записан. Проверь перед отправкой.');
}

function stopCircleRecording(discard = false) {
  if (!circleRecorder) return;
  discardCircleOnStop = discard;
  if (circleRecorder.state !== 'inactive') circleRecorder.stop();
  circleStartButton.disabled = true;
}

circleStartButton.addEventListener('click', async () => {
  if (circleRecorder?.state === 'recording') {
    stopCircleRecording(false);
    return;
  }
  if (!circleCameraStream) {
    circleRecordStatus.textContent = localizedText('Нет доступа к камере или микрофону. Разреши их в браузере и попробуй снова.');
    return;
  }
  const candidates = ['video/mp4;codecs=h264,aac', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = candidates.find(type => MediaRecorder.isTypeSupported?.(type));
  circleRecorderChunks = [];
  circleRecorder = new MediaRecorder(circleCameraStream, mimeType ? { mimeType } : undefined);
  circleRecorder.addEventListener('dataavailable', event => { if (event.data.size) circleRecorderChunks.push(event.data); });
  circleRecorder.addEventListener('stop', () => {
    if (circleRecordTimer) window.clearInterval(circleRecordTimer);
    circleRecordTimer = 0;
    const recordedType = circleRecorder?.mimeType || circleRecorderChunks[0]?.type || 'video/webm';
    const blob = new Blob(circleRecorderChunks, { type: recordedType });
    const extension = recordedType.includes('mp4') ? 'mp4' : 'webm';
    if (!discardCircleOnStop) saveCircleDraft(new File([blob], `meanwhile-circle-${Date.now()}.${extension}`, { type: recordedType }));
    circleRecorderChunks = [];
    circleRecorder = null;
    circleStartButton.disabled = false;
    circleStartButton.textContent = localizedText('Начать запись');
    document.getElementById('circleRecordIndicator').hidden = true;
    releaseCircleCamera();
    if (circleRecordDialog.open) circleRecordDialog.close();
  }, { once: true });
  circleRecordStartedAt = Date.now();
  discardCircleOnStop = false;
  circleRecorder.start(250);
  circleStartButton.textContent = localizedText('Остановить запись');
  circleRecordStatus.textContent = localizedText('Идёт запись…');
  document.getElementById('circleRecordIndicator').hidden = false;
  const tick = () => {
    const elapsed = Math.floor((Date.now() - circleRecordStartedAt) / 1000);
    document.getElementById('circleRecordTime').textContent = formatCircleDuration(elapsed);
    if (elapsed >= 60) stopCircleRecording(false);
  };
  tick();
  circleRecordTimer = window.setInterval(tick, 250);
});

function cancelCircleRecorder() {
  if (circleRecorder?.state === 'recording') stopCircleRecording(true);
  else { releaseCircleCamera(); if (circleRecordDialog.open) circleRecordDialog.close(); }
}
document.getElementById('closeCircleRecord').addEventListener('click', cancelCircleRecorder);
document.getElementById('cancelCircleRecord').addEventListener('click', cancelCircleRecorder);
document.getElementById('previewCircleDraft').addEventListener('click', () => {
  if (!circleDraftFile) return;
  openMediaPreview([circleDraftFile], {
    mediaKind: 'video', single: true, title: localizedText('Проверь кружок'), holdLabel: localizedText('Удерживай, чтобы отправить кружок'),
    onConfirm: async file => {
      const video = document.createElement('video');
      video.src = URL.createObjectURL(file);
      video.controls = true;
      video.playsInline = true;
      video.className = 'circle-sent-video';
      appendRichMessage('Кружок', video);
      discardCircleDraft();
    },
  });
});
document.getElementById('discardCircleDraft').addEventListener('click', discardCircleDraft);
circleRecordDialog.addEventListener('cancel', event => { event.preventDefault(); cancelCircleRecorder(); });
circleRecordDialog.addEventListener('close', releaseCircleCamera);

async function toggleVoiceRecording(button) {
  if (activeRecorder) {
    activeRecorder.stop();
    button.classList.remove('is-recording');
    recordingHint.hidden = true;
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showAttachmentNotice('Запись голоса недоступна в этом браузере. Открой Meanwhile через localhost или HTTPS.');
    return;
  }
  try {
    activeRecordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    activeRecorder = new MediaRecorder(activeRecordingStream);
    activeRecorder.addEventListener('dataavailable', event => {
      if (event.data.size) recordedChunks.push(event.data);
    });
    activeRecorder.addEventListener('stop', () => {
      const type = activeRecorder?.mimeType || recordedChunks[0]?.type || 'audio/webm';
      const audioUrl = URL.createObjectURL(new Blob(recordedChunks, { type }));
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.src = audioUrl;
      appendRichMessage('Голосовое сообщение', audio);
      activeRecordingStream?.getTracks().forEach(track => track.stop());
      activeRecorder = null;
      activeRecordingStream = null;
      recordedChunks = [];
      button.classList.remove('is-recording');
      recordingHint.hidden = true;
    }, { once: true });
    activeRecorder.start();
    button.classList.add('is-recording');
    recordingHint.textContent = '● Идёт запись… нажми микрофон ещё раз, чтобы отправить';
    recordingHint.hidden = false;
  } catch (error) {
    activeRecordingStream?.getTracks().forEach(track => track.stop());
    activeRecordingStream = null;
    activeRecorder = null;
    showAttachmentNotice(error?.name === 'NotAllowedError' ? 'Нет доступа к микрофону. Разреши его в браузере и попробуй снова.' : 'Не получилось включить микрофон. Проверь подключение устройства.');
  }
}

function shareCurrentLocation() {
  if (!navigator.geolocation) {
    showAttachmentNotice('Геолокация недоступна в этом браузере.');
    return;
  }
  navigator.geolocation.getCurrentPosition(position => {
    const { latitude, longitude } = position.coords;
    const link = document.createElement('a');
    link.href = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Открыть моё местоположение';
    appendRichMessage('Геолокация', link);
  }, error => {
    showAttachmentNotice(error?.code === error.PERMISSION_DENIED ? 'Доступ к геолокации не разрешён в браузере.' : 'Не удалось получить геолокацию. Проверь настройки устройства.');
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 });
}

attachmentActions.forEach(button => button.addEventListener('click', () => {
  const action = button.dataset.attachment;
  if (action === 'voice') {
    toggleVoiceRecording(button);
    return;
  }
  if (action === 'circle') {
    openCircleRecorder();
    return;
  }
  setAttachmentMenu(false);
  if (action === 'camera') document.getElementById('cameraPicker').click();
  if (action === 'photos') document.getElementById('photoPicker').click();
  if (action === 'location') shareCurrentLocation();
}));

document.getElementById('signOutButton').addEventListener('click', signOut);
supabase.auth.onAuthStateChange((event, session) => {
  if (document.getElementById('appView').hidden) return;
  if (event === 'SIGNED_OUT' || (session?.user && currentUser.id !== session.user.id)) {
    show('welcomeView');
    location.reload();
  }
});

async function restoreSavedSession() {
  if (window.__meanwhileManualSignInRequested) {
    window.__meanwhileOpenManualSignIn();
    return;
  }
  const attempt = ++sessionRestoreAttempt;
  sessionRestoreAbandoned = false;
  onboardingLanguage = generalSettings.language || 'ru';
  applyAppLanguage(onboardingLanguage);
  show('sessionRestoreView');
  const restoreTimeout = window.setTimeout(() => {
    if (document.querySelector('dialog[open]') || document.getElementById('sessionRestoreView').hidden) return;
    if (attempt === sessionRestoreAttempt && !sessionRestoreAbandoned) {
      window.__meanwhileOpenManualSignIn?.(localizedText('Проверка сессии заняла слишком долго. Войди по почте — данные профиля сохранятся.'));
    }
  }, 10000);
  try {
    const { data, error } = await supabase.auth.getSession();
    if (attempt !== sessionRestoreAttempt || sessionRestoreAbandoned) return;
    if (error) throw error;
    if (data.session?.user) {
      await security.authorize(() => attempt === sessionRestoreAttempt && !sessionRestoreAbandoned);
      return;
    }
    if (attempt === sessionRestoreAttempt && !sessionRestoreAbandoned) show('welcomeView');
  } catch (error) {
    console.error('Session restore failed:', error);
    if (attempt === sessionRestoreAttempt && !sessionRestoreAbandoned) {
      window.__meanwhileOpenManualSignIn(localizedText('Не удалось восстановить сессию. Войди по почте, чтобы продолжить.'));
    }
  } finally {
    window.clearTimeout(restoreTimeout);
  }
}
window.__meanwhileOpenManualSignIn = (notice = '') => {
  sessionRestoreAttempt++;
  window.__meanwhileManualSignInRequested = true;
  sessionRestoreAbandoned = true;
  const cryptoDialog = document.getElementById('cryptoRecoveryDialog');
  if (cryptoDialog?.open) cryptoDialog.close();
  cryptoDialogResolve?.(null);
  cryptoDialogResolve = null;
  const profileDialog = document.getElementById('profileOnboardingDialog');
  if (profileDialog?.open) profileDialog.close();
  profileSetupResolve?.();
  profileSetupResolve = null;
  show('emailView');
  message('emailNotice', notice || localizedText('Введи почту, чтобы получить код для входа.'));
  requestAnimationFrame(() => document.getElementById('email').focus());
};
document.getElementById('restoreManualSignIn').addEventListener('click', () => window.__meanwhileOpenManualSignIn());
const social=socialUI(supabase,currentUser,showTab,openUserProfile,setAvatarContent);
if (!window.Capacitor?.isNativePlatform?.()) {
  webTyping();
  joinCall=webCalls(supabase,()=>({me:currentUser.id,peer:activeRecipientId}),id=>demoUsers.find(u=>u.id===id),
    ()=>privacySettings.calls,inviteToCall);
}
restoreSavedSession();

// Keep the editor from reporting this demo-only flag as unused.
void isDeveloper;
