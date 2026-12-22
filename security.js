// Only email verification can establish a session. The handle flow holds a short-lived ticket.
export function setupSecurity(client, { show, message, finish, resetCode, signOut }) {
  const el = id => document.getElementById(id);
  const auth = client.auth;
  let ticket = null;
  let factors = [];
  let pending = null;

  async function unwrap(request) {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  }
  function login(body) {
    return unwrap(client.functions.invoke('meanwhile-login', { body }));
  }
  function bindForm(id, notice, action, failure) {
    const form = el(id);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('[type=submit]');
      if (button.disabled) return;
      button.disabled = true;
      message(notice, 'Проверяю…');
      try { await action(form); }
      catch { message(notice, failure, true); }
      finally { button.disabled = false; }
    });
  }

  el('usePassword').onclick = () => {
    show('passwordView');
    el('loginHandle').focus();
  };
  el('emailForm').addEventListener('submit', () => { ticket = null; });
  bindForm('handleForm', 'handleNotice', async () => {
    const handle = el('loginHandle').value.trim().replace(/^@/, '').toLowerCase();
    const password = el('loginPassword').value;
    el('loginPassword').value = '';
    const data = await login({ handle, password });
    if (el('passwordView').hidden || !data?.ticket) return;
    ticket = data.ticket;
    message('handleNotice', '');
    el('sentTo').textContent = 'почту аккаунта @' + handle;
    resetCode();
    message('codeNotice', 'Проверь почту и папку «Спам».');
    show('codeView');
    el('code').focus();
  }, 'Не удалось отправить код. Проверь юзернейм и пароль. После нескольких попыток подожди 10 минут.');

  async function verifyEmail(email, code) {
    if (!ticket) return auth.verifyOtp({ email, token: code, type: 'email' });
    const tokens = await login({ticket, code});
    return auth.setSession(tokens);
  }
  async function resend(email) {
    const button = el('resendButton');
    button.disabled = true;
    try {
      if (ticket) await login({ticket, resend: true});
      else await unwrap(auth.signInWithOtp({email, options: {shouldCreateUser: true}}));
      resetCode();
      message('codeNotice', 'Новый код отправлен на почту.');
    } catch { message('codeNotice', 'Не удалось отправить код. Подожди минуту или начни вход заново.', true); }
    finally { button.disabled = false; }
  }

  function displayState() {
    el('factorState').textContent = factors.length
      ? '2FA включена. При новом входе потребуется код из приложения.'
      : 'Дополнительная проверка после кода из письма.';
    el('setupFactor').textContent = factors.length ? 'Отключить 2FA' : 'Подключить 2FA';
  }
  async function authorize(restoreActive = () => true) {
    const {user} = await unwrap(auth.getUser());
    const level = await unwrap(auth.mfa.getAuthenticatorAssuranceLevel());
    if (!restoreActive()) return;
    factors = (user.factors || []).filter(f => f.factor_type === 'totp' && f.status === 'verified');
    displayState();
    if (level.currentLevel !== 'aal2' && (factors.length || level.nextLevel === 'aal2')) {
      if (!factors.length) throw new Error('Проверь способ 2FA.');
      show('factorView');
      message('factorNotice', '');
      el('factorCode').value = '';
      el('factorCode').focus();
      return;
    }
    const allowed = await unwrap(client.rpc('mw_session_ok'));
    if (!allowed) throw new Error('Подтверди вход ещё раз по почте.');
    if (restoreActive()) await finish(user);
  }
  bindForm('factorForm', 'factorNotice', async form => {
    await unwrap(auth.mfa.challengeAndVerify({factorId: factors[0].id, code: el('factorCode').value}));
    form.reset();
    message('factorNotice', 'Открываю чаты…');
    try { await authorize(); }
    catch (error) { message('factorNotice', error.message, true); }
  }, 'Проверь код из приложения и попробуй ещё раз.');
  el('cancelFactor').onclick = signOut;

  bindForm('savePassword', 'passwordNotice', async form => {
    const value = el('newPassword').value;
    if (value !== el('repeatPassword').value) return message('passwordNotice', 'Пароли не совпадают.', true);
    if (value.trim().length < 12 || new TextEncoder().encode(value).length > 72)
      return message('passwordNotice', 'Нужно от 12 символов и до 72 байт. Кириллица занимает 2 байта.', true);
    await unwrap(client.rpc('mw_set_password', {new_password: value}));
    form.reset();
    message('passwordNotice', 'Пароль сохранён. Теперь можно войти по юзернейму.');
  }, 'Не удалось сохранить пароль. Проверь соединение и повтори.');

  function clearSetup() {
    pending = null;
    el('factorQr').removeAttribute('src');
    el('factorSecret').textContent = '';
    el('enrollForm').reset();
    el('enrollForm').hidden = true;
    el('setupFactor').hidden = false;
  }
  el('setupFactor').onclick = async () => {
    const button = el('setupFactor');
    button.disabled = true;
    message('enrollNotice', '');
    try {
      const disabling = factors.length > 0;
      if (disabling) pending = factors[0];
      else {
        pending = await unwrap(auth.mfa.enroll({factorType: 'totp', issuer: 'Meanwhile', friendlyName: 'Meanwhile ' + Date.now()}));
        el('factorQr').src = pending.totp.qr_code;
        el('factorSecret').textContent = pending.totp.secret;
      }
      for (const id of ['factorQr','factorSecret','enrollHelp']) el(id).hidden = disabling;
      el('enrollForm').hidden = false;
      button.hidden = true;
      el('setupCode').focus();
    } catch { message('enrollNotice', 'Не удалось начать настройку 2FA. Повтори попытку.', true); }
    finally { button.disabled = false; }
  };
  el('cancelEnroll').onclick = () => {
    if (pending && !factors.length) void auth.mfa.unenroll({factorId: pending.id});
    clearSetup();
    message('enrollNotice', '');
  };
  bindForm('enrollForm', 'enrollNotice', async () => {
    const factorId = pending.id;
    const disabling = factors.length > 0;
    await unwrap(auth.mfa.challengeAndVerify({factorId, code: el('setupCode').value}));
    if (disabling) {
      await unwrap(auth.mfa.unenroll({factorId}));
      await unwrap(auth.refreshSession());
    }
    factors = (await unwrap(auth.mfa.listFactors())).totp;
    clearSetup();
    displayState();
    message('enrollNotice', factors.length ? 'Защита включена.' : '2FA отключена.');
  }, 'Не удалось подтвердить действие. Проверь свежий код из приложения.');
  return {verifyEmail, authorize, resend};
}
