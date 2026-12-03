// Generated from the Profile repository. No game runtime or game database.
class Immediate {
  constructor(executor) {
    this.state = 'pending';
    try {
      executor(value => {
        this.state = 'fulfilled';
        this.value = value;
      }, error => {
        this.state = 'rejected';
        this.value = error;
      });
    } catch (error) {
      this.state = 'rejected';
      this.value = error;
    }
  }
  static resolve(value) {
    return value instanceof Immediate ? value : new Immediate(resolve => resolve(value));
  }
  static reject(error) {
    return new Immediate((_, reject) => reject(error));
  }
  static all(values) {
    return new Immediate((resolve, reject) => {
      try {
        resolve(values.map(unwrap));
      } catch (error) {
        reject(error);
      }
    });
  }
  then(success, failure) {
    return new Immediate((resolve, reject) => {
      try {
        if (this.state === 'pending') throw new Error('Asynchronous initialization is not supported in Apps Script');
        if (this.state === 'rejected' && !failure) return reject(this.value);
        const handler = this.state === 'fulfilled' ? success : failure;
        resolve(unwrap(handler ? handler(this.value) : this.value));
      } catch (error) {
        reject(error);
      }
    });
  }
  catch(failure) {
    return this.then(undefined, failure);
  }
}
function unwrap(value) {
  while (value && typeof value.then === 'function') {
    if (value instanceof Immediate) {
      if (value.state === 'rejected') throw value.value;
      if (value.state !== 'fulfilled') throw new Error('Pending asynchronous operation');
      value = value.value;
    } else {
      let done = false,
        failure,
        result;
      value.then(v => {
        result = v;
        done = true;
      }, e => {
        failure = e;
        done = true;
      });
      if (!done) throw new Error('Pending asynchronous operation');
      if (failure) throw failure;
      value = result;
    }
  }
  return value;
}
function gasThen(call, success, failure) {
  return Immediate.resolve(call()).then(success, failure);
}
function gasCatch(call, failure) {
  try {
    return unwrap(call());
  } catch (error) {
    return failure(error);
  }
}
class Utf8Encoder {
  encode(value) {
    return Uint8Array.from(unescape(encodeURIComponent(value)), x => x.charCodeAt(0));
  }
}
class Utf8Decoder {
  decode(value) {
    let text = '';
    for (let i = 0; i < value.length; i += 8192) text += String.fromCharCode(...value.subarray(i, i + 8192));
    return decodeURIComponent(escape(text));
  }
}
const gasAll=Immediate.all;
const crypto={randomUUID:()=>Utilities.getUuid()};
const PROFILE_SCHEMA="-- Separate private database. NEVER include this in the game database/export.\nPRAGMA secure_delete=ON;\nCREATE TABLE IF NOT EXISTS registration_starts (user INTEGER PRIMARY KEY);\nCREATE TABLE IF NOT EXISTS registrations (\n  user INTEGER PRIMARY KEY,\n  id TEXT NOT NULL UNIQUE,\n  username TEXT UNIQUE,\n  isu TEXT UNIQUE CHECK(isu IS NULL OR (length(isu)=6 AND isu NOT GLOB '*[^0-9]*')),\n  is_itmo INTEGER CHECK(is_itmo IN (0,1)),\n  name TEXT, faculty TEXT,\n  course TEXT CHECK(course IS NULL OR course IN ('1','2','3','4','1 магистр','2 магистр','?')),\n  academic_year INTEGER,\n  elo INTEGER CHECK(elo IS NULL OR elo BETWEEN 0 AND 99999),\n  step TEXT NOT NULL DEFAULT 'isu',\n  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved')),\n  consent_at INTEGER, notice TEXT,\n  public_profile INTEGER NOT NULL DEFAULT 1 CHECK(public_profile IN (0,1)),\n  public_consent_at INTEGER,\n  last_message INTEGER NOT NULL,\n  created INTEGER NOT NULL, updated INTEGER NOT NULL,\n  submitted_at INTEGER,\n  screenshot_file_id TEXT, screenshot_message INTEGER, screenshot_at INTEGER,\n  admin_id INTEGER,\n  photo_delivery TEXT NOT NULL DEFAULT 'ready' CHECK(photo_delivery IN ('ready','sending','sent','uncertain')),\n  card_delivery TEXT NOT NULL DEFAULT 'ready' CHECK(card_delivery IN ('ready','sending','sent','uncertain')),\n  admin_photo INTEGER, admin_card INTEGER,\n  approved_at INTEGER, approved_by INTEGER,\n  verification_notice TEXT NOT NULL DEFAULT 'ready' CHECK(verification_notice IN ('ready','sending','sent','uncertain')),\n  cleanup_state TEXT NOT NULL DEFAULT 'none'\n);\nCREATE TABLE IF NOT EXISTS registration_welcomes (\n  chat INTEGER NOT NULL, message INTEGER NOT NULL, user INTEGER NOT NULL,\n  created INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('sending','sent','uncertain')),\n  PRIMARY KEY(chat,message,user)\n);\n\n";
class GoogleDatabase {
  constructor(sqlite, persist = () => {}, migrateGame = true) {
    this.sqlite = sqlite;
    this.persist = persist;
    this.batching = false;
    if (migrateGame && migrateCommunityPanoramas(sqlite)) persist(sqlite.export());
  }
  prepare(sql) {
    const database = this;
    const execute = (params, mode, column) => {
      const statement = database.sqlite.prepare(sql);
      let rows;
      try {
        statement.bind(params.map(x => x === undefined ? null : x));
        rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
      } finally {
        statement.free();
      }
      const changes = database.sqlite.getRowsModified();
      if (/^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/i.test(sql) && !database.batching) database.persist(database.sqlite.export());
      if (mode === 'first') return column ? rows[0]?.[column] ?? null : rows[0] ?? null;
      return {
        results: rows,
        success: true,
        meta: {
          changes
        }
      };
    };
    const bound = params => ({
      sql,
      params,
      bind: (...values) => bound(values),
      first: column => execute(params, 'first', column),
      all: () => execute(params, 'all'),
      run: () => execute(params, 'run')
    });
    return bound([]);
  }
  batch(statements) {
    if (this.batching) throw new Error('Nested transaction');
    this.sqlite.run('BEGIN');
    this.batching = true;
    let results;
    try {
      results = statements.map(s => s.run());
      this.sqlite.run('COMMIT');
    } catch (error) {
      this.sqlite.run('ROLLBACK');
      throw error;
    } finally {
      this.batching = false;
    }
    this.persist(this.sqlite.export());
    return results;
  }
}
const rq = (env, sql, ...args) => env.REGISTRATION_DB.prepare(sql).bind(...args);
const regNow = () => Math.floor(Date.now() / 1000);
const regChanges = result => Number(result.meta?.changes ?? result.changes ?? 0);
const regUsername = value => /^[a-z0-9_]{1,32}$/i.test(value || '') ? value.toLowerCase() : null;
const regAdmin = env => String(env.ADMIN_IDS || '').split(/[,\s]+/).find(Boolean) || '';
const regSafe = value => String(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
const regHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const registrationUnavailable = 'Регистрация пока недоступна: администратор должен подтвердить защищённое хранение и порядок обработки данных. Не присылай ИСУ или скриншот. Игра и /add — в @itmoguessr_bot.';
function registrationConfigured(env) {
  return env.REGISTRATION_ENABLED === 'true' && env.REGISTRATION_PROCESSING_CONFIRMED === 'v2' && Boolean(env.REGISTRATION_PRIVACY_NOTICE?.trim()) && /^\d{1,15}$/.test(regAdmin(env)) && Number(regAdmin(env)) > 0 && (env.REGISTRATION_RETENTION_POLICY === 'until_withdrawal' || /^[1-9]\d{0,3}$/.test(String(env.REGISTRATION_RETENTION_DAYS || '')) && Number(env.REGISTRATION_RETENTION_DAYS) <= 3650) && (env.REGISTRATION_SCREENSHOT_POLICY === 'after_approval' || /^(?:[1-9]|[1-3]\d|4[0-8])$/.test(String(env.REGISTRATION_SCREENSHOT_HOURS || ''))) && /^https:\/\/t\.me\/[a-zA-Z0-9_+/-]+$/.test(env.REGISTRATION_CHAT_URL || '') && /^https:\/\/t\.me\/[a-zA-Z0-9_]+$/.test(env.REGISTRATION_CHANNEL_URL || '') && /^https:\/\/discord\.gg\/[a-zA-Z0-9-]+$/.test(env.REGISTRATION_DISCORD_URL || '') && Boolean(env.REGISTRATION_INFO_CHAT);
}
function registrationReady(env) {
  if (!registrationConfigured(env)) return false;
  try {
    if (env.openRegistration) env.REGISTRATION_DB = unwrap(env.openRegistration());
    return Boolean(env.REGISTRATION_DB && env.REGISTRATION_STORAGE_VERIFIED === true);
  } catch {
    return false;
  }
}
function academicYear(now = regNow()) {
  const date = new Date((now + 3 * 3600) * 1000);
  return date.getUTCFullYear() - (date.getUTCMonth() < 8 ? 1 : 0);
}
function advancedCourse(course, fromYear, now = regNow()) {
  if (/^[12] магистр$/.test(String(course))) {
    const value = Number(course[0]) + Math.max(0, academicYear(now) - fromYear);
    return value > 2 ? '?' : `${value} магистр`;
  }
  if (course === '?' || !/^[1-4]$/.test(String(course))) return '?';
  const value = Number(course) + Math.max(0, academicYear(now) - fromYear);
  return value > 4 ? '?' : String(value);
}
function advanceCourses(env, now = regNow()) {
  const year = academicYear(now);
  if (!unwrap(rq(env, 'SELECT 1 FROM registrations WHERE course IS NOT NULL AND academic_year<? LIMIT 1', year).first())) return;
  unwrap(rq(env, `UPDATE registrations SET course=CASE
    WHEN course LIKE '% магистр' THEN CASE WHEN CAST(course AS INTEGER)+(CAST(? AS INTEGER)-academic_year)>2 THEN '?'
      ELSE CAST(CAST(course AS INTEGER)+(CAST(? AS INTEGER)-academic_year) AS TEXT)||' магистр' END
    WHEN course='?' OR CAST(course AS INTEGER)+(CAST(? AS INTEGER)-academic_year)>4 THEN '?'
    ELSE CAST(CAST(course AS INTEGER)+(CAST(? AS INTEGER)-academic_year) AS TEXT) END, academic_year=?
    WHERE course IS NOT NULL AND academic_year<?`, year, year, year, year, year, year).run());
}
const regPrompts = {
  isu: 'Введи ИСУ: ровно 6 цифр. Если ты не из ИТМО — пришли прочерк «-». /cancel — отменить анкету.',
  name: 'Как тебя зовут? Укажи короткое имя, не полное ФИО.',
  faculty: 'Напиши факультет КАПСОМ (заглавными буквами).',
  course: 'Выбери текущий курс: 1, 2, 3 или 4, 1 магистр, 2 магистр.',
  elo: 'Если играешь в GeoGuessr с Pro, напиши ELO целым числом. Если нет Pro — пришли прочерк «-».',
  screenshot: 'Пришли одно фото скриншота из myITMO, где видны ФИО и ИСУ. Обрежь оценки, документы, контакты и остальные лишние данные. /cancel — отменить.'
};
function registrationKeyboard(text, id) {
  const button = value => ({
    text: value,
    callback_data: `reg_course:${id}:${value[0]}${value.includes('магистр') ? 'm' : ''}`
  });
  return text === regPrompts.course && id ? {
    inline_keyboard: [['1', '2', '3', '4'].map(button), ['1 магистр', '2 магистр'].map(button)]
  } : {
    remove_keyboard: true
  };
}
const regPromptReply = row => ({
  text: regPrompts[row.step],
  reply_markup: registrationKeyboard(regPrompts[row.step], row.id)
});
const regAgreement = env => ({
  text: `<b>ПОЛЬЗОВАТЕЛЬСКОЕ СОГЛАШЕНИЕ</b>\n\n<blockquote>${regHtml(regNotice(env))}</blockquote>\n\n${regHtml(regPrompts.isu)}`,
  parse_mode: 'HTML'
});
function regNotice(env) {
  const retention = env.REGISTRATION_RETENTION_POLICY === 'until_withdrawal' ? 'Анкета хранится до запроса удаления.' : `Срок остальных анкет — ${env.REGISTRATION_RETENTION_DAYS} дней после отправки.`;
  const screenshot = env.REGISTRATION_SCREENSHOT_POLICY === 'after_approval' ? 'Ссылка на скриншот удаляется после одобрения заявки.' : `Ссылка на скриншот удаляется после одобрения заявки или через ${env.REGISTRATION_SCREENSHOT_HOURS} ч.`;
  return `Данные нужны для вступления в клуб ITMOGUESSR*, проверки принадлежности к ИТМО (для студентов ИТМО) и ручного внесения в ИСУ клуба. ИСУ, имя, факультет, курс, ELO и скриншот, если они нужны для твоей анкеты, получит администратор клуба в личной переписке Telegram. Анкета хранится отдельно в закрытом Drive владельца бота; в GitHub, логи, артефакты и публичные таблицы она не отправляется.\n\nИмя (короткое, не ФИО), факультет, курс и ELO будут видны в чате клуба по /info @username и в приветствии при входе в чат. ИСУ и скриншот остаются приватными.\n\n${env.REGISTRATION_PRIVACY_NOTICE}\n\nНезавершённая анкета удаляется через 24 часа бездействия. ${retention} ${screenshot} Бот попробует удалить сообщения с фото, но полное удаление из Telegram и его копий не гарантируется.\n\nОтправляя ИСУ или прочерк в ответ на это уведомление, ты подтверждаешь согласие с описанной обработкой. Отдельная кнопка подтверждения не нужна. /cancel — отменить незавершённую анкету. После одобрения регистрация в клубе будет завершена. Игра и /add доступны отдельно в @itmoguessr_bot.`;
}
const regLinks = env => `Канал: ${env.REGISTRATION_CHANNEL_URL}\nЧат: ${env.REGISTRATION_CHAT_URL}\nDiscord: ${env.REGISTRATION_DISCORD_URL}`;
const regStatus = row => row.status === 'approved' ? '✅ Заявка одобрена. Регистрация в клубе завершена.' : 'Ожидайте верификации. Заявка сохранена и ожидает одобрения администратора. Играть и добавлять панорамы можно отдельно в @itmoguessr_bot. Повторная заявка не создаётся.';
function registrationAccess(env, user) {
  const privileged = String(env.ADMIN_IDS || '').split(/[,\s]+/).includes(String(user)) || String(env.LOCATION_OWNER_ID || '') === String(user);
  if (privileged || env.REGISTRATION_ENABLED !== 'true' || env.REGISTRATION_REQUIRED !== 'true') return true;
  if (!unwrap(registrationReady(env))) return false;
  try {
    return Boolean(unwrap(rq(env, "SELECT 1 FROM registrations WHERE user=? AND status='approved'", user).first()));
  } catch {
    return false;
  }
}
const registrationAccessPrompt = 'Для доступа к боту и/или регистрации в клубе ITMOGUESSR* нужна верификация. Напиши /register в личном чате бота. Если заявка уже отправлена — ожидай верификации.';
function registrationDeniedPrompt(env, user) {
  if (!unwrap(registrationReady(env))) return 'Сейчас не удалось проверить статус верификации. Попробуйте позже.';
  try {
    const row = unwrap(rq(env, 'SELECT status FROM registrations WHERE user=?', user).first());
    if (row?.status === 'submitted') return 'Вы ещё не прошли верификацию. Ваша заявка уже отправлена. Ожидайте подтверждения администратора.';
    if (row?.status === 'draft') return 'Вы ещё не завершили регистрацию. Продолжить заполнение анкеты — /register.';
    return registrationAccessPrompt;
  } catch {
    return 'Сейчас не удалось проверить статус верификации. Попробуйте позже.';
  }
}
function registrationClubChat(env, chat) {
  const target = String(env.REGISTRATION_INFO_CHAT);
  return ['group', 'supergroup'].includes(chat.type) && (String(chat.id) === target || target.startsWith('@') && regUsername(chat.username) === target.slice(1).toLowerCase());
}
function registrationGreeting(env, message, send) {
  if (!message.new_chat_members?.length || !Number.isSafeInteger(message.message_id) || !registrationClubChat(env, message.chat) || !unwrap(registrationReady(env))) return;
  try {
    unwrap(advanceCourses(env));
    for (const member of message.new_chat_members) {
      if (member.is_bot || !Number.isSafeInteger(member.id)) continue;
      unwrap(syncRegistrationUsername(env, member));
      const saved = unwrap(rq(env, `INSERT OR IGNORE INTO registration_welcomes(chat,message,user,created,status)
        VALUES(?,?,?,?,'sending')`, message.chat.id, message.message_id, member.id, regNow()).run());
      if (!regChanges(saved)) continue;
      const row = unwrap(rq(env, `SELECT name,is_itmo,faculty,course,elo FROM registrations
        WHERE user=? AND public_profile=1 AND status IN ('submitted','approved')`, member.id).first());
      const label = [member.first_name, member.last_name].filter(Boolean).join(' ').trim() || member.username || 'новый участник';
      const info = row ? '\n\nИнформация:\n' + [`Имя: ${regHtml(row.name)}`, ...registrationAcademicLines(row), `Эло: ${row.elo ?? '—'}`].join('\n') : '';
      let state = 'sent';
      try {
        unwrap(send(env, 'sendMessage', {
          chat_id: message.chat.id,
          parse_mode: 'HTML',
          text: `У нас пополнение!\nПривет, <a href="tg://user?id=${member.id}">${regHtml(label)}</a>!${info}`
        }));
      } catch {
        state = 'uncertain';
      }
      unwrap(rq(env, 'UPDATE registration_welcomes SET status=? WHERE chat=? AND message=? AND user=?', state, message.chat.id, message.message_id, member.id).run());
    }
  } catch {}
}
function syncRegistrationUsername(env, from) {
  const username = regUsername(from.username);
  const current = unwrap(rq(env, 'SELECT username FROM registrations WHERE user=?', from.id).first());
  if (current && current.username === username) return;
  if (!current) {
    if (username) unwrap(rq(env, 'UPDATE registrations SET username=NULL WHERE username=? AND user<>?', username, from.id).run());
    return;
  }
  unwrap(env.REGISTRATION_DB.batch([rq(env, 'UPDATE registrations SET username=NULL WHERE username=? AND user<>?', username, from.id), rq(env, 'UPDATE registrations SET username=? WHERE user=?', username, from.id)]));
}
function registrationInvite(env, user) {
  if (!unwrap(registrationReady(env))) return '\n\nДля вступления в клуб — /register. Пока регистрация готовится, не присылай персональные данные.';
  try {
    const row = unwrap(rq(env, 'SELECT status FROM registrations WHERE user=?', user).first());
    if (row && row.status !== 'draft') return '';
    const saved = unwrap(rq(env, 'INSERT OR IGNORE INTO registration_starts VALUES(?)', user).run());
    return regChanges(saved) ? '\n\nДля регистрации в клубе напиши /register.' : '';
  } catch {
    return '\n\nРегистрация временно недоступна. Игра — в @itmoguessr_bot.';
  }
}
function registrationReplyTo(message) {
  return {
    ...(Number.isSafeInteger(message.message_id) && message.message_id > 0 ? {
      reply_parameters: {
        message_id: message.message_id,
        allow_sending_without_reply: true
      }
    } : {}),
    ...(Number.isSafeInteger(message.message_thread_id) && message.message_thread_id > 0 ? {
      message_thread_id: message.message_thread_id
    } : {})
  };
}
function registrationInfoCard(row, telegramUser) {
  const nick = [telegramUser?.first_name, telegramUser?.last_name].filter(Boolean).join(' ').trim() || row.name || row.username;
  return {
    parse_mode: 'HTML',
    link_preview_options: {
      is_disabled: true
    },
    text: [`<a href="tg://user?id=${row.user}">${regHtml(nick)}</a>`, `Имя: ${regHtml(row.name ?? '—')}`, ...registrationAcademicLines(row), `ELO: ${regHtml(row.elo ?? '—')}`].join('\n')
  };
}
function registrationAcademicLines(row) {
  return row.is_itmo === 0 || row.is_itmo == null && row.faculty == null && row.course == null ? [] : [`Факультет: ${regHtml(row.faculty ?? '—')}`, `Курс: ${regHtml(row.course ?? '—')}`];
}
function registrationInfo(env, message, args, send) {
  const inClub = registrationClubChat(env, message.chat);
  if (!inClub) return {
    text: 'Команда /info доступна в общем чате клуба.'
  };
  const match = /^@([a-z0-9_]{1,32})$/i.exec(args);
  if (!match) return {
    text: 'Использование: /info @username'
  };
  unwrap(syncRegistrationUsername(env, message.from));
  const row = unwrap(rq(env, `SELECT user,username,name,is_itmo,faculty,course,elo FROM registrations
    WHERE username=? AND public_profile=1 AND status IN ('submitted','approved')`, match[1].toLowerCase()).first());
  if (!row) return {
    text: 'Информация об участнике не найдена.'
  };
  let member;
  try {
    member = unwrap(send(env, 'getChatMember', {
      chat_id: message.chat.id,
      user_id: row.user
    }));
    if (!member?.user || member.user.id !== row.user || regUsername(member.user.username) !== row.username || !['creator', 'administrator', 'member', 'restricted'].includes(member.status) || member.status === 'restricted' && !member.is_member) {
      return {
        text: 'Не удалось подтвердить актуальный профиль.'
      };
    }
  } catch {
    return {
      text: 'Не удалось подтвердить профиль в Telegram. Попробуй позже.'
    };
  }
  return registrationInfoCard(row, member.user);
}
function registrationMessage(env, message, command, args, send) {
  const explicit = ['/register', '/privacy', '/info', '/registration_retry'].includes(command);
  if (message.location || command && !explicit && !['/add', '/done', '/cancel'].includes(command)) return null;
  const privateChat = message.chat.type === 'private';
  if (!privateChat && (command !== '/info' || !registrationClubChat(env, message.chat))) return null;
  if (!unwrap(registrationReady(env))) return privateChat && explicit ? {
    text: registrationUnavailable
  } : null;
  try {
    unwrap(advanceCourses(env));
    if (command === '/info') return unwrap(registrationInfo(env, message, args, send));
    if (message.chat.id !== message.from.id) return null;
    unwrap(syncRegistrationUsername(env, message.from));
    const user = message.from.id,
      mid = message.message_id,
      now = regNow();
    let row = unwrap(rq(env, 'SELECT * FROM registrations WHERE user=?', user).first());
    if (command === '/privacy') return regAgreement(env);
    if (command === '/registration_retry') return retryRegistration(env, user, args, send);
    if (command === '/register') {
      if (row?.status === 'draft' && now - row.updated >= 86400) {
        unwrap(rq(env, "DELETE FROM registrations WHERE user=? AND status='draft'", user).run());
        row = null;
      }
      if (row && row.status !== 'draft') return {
        text: regStatus(row) + '\n\n' + regLinks(env)
      };
      if (!row) {
        unwrap(rq(env, `INSERT INTO registrations(user,id,username,last_message,created,updated,notice)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(user) DO NOTHING`, user, crypto.randomUUID(), regUsername(message.from.username), mid, now, now, regNotice(env)).run());
        row = unwrap(rq(env, 'SELECT * FROM registrations WHERE user=?', user).first());
      }
      if (row.step === 'isu') {
        if (!row.consent_at) unwrap(rq(env, 'UPDATE registrations SET notice=? WHERE user=? AND consent_at IS NULL', regNotice(env), user).run());
        return regAgreement(env);
      }
      return regPromptReply(row);
    }
    if (!row || row.status !== 'draft') return explicit ? {
      text: row ? regStatus(row) : 'Начни регистрацию: /register.'
    } : null;
    if (command === '/cancel') {
      if (!Number.isSafeInteger(mid) || mid <= row.last_message) return {
        text: 'Это сообщение уже обработано.'
      };
      unwrap(rq(env, "DELETE FROM registrations WHERE user=? AND status='draft'", user).run());
      return {
        text: 'Незавершённая анкета удалена. Начать заново — /register.'
      };
    }
    if (command === '/start' || message.location) return null;
    if (command === '/add') return {
      text: 'Сначала заверши регистрацию или отмени анкету через /cancel, затем /add.'
    };
    if (command) return null;
    if (!Number.isSafeInteger(mid) || mid <= row.last_message) return {
      text: 'Это сообщение уже обработано. ' + regPrompts[row.step]
    };
    if (now - row.updated >= 86400) {
      unwrap(rq(env, "DELETE FROM registrations WHERE user=? AND status='draft'", user).run());
      return {
        text: 'Срок незавершённой анкеты истёк. Начни заново: /register.'
      };
    }
    let fields = {},
      next;
    const text = regSafe(message.text || '');
    if (!command && row.step === 'isu' && (/^[0-9]{6}$/.test(text) || /^[-—–]$/.test(text))) {
      const isu = /^[0-9]{6}$/.test(text) ? text : null;
      if (isu && unwrap(rq(env, 'SELECT 1 FROM registrations WHERE isu=? AND user<>?', isu, user).first())) return {
        text: 'Этот ИСУ уже занят заявкой. Проверь номер или свяжись с администратором. ' + regPrompts.isu
      };
      fields = {
        isu,
        is_itmo: isu ? 1 : 0,
        consent_at: now,
        public_consent_at: now
      };
      next = 'name';
    } else if (!command && row.step === 'name' && text.length >= 1 && text.length <= 60) fields = {
      name: text
    }, next = row.is_itmo ? 'faculty' : 'elo';else if (!command && row.step === 'faculty' && text.length >= 1 && text.length <= 120) fields = {
      faculty: text.toUpperCase()
    }, next = 'course';else if (!command && row.step === 'course' && /^(?:[1-4]|[12] магистр)$/.test(text)) fields = {
      course: text,
      academic_year: academicYear(now)
    }, next = 'elo';else if (!command && row.step === 'elo' && (/^[0-9]{1,5}$/.test(text) || /^[-—–]$/.test(text))) {
      fields = {
        elo: /^\d/.test(text) ? Number(text) : null
      };
      if (row.is_itmo) next = 'screenshot';else {
        Object.assign(fields, {
          admin_id: Number(regAdmin(env)),
          status: 'approved',
          approved_at: now,
          submitted_at: now,
          photo_delivery: 'sent',
          verification_notice: 'sent'
        });
        next = 'done';
      }
    } else if (!command && row.step === 'screenshot' && !message.media_group_id && message.photo?.at(-1)?.file_id) {
      fields = {
        screenshot_file_id: message.photo.at(-1).file_id,
        screenshot_message: mid,
        screenshot_at: now,
        admin_id: Number(regAdmin(env)),
        status: 'submitted',
        submitted_at: now
      };
      next = 'done';
    } else return regPromptReply(row);
    fields.step = next;
    fields.last_message = mid;
    fields.updated = now;
    const keys = Object.keys(fields);
    try {
      const saved = unwrap(rq(env, `UPDATE registrations SET ${keys.map(key => key + '=?').join(',')}
        WHERE user=? AND status='draft' AND last_message=?`, ...Object.values(fields), user, row.last_message).run());
      if (!regChanges(saved)) return {
        text: 'Ответ уже обработан. Продолжить — /register.'
      };
    } catch {
      return {
        text: 'Не удалось сохранить ответ. Проверь данные и повтори ввод; при занятом ИСУ свяжись с администратором.'
      };
    }
    if (next !== 'done') return regPromptReply({
      ...row,
      step: next
    });
    unwrap(deliverRegistration(env, row.id, send));
    return {
      text: (row.is_itmo ? 'Заявка сохранена. Ожидайте верификации. Регистрация в клубе завершится после одобрения администратором. Игра: @itmoguessr_bot.' : 'Вы успешно верифицированы! Регистрация в клубе завершена автоматически.') + '\n\n' + regLinks(env)
    };
  } catch {
    if (!privateChat) return {
      text: 'Информация об участнике временно недоступна.'
    };
    if (!explicit && ['/add', '/done', '/cancel'].includes(command)) return null;
    return {
      text: 'Регистрация временно недоступна. Сохранённая анкета не сброшена; продолжить — /register. Игра — в @itmoguessr_bot.'
    };
  }
}
function registrationCard(row) {
  const label = row.username ? '@' + row.username : row.name;
  return `+1 хочет добавиться\nИмя: ${regHtml(row.name)}\nИСУ: ${regHtml(row.isu ?? '— (не из ИТМО)')}\nФакультет: ${regHtml(row.faculty ?? '—')}\nКурс: ${regHtml(row.course ?? '—')}\nЭло: ${row.elo ?? '—'}\nПрофиль: <a href="tg://user?id=${row.user}">${regHtml(label)}</a>\n\n${row.status === 'approved' ? '✅ Верифицирован' : '⏳ Ожидает верификации'}${row.status === 'submitted' && !row.screenshot_file_id && row.screenshot_at ? '\nСкриншот перенесённой заявки проверь в прежней личке @itmoguessr_bot.' : ''}`;
}
function deliverRegistration(env, id, send) {
  const row = unwrap(rq(env, 'SELECT * FROM registrations WHERE id=?', id).first());
  if (!row || row.status !== 'submitted' && !(row.status === 'approved' && row.is_itmo === 0) || String(row.admin_id) !== regAdmin(env) || row.card_delivery !== 'ready') return;
  const photo = Boolean(row.screenshot_file_id && row.photo_delivery === 'ready');
  const claimed = unwrap(rq(env, `UPDATE registrations SET card_delivery='sending',updated=?,
    photo_delivery=CASE WHEN ?=1 THEN 'sending' ELSE photo_delivery END WHERE id=? AND card_delivery='ready'`, regNow(), photo ? 1 : 0, id).run());
  if (!regChanges(claimed)) return;
  try {
    const body = {
      chat_id: row.admin_id,
      parse_mode: 'HTML',
      protect_content: true,
      reply_markup: {
        inline_keyboard: row.is_itmo ? [[{
          text: '✅ Добавлен в ИСУ',
          callback_data: 'reg_approve:' + row.id
        }]] : []
      }
    };
    if (photo) {
      body.photo = row.screenshot_file_id;
      body.caption = registrationCard(row);
    } else body.text = registrationCard(row);
    const result = unwrap(send(env, photo ? 'sendPhoto' : 'sendMessage', body));
    if (!Number.isSafeInteger(result?.message_id)) throw new Error('Unconfirmed delivery');
    unwrap(rq(env, `UPDATE registrations SET card_delivery='sent',photo_delivery='sent',admin_card=?,
      admin_photo=CASE WHEN ?=1 THEN ? ELSE admin_photo END,updated=? WHERE id=?`, result.message_id, photo ? 1 : 0, result.message_id, regNow(), id).run());
  } catch {
    unwrap(rq(env, `UPDATE registrations SET card_delivery='uncertain',
      photo_delivery=CASE WHEN ?=1 THEN 'uncertain' ELSE photo_delivery END WHERE id=?`, photo ? 1 : 0, id).run());
  }
}
function retryRegistration(env, user, args, send) {
  if (String(user) !== regAdmin(env)) return {
    text: 'Эта команда доступна администратору регистрации.'
  };
  const match = /^([a-f0-9-]{36}) (photo|card) повторить$/.exec(args);
  if (!match) {
    const {
      results
    } = unwrap(rq(env, `SELECT id,photo_delivery,card_delivery FROM registrations
      WHERE status='submitted' AND (photo_delivery IN ('sending','uncertain') OR card_delivery IN ('sending','uncertain')) LIMIT 20`).all());
    return {
      text: 'Неопределённые доставки:\n' + results.map(r => `${r.id}: photo=${r.photo_delivery}, card=${r.card_delivery}`).join('\n') + '\nПроверь личку, чтобы не продублировать фото/карточку. Для явного повтора: /registration_retry ID photo|card повторить'
    };
  }
  unwrap(rq(env, `UPDATE registrations SET card_delivery='ready',photo_delivery=CASE WHEN photo_delivery IN ('sending','uncertain') THEN 'ready' ELSE photo_delivery END WHERE id=? AND status='submitted'
    AND admin_id=? AND ${match[2]}_delivery IN ('sending','uncertain')`, match[1], user).run());
  unwrap(deliverRegistration(env, match[1], send));
  return {
    text: 'Запрос повтора обработан. Проверить неопределённые доставки — /registration_retry.'
  };
}
function cleanupRegistrationPhoto(env, row, send) {
  let complete = true;
  for (const [chatId, messageId] of [[row.admin_id, row.admin_photo], [row.user, row.screenshot_message]]) {
    if (!messageId) continue;
    try {
      unwrap(send(env, 'deleteMessage', {
        chat_id: chatId,
        message_id: messageId
      }));
    } catch {
      complete = false;
    }
  }
  unwrap(rq(env, `UPDATE registrations SET screenshot_file_id=NULL,screenshot_message=NULL,admin_photo=NULL,
    cleanup_state=? WHERE id=?`, complete ? 'done' : 'manual', row.id).run());
}
function registrationCourseCallback(env, callback, send) {
  const answer = text => ({
    method: 'answerCallbackQuery',
    callback_query_id: callback.id,
    text
  });
  if (callback.message?.chat?.type !== 'private' || callback.message.chat.id !== callback.from?.id || !unwrap(registrationReady(env))) return answer('Открой регистрацию в личном чате бота.');
  const match = /^reg_course:([a-zA-Z0-9-]{1,60}):([1-4]|[12]m)$/.exec(callback.data || '');
  if (!match) return answer('Эта кнопка устарела. Продолжить — /register.');
  try {
    const row = unwrap(rq(env, 'SELECT * FROM registrations WHERE id=? AND user=?', match[1], callback.from.id).first());
    if (!row || row.status !== 'draft' || row.step !== 'course') return answer('Курс уже выбран или кнопка устарела. Продолжить — /register.');
    const course = match[2].endsWith('m') ? match[2][0] + ' магистр' : match[2];
    const saved = unwrap(rq(env, `UPDATE registrations SET course=?,academic_year=?,step='elo',updated=?
      WHERE id=? AND user=? AND status='draft' AND step='course' AND last_message=?`, course, academicYear(), regNow(), row.id, row.user, row.last_message).run());
    if (!regChanges(saved)) return answer('Курс уже выбран. Продолжить — /register.');
    try {
      unwrap(send(env, 'editMessageReplyMarkup', {
        chat_id: row.user,
        message_id: callback.message.message_id,
        reply_markup: {
          inline_keyboard: []
        }
      }));
    } catch {}
    unwrap(send(env, 'sendMessage', {
      chat_id: row.user,
      text: regPrompts.elo,
      reply_markup: {
        remove_keyboard: true
      }
    }));
    return answer('Курс выбран: ' + course);
  } catch {
    return answer('Продолжить регистрацию — /register.');
  }
}
function registrationCallback(env, callback, send) {
  if (String(callback.data || '').startsWith('reg_course:')) return registrationCourseCallback(env, callback, send);
  if (!String(callback.data || '').startsWith('reg_approve:')) return null;
  const answer = text => ({
    method: 'answerCallbackQuery',
    callback_query_id: callback.id,
    text
  });
  if (String(callback.from?.id) !== regAdmin(env) || callback.message?.chat?.type !== 'private' || String(callback.message.chat.id) !== regAdmin(env)) return answer('Только администратор регистрации может поставить отметку.');
  if (!unwrap(registrationReady(env))) return answer('Регистрация сейчас отключена.');
  try {
    const id = callback.data.slice('reg_approve:'.length);
    const row = unwrap(rq(env, 'SELECT * FROM registrations WHERE id=?', id).first());
    if (!row || row.status === 'draft' || String(row.admin_id) !== regAdmin(env) || row.admin_card !== callback.message.message_id && !['sending', 'uncertain'].includes(row.card_delivery)) return answer('Заявка не найдена или карточка устарела.');
    const changed = unwrap(rq(env, `UPDATE registrations SET status='approved',approved_at=?,approved_by=?,
      admin_card=?,card_delivery='sent' WHERE id=? AND status='submitted'`, regNow(), callback.from.id, callback.message.message_id, id).run());
    try {
      const photoCard = Boolean(callback.message.photo || row.admin_photo && row.admin_photo === row.admin_card);
      unwrap(send(env, photoCard ? 'editMessageCaption' : 'editMessageText', {
        chat_id: row.admin_id,
        message_id: callback.message.message_id,
        [photoCard ? 'caption' : 'text']: registrationCard({
          ...row,
          status: 'approved'
        }),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: []
        }
      }));
    } catch {}
    if (row.screenshot_file_id || row.screenshot_message || row.admin_photo) unwrap(cleanupRegistrationPhoto(env, row, send));
    const notice = unwrap(rq(env, "UPDATE registrations SET verification_notice='sending' WHERE id=? AND status='approved' AND verification_notice='ready'", id).run());
    if (regChanges(notice)) {
      try {
        unwrap(send(env, 'sendMessage', {
          chat_id: row.user,
          text: row.is_itmo ? 'Вы успешно верифицированы! Ваше участие в клубе отобразится в myITMO в течение 0–3 дней.' : 'Вы успешно верифицированы! Регистрация в клубе завершена.'
        }));
        unwrap(rq(env, "UPDATE registrations SET verification_notice='sent' WHERE id=?", id).run());
      } catch {
        unwrap(rq(env, "UPDATE registrations SET verification_notice='uncertain' WHERE id=?", id).run());
      }
    }
    return answer(regChanges(changed) ? row.is_itmo ? '✅ Добавлен в ИСУ.' : '✅ Заявка одобрена.' : 'Уже отмечено ранее.');
  } catch {
    return answer('Не удалось завершить отметку. Нажми ещё раз; повторное подтверждение защищено.');
  }
}
function registrationMaintenance(env, send, now = regNow()) {
  if (!unwrap(registrationReady(env))) return;
  unwrap(advanceCourses(env, now));
  unwrap(rq(env, "UPDATE registrations SET photo_delivery='uncertain' WHERE photo_delivery='sending' AND updated<?", now - 300).run());
  unwrap(rq(env, "UPDATE registrations SET card_delivery='uncertain' WHERE card_delivery='sending' AND updated<?", now - 300).run());
  const photoExpiry = env.REGISTRATION_SCREENSHOT_POLICY === 'after_approval' ? -1 : now - Number(env.REGISTRATION_SCREENSHOT_HOURS) * 3600;
  const recordExpiry = env.REGISTRATION_RETENTION_POLICY === 'until_withdrawal' ? -1 : now - Number(env.REGISTRATION_RETENTION_DAYS) * 86400;
  const {
    results
  } = unwrap(rq(env, `SELECT * FROM registrations WHERE screenshot_file_id IS NOT NULL AND
    (status='approved' OR screenshot_at<=? OR submitted_at<=?) LIMIT 20`, photoExpiry, recordExpiry).all());
  for (const row of results) unwrap(cleanupRegistrationPhoto(env, row, send));
  unwrap(rq(env, "DELETE FROM registrations WHERE (status='draft' AND updated<=?) OR (status<>'draft' AND submitted_at<=?)", now - 86400, recordExpiry).run());
  const pending = unwrap(rq(env, `SELECT id FROM registrations WHERE status='submitted' AND
    (photo_delivery='ready' OR (photo_delivery='sent' AND card_delivery='ready')) LIMIT 3`).all());
  for (const row of pending.results) unwrap(deliverRegistration(env, row.id, send));
  unwrap(rq(env, 'DELETE FROM registration_welcomes WHERE created<?', now - 7 * 86400).run());
}
const gameLink = 'https://t.me/itmoguessr_bot';
function profileUpdate(env, update, send) {
  if (update.callback_query) {
    return unwrap(registrationCallback(env, update.callback_query, send)) || {
      method: 'answerCallbackQuery',
      callback_query_id: update.callback_query.id,
      text: 'Эта кнопка относится к игровому боту.'
    };
  }
  const message = update.message;
  if (!message?.chat || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.new_chat_members) {
    unwrap(registrationGreeting(env, message, send));
    return null;
  }
  const [raw = '', ...tokens] = (message.text || '').trim().split(/\s+/);
  const username = (env.PROFILE_BOT_USERNAME || 'itmoguessr_profile_bot').toLowerCase();
  if (raw.startsWith('/') && raw.includes('@') && raw.split('@')[1].toLowerCase() !== username) return null;
  let command = raw.startsWith('/') ? raw.split('@')[0].toLowerCase() : '';
  if (message.chat.type !== 'private' && command !== '/info') return null;
  if (command === '/start') command = '/register';
  const response = unwrap(registrationMessage(env, message, command, tokens.join(' '), send));
  if (response) return {
    method: 'sendMessage',
    chat_id: message.chat.id,
    ...response,
    ...(command === '/info' ? registrationReplyTo(message) : {}),
    ...(message.chat.type === 'private' ? {
      reply_markup: response.reply_markup || registrationKeyboard(response.text)
    } : {})
  };
  if (message.chat.type !== 'private') return null;
  return {
    method: 'sendMessage',
    chat_id: message.chat.id,
    text: ['/add', '/done', '/top', '/weekly', '/monthly', '/rating', '/status'].includes(command) || message.location ? 'Игра, панорамы и рейтинги — в игровом боте: ' + gameLink : 'Регистрация в клубе — /register. Информация об участнике — /info @username в чате клуба. Игра: ' + gameLink
  };
}
const PROFILE_SQL_ROOT='https://raw.githubusercontent.com/wayoki/itmoguessr.bot/45f5ebb64d6923e0b56bfe2f8b96c63f7c909c0b/google/dist/';
const PROFILE_SQL_SHA='df8da4213967e4bf804e0fbddb235060544a7ef1d1ef783310a182b81e8da9a1';
function profileHash_(text){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(text),Utilities.Charset.UTF_8).map(x=>(x&255).toString(16).padStart(2,'0')).join('');}
function profileEqual_(a,b){if(!a||!b)return false;const x=profileHash_(a),y=profileHash_(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;}
function profileDrive_(method,path,body,mime){
  const options={method,muteHttpExceptions:true,headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()}};
  if(body!==undefined){options.payload=mime==='application/json'?JSON.stringify(body):body;options.contentType=mime||'text/plain';}
  let r;try{r=UrlFetchApp.fetch('https://www.googleapis.com/'+path,options);}catch(_){throw new Error('Private storage unavailable');}
  if(r.getResponseCode()<200||r.getResponseCode()>=300){let reason='unknown';try{const e=JSON.parse(r.getContentText()).error;const value=e.errors?.[0]?.reason||e.status;if(/^[A-Za-z_]+$/.test(value||''))reason=value;}catch(_){}throw new Error('Private storage HTTP '+r.getResponseCode()+' ('+reason+')');}return r;
}
function profileRead_(id){return profileDrive_('get','drive/v3/files/'+encodeURIComponent(id)+'?alt=media').getContentText();}
function profileWrite_(id,text){profileDrive_('patch','upload/drive/v3/files/'+encodeURIComponent(id)+'?uploadType=media',text);}
function profileCreate_(name,parent,text,folder){const meta={name,mimeType:folder?'application/vnd.google-apps.folder':'text/plain'};if(parent)meta.parents=[parent];const f=JSON.parse(profileDrive_('post','drive/v3/files',meta,'application/json').getContentText());if(text!==undefined)profileWrite_(f.id,text);return f.id;}
function profilePrivate_(id,parent,folder){
  const path='drive/v3/files/'+encodeURIComponent(id);
  const f=JSON.parse(profileDrive_('get',path+'?fields=ownedByMe,trashed,mimeType,parents,driveId').getContentText());
  if(!f.ownedByMe||f.trashed||f.driveId||(folder&&f.mimeType!=='application/vnd.google-apps.folder')||(parent&&(!f.parents||f.parents.length!==1||f.parents[0]!==parent)))throw new Error('Storage access changed');
  const p=JSON.parse(profileDrive_('get',path+'/permissions?fields=permissions(type,role),nextPageToken&pageSize=100').getContentText());
  if(p.nextPageToken||p.permissions?.length!==1||p.permissions[0].type!=='user'||p.permissions[0].role!=='owner')throw new Error('Storage is shared');
}
function profileTelegram_(env,method,body){
  let r;try{r=UrlFetchApp.fetch('https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{method:'post',contentType:'application/json',payload:JSON.stringify(body),muteHttpExceptions:true});}catch(_){throw new Error('Telegram unavailable');}
  let data;try{data=JSON.parse(r.getContentText());}catch(_){throw new Error('Telegram response unconfirmed');}
  if(!data.ok)throw new Error('Telegram HTTP '+(data.error_code||r.getResponseCode()));return data.result;
}
function profileSql_(){
  const p=PropertiesService.getScriptProperties(),id=p.getProperty('SQLITE_FILE_ID');if(!id)throw new Error('Run initializeProfile first');
  const cache=CacheService.getScriptCache(),prefix='profile-sql:',keys=Array.from({length:61},(_,i)=>prefix+i),parts=cache.getAll(keys);
  let text=keys.every(k=>typeof parts[k]==='string')?keys.map(k=>parts[k]).join(''):'';
  if(profileHash_(text)!==PROFILE_SQL_SHA){text=profileRead_(id);if(profileHash_(text)!==PROFILE_SQL_SHA)throw new Error('SQLite integrity check failed');const values={};keys.forEach((k,i)=>values[k]=text.slice(i*24000,(i+1)*24000));try{cache.putAll(values,21600);}catch(_){}}
  return eval(text+'\nloadGoogleSqlite();');
}
function initializeProfile(){
  const p=PropertiesService.getScriptProperties(),env=p.getProperties();
  if(!env.BOT_TOKEN)throw new Error('Вставь токен нового бота в свойство BOT_TOKEN.');
  const me=profileTelegram_(env,'getMe',{});if(me.username!=='itmoguessr_profile_bot')throw new Error('Expected @itmoguessr_profile_bot');
  if(!env.REGISTRATION_FILE_ID){
    const r=UrlFetchApp.fetch(PROFILE_SQL_ROOT+'sqlite.js.gz'),text=Utilities.ungzip(r.getBlob()).getDataAsString();if(profileHash_(text)!==PROFILE_SQL_SHA)throw new Error('SQLite integrity check failed');
    const folder=profileCreate_('ITMOGUESSR Profile — private',null,undefined,true),sqlId=profileCreate_('sqlite.js',folder,text);
    const SQL=eval(text+'\nloadGoogleSqlite();'),db=new SQL.Database();db.run(PROFILE_SCHEMA);db.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
    const dataId=profileCreate_('profile.sqlite.base64',folder,Utilities.base64Encode(Array.from(db.export(),x=>x>127?x-256:x)));db.close();
    p.setProperties({REGISTRATION_FOLDER_ID:folder,REGISTRATION_FILE_ID:dataId,SQLITE_FILE_ID:sqlId,PROFILE_BOT_USERNAME:me.username,PROFILE_BOT_ID:String(me.id),REGISTRATION_ENABLED:'false',PROFILE_ACTIVE:'false',WEBHOOK_SECRET:Utilities.getUuid()+Utilities.getUuid(),IMPORT_SECRET:Utilities.getUuid()+Utilities.getUuid()});
  }
  if(!p.getProperty('PROFILE_ACCESS_KEY'))p.setProperty('PROFILE_ACCESS_KEY',Utilities.getUuid()+Utilities.getUuid());
  console.log('Profile initialized. No webhook changed. Transfer key (one use): '+p.getProperty('IMPORT_SECRET'));
}
function withProfile_(action){
  const lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw new Error('Profile busy; retry');let sqlite;
  try{
    const env=PropertiesService.getScriptProperties().getProperties();profilePrivate_(env.REGISTRATION_FOLDER_ID,null,true);profilePrivate_(env.REGISTRATION_FILE_ID,env.REGISTRATION_FOLDER_ID,false);
    const SQL=profileSql_();sqlite=new SQL.Database(Uint8Array.from(Utilities.base64Decode(profileRead_(env.REGISTRATION_FILE_ID))));sqlite.run(PROFILE_SCHEMA);sqlite.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
    const persist=bytes=>{const text=Utilities.base64Encode(Array.from(bytes,x=>x>127?x-256:x));if(text.length>8000000)throw new Error('Profile storage full');profileWrite_(env.REGISTRATION_FILE_ID,text);profilePublishMembership_(sqlite,env);};
    env.REGISTRATION_DB=new GoogleDatabase(sqlite,persist,false);env.REGISTRATION_STORAGE_VERIFIED=true;
    return action({env,sqlite,persist,SQL});
  }finally{if(sqlite)sqlite.close();lock.releaseLock();}
}
function profilePublishMembership_(sqlite,env){
  const p=PropertiesService.getScriptProperties(),old=p.getProperties(),next={},changes={};
  // Only consented group-card fields enter the read index; private application fields stay in SQLite.
  const rows=sqlite.exec('SELECT user,status,submitted_at,public_profile,username,name,faculty,course,academic_year,elo,is_itmo FROM registrations')[0]?.values||[];
  for(const [user,status,submitted,isPublic,username,name,faculty,course,year,elo,is_itmo]of rows){
    const expires=env.REGISTRATION_RETENTION_POLICY==='until_withdrawal'||status==='draft'?0:Number(submitted||0)+Number(env.REGISTRATION_RETENTION_DAYS)*86400;
    next['membership:'+user]=JSON.stringify({status,expires});
    if(isPublic===1&&['submitted','approved'].includes(status)&&regUsername(username))next['public-profile:'+regUsername(username)]=JSON.stringify({user,username:regUsername(username),name,is_itmo,faculty,course,academic_year:year,elo,expires});
  }
  for(const [key,value]of Object.entries(next))if(old[key]!==value)changes[key]=value;
  p.setProperty('PUBLIC_PROFILE_INDEX_READY','false');
  if(Object.keys(changes).length)p.setProperties(changes);
  for(const key of Object.keys(old))if((key.startsWith('membership:')||key.startsWith('public-profile:'))&&!Object.hasOwn(next,key))p.deleteProperty(key);
  p.setProperty('MEMBERSHIP_INDEX_READY','true');
  p.setProperty('PUBLIC_PROFILE_INDEX_READY','true');
}
function rebuildProfileReadIndexes(){withProfile_(r=>profilePublishMembership_(r.sqlite,r.env));console.log('Public profile and membership read indexes rebuilt.');}
function profileUpdateRoute_(env,update){
  if(update.callback_query)return /^(reg_course|reg_approve):/.test(update.callback_query.data||'')?'database':'ignore';
  const m=update.message;if(!m?.chat||!Number.isSafeInteger(m.from?.id))return 'ignore';
  const raw=(m.text||'').trim().split(/\s+/)[0],command=raw.startsWith('/')?raw.split('@')[0].toLowerCase():'';
  if(command&&raw.includes('@')&&raw.split('@')[1].toLowerCase()!==(env.PROFILE_BOT_USERNAME||'itmoguessr_profile_bot').toLowerCase())return 'ignore';
  if(m.chat.type!=='private'){
    if(!registrationClubChat(env,m.chat))return 'ignore';
    if(m.new_chat_members?.some(x=>!x.is_bot))return 'database';
    return command==='/info'?'info':'ignore';
  }
  return command==='/info'?'info':'database';
}
function profileInfoReply_(env,message){
  if(!registrationClubChat(env,message.chat))return {text:'Команда /info доступна в общем чате клуба.'};
  if(!registrationConfigured(env))return null;
  const args=(message.text||'').trim().split(/\s+/).slice(1).join(' '),match=/^@([a-z0-9_]{1,32})$/i.exec(args);
  if(!match)return {text:'Использование: /info @username'};
  if(env.PUBLIC_PROFILE_INDEX_READY!=='true')return {text:'Справочник профилей обновляется. Повтори /info чуть позже.'};
  let row;try{row=JSON.parse(env['public-profile:'+match[1].toLowerCase()]||'null');}catch(_){row=null;}
  if(!row||(row.expires&&row.expires<=Math.floor(Date.now()/1000)))return {text:'Информация об участнике не найдена.'};
  let member;
  try{
    member=profileTelegram_(env,'getChatMember',{chat_id:message.chat.id,user_id:row.user});
    if(!member?.user||member.user.id!==row.user||regUsername(member.user.username)!==row.username||!['creator','administrator','member','restricted'].includes(member.status)||(member.status==='restricted'&&!member.is_member))return {text:'Не удалось подтвердить актуальный профиль.'};
  }catch(_){return {text:'Не удалось подтвердить профиль в Telegram. Попробуй позже.'};}
  const course=row.course!=null&&Number.isInteger(row.academic_year)?advancedCourse(row.course,row.academic_year):row.course;
  return registrationInfoCard({...row,course},member.user);
}
function profileFastInfo_(env,update,enteredAt=Date.now()){
  const p=PropertiesService.getScriptProperties();let seen;try{seen=JSON.parse(p.getProperty('PROFILE_INFO_UPDATES')||'[]');}catch(_){seen=[];}
  if(seen.includes(update.update_id))return;
  const started=Date.now(),response=profileInfoReply_(env,update.message),lookupMs=Date.now()-started,sendStarted=Date.now();
  if(response)profileTelegram_(env,'sendMessage',{chat_id:update.message.chat.id,...registrationReplyTo(update.message),...response});
  const trace={route:'info',handler_ms:Date.now()-enteredAt,lookup_ms:lookupMs,send_ms:Date.now()-sendStarted,received_age_ms:Number.isFinite(update.message.date)?Math.max(0,enteredAt-update.message.date*1000):null,total_age_ms:Number.isFinite(update.message.date)?Math.max(0,Date.now()-update.message.date*1000):null,completed_at:new Date().toISOString()};
  p.setProperties({PROFILE_INFO_UPDATES:JSON.stringify([...seen,update.update_id].slice(-64)),PROFILE_INFO_LAST_MS:String(Date.now()-started),PROFILE_INFO_LAST_TRACE:JSON.stringify(trace)});
  console.log(JSON.stringify(trace));
}
function benchmarkProfileInfo(){
  const env=PropertiesService.getScriptProperties().getProperties(),key=Object.keys(env).find(x=>x.startsWith('public-profile:')&&JSON.parse(env[x]).username);
  if(!key)throw new Error('Public profile index is empty');
  const row=JSON.parse(env[key]),started=Date.now(),response=profileInfoReply_(env,{chat:{id:env.REGISTRATION_INFO_CHAT,type:'supergroup'},text:'/info @'+row.username});
  console.log(JSON.stringify({route:'info',duration_ms:Date.now()-started,profileFound:response?.parse_mode==='HTML'&&Boolean(response.text.includes('tg://user?id=')),databaseOpened:false}));
}
function profileMembership_(body){
  const p=PropertiesService.getScriptProperties();
  if(!profileEqual_(body.key,p.getProperty('PROFILE_ACCESS_KEY'))||p.getProperty('PROFILE_ACTIVE')!=='true'||p.getProperty('MEMBERSHIP_INDEX_READY')!=='true')throw new Error('Access check unavailable');
  if(!Number.isSafeInteger(body.user)||body.user<=0||typeof body.request_id!=='string'||body.request_id.length>100)throw new Error('Invalid membership request');
  let record;try{record=JSON.parse(p.getProperty('membership:'+body.user)||'null');}catch(_){record=null;}
  const expired=record?.expires&&record.expires<=Math.floor(Date.now()/1000),status=!record||expired?'unregistered':record.status;
  return {ok:true,user:body.user,request_id:body.request_id,status,verified:status==='approved'};
}
function importProfile_(body){
  const p=PropertiesService.getScriptProperties();if(!profileEqual_(body.key,p.getProperty('IMPORT_SECRET'))||p.getProperty('IMPORT_COMPLETE')==='true')throw new Error('Transfer not authorized');
  return withProfile_(r=>{
    if(p.getProperty('IMPORT_COMPLETE')==='true'||!profileEqual_(body.key,p.getProperty('IMPORT_SECRET')))throw new Error('Transfer already completed');
    if(r.sqlite.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0])throw new Error('Destination is not empty');
    const incoming=new r.SQL.Database(Uint8Array.from(Utilities.base64Decode(body.snapshot)));
    try{
      const tables=incoming.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.map(x=>x[0])||[];
      if(tables.some(x=>!['registrations','registration_starts','registration_welcomes','sqlite_sequence'].includes(x)))throw new Error('Unexpected transfer tables');
      incoming.run(PROFILE_SCHEMA);
      const count=incoming.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0];
      incoming.run("UPDATE registrations SET last_message=0,screenshot_file_id=NULL,screenshot_message=NULL,admin_photo=NULL,admin_card=NULL,photo_delivery='sent',card_delivery=CASE WHEN status='submitted' THEN 'ready' ELSE 'sent' END,cleanup_state=CASE WHEN screenshot_file_id IS NOT NULL THEN 'manual' ELSE cleanup_state END");
      incoming.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
      const config={};for(const [key,value]of Object.entries(body.config||{}))if(key==='ADMIN_IDS'||/^REGISTRATION_(CHAT_URL|INFO_CHAT|CHANNEL_URL|DISCORD_URL|PRIVACY_NOTICE|RETENTION_POLICY|SCREENSHOT_POLICY|RETENTION_DAYS|SCREENSHOT_HOURS|PROCESSING_CONFIRMED|ENABLED)$/.test(key))config[key]=String(value);
      if(!registrationConfigured({...r.env,...config}))throw new Error('Registration configuration is incomplete');
      profileCreate_('profile-before-import.base64',r.env.REGISTRATION_FOLDER_ID,profileRead_(r.env.REGISTRATION_FILE_ID));
      r.persist(incoming.export());p.setProperties({...config,REGISTRATION_REQUIRED:'false',IMPORT_COMPLETE:'true',MIGRATED_COUNT:String(count)});profilePublishMembership_(incoming,{...r.env,...config});p.deleteProperty('IMPORT_SECRET');
      return {ok:true,registrations:count,access_key:p.getProperty('PROFILE_ACCESS_KEY')};
    }finally{incoming.close();}
  });
}
function activateProfile(){
  const p=PropertiesService.getScriptProperties();if(p.getProperty('IMPORT_COMPLETE')!=='true')throw new Error('Transfer registrations before activation');
  const url=p.getProperty('PROFILE_WEB_APP_URL')||ScriptApp.getService().getUrl();if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url))throw new Error('Set PROFILE_WEB_APP_URL to the deployed web app /exec URL');
  const env=p.getProperties();const me=profileTelegram_(env,'getMe',{});if(me.username!=='itmoguessr_profile_bot')throw new Error('Unexpected bot');
  profileTelegram_(env,'getChat',{chat_id:String(env.ADMIN_IDS).split(/[,\s]+/).find(Boolean)});
  let chatReady=false;
  try{const member=profileTelegram_(env,'getChatMember',{chat_id:env.REGISTRATION_INFO_CHAT,user_id:me.id});chatReady=['administrator','creator'].includes(member.status);}catch(error){if(!/^Telegram HTTP (400|403)$/.test(error.message))throw error;}
  p.setProperty('PROFILE_CHAT_READY',String(chatReady));
  profileTelegram_(env,'setMyCommands',{commands:[{command:'register',description:'Регистрация в клубе'},{command:'info',description:'Информация об участнике'},{command:'cancel',description:'Отменить незавершённую анкету'},{command:'privacy',description:'Условия обработки анкеты'}]});
  profileTelegram_(env,'setWebhook',{url:url+'?key='+encodeURIComponent(env.WEBHOOK_SECRET),max_connections:1,drop_pending_updates:false,allowed_updates:['message','callback_query']});
  p.setProperty('PROFILE_ACTIVE','true');if(!ScriptApp.getProjectTriggers().some(x=>x.getHandlerFunction()==='profileMaintenance'))ScriptApp.newTrigger('profileMaintenance').timeBased().everyHours(1).create();
  verifyProfile();if(!chatReady)console.log('Регистрация и API включены. Для /info и приветствий добавь @itmoguessr_profile_bot администратором общего чата и повтори activateProfile.');
}
function profileMaintenance(){if(PropertiesService.getScriptProperties().getProperty('PROFILE_ACTIVE')!=='true')return;withProfile_(r=>{registrationMaintenance(r.env,profileTelegram_);r.env.REGISTRATION_DB.prepare('DELETE FROM profile_updates WHERE updated<?').bind(Math.floor(Date.now()/1000)-604800).run();});}
function verifyProfile(){withProfile_(r=>{const me=profileTelegram_(r.env,'getMe',{}),hook=profileTelegram_(r.env,'getWebhookInfo',{});console.log(JSON.stringify({username:me.username,active:r.env.PROFILE_ACTIVE==='true',chatReady:r.env.PROFILE_CHAT_READY==='true',registrations:r.sqlite.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0],pendingUpdates:hook.pending_update_count,lastError:hook.last_error_message||null}));});}
function doGet(){const p=PropertiesService.getScriptProperties();return ContentService.createTextOutput(JSON.stringify({service:'itmoguessr-profile',ready:Boolean(p.getProperty('REGISTRATION_FILE_ID')),active:p.getProperty('PROFILE_ACTIVE')==='true'})).setMimeType(ContentService.MimeType.JSON);}
function doPost(event){
  const enteredAt=Date.now();
  let body;try{body=JSON.parse(event.postData.contents);}catch(_){throw new Error('Invalid request');}
  if(body.action==='import-profile')return ContentService.createTextOutput(JSON.stringify(importProfile_(body))).setMimeType(ContentService.MimeType.JSON);
  if(body.action==='membership')return ContentService.createTextOutput(JSON.stringify(profileMembership_(body))).setMimeType(ContentService.MimeType.JSON);
  const p=PropertiesService.getScriptProperties();if(p.getProperty('PROFILE_ACTIVE')!=='true'||!profileEqual_(event.parameter?.key,p.getProperty('WEBHOOK_SECRET')))throw new Error('Forbidden');
  if(!Number.isSafeInteger(body.update_id))throw new Error('Invalid update');
  const env=p.getProperties(),route=profileUpdateRoute_(env,body);
  if(route==='ignore')return HtmlService.createHtmlOutput('OK');
  if(route==='info'){profileFastInfo_(env,body,enteredAt);return HtmlService.createHtmlOutput('OK');}
  return withProfile_(r=>{
    if(r.env.REGISTRATION_DB.prepare('SELECT 1 FROM profile_updates WHERE id=?').bind(body.update_id).first())return HtmlService.createHtmlOutput('OK');
    const response=profileUpdate(r.env,body,profileTelegram_);if(response){const payload={...response},method=payload.method;delete payload.method;profileTelegram_(r.env,method,payload);}
    r.env.REGISTRATION_DB.prepare('INSERT INTO profile_updates VALUES(?,?)').bind(body.update_id,Math.floor(Date.now()/1000)).run();
    return HtmlService.createHtmlOutput('OK');
  });
}
