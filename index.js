import { registrationMessage, registrationCallback, registrationGreeting, registrationKeyboard, registrationReplyTo } from './registration.js';

export const gameLink = 'https://t.me/itmoguessr_bot';
export async function profileUpdate(env, update, send) {
  if (update.callback_query) {
    return await registrationCallback(env, update.callback_query, send) || {
      method:'answerCallbackQuery', callback_query_id:update.callback_query.id, text:'Эта кнопка относится к игровому боту.',
    };
  }
  const message = update.message;
  if (!message?.chat || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.new_chat_members) { await registrationGreeting(env, message, send); return null; }
  const [raw = '', ...tokens] = (message.text || '').trim().split(/\s+/);
  const username = (env.PROFILE_BOT_USERNAME || 'itmoguessr_profile_bot').toLowerCase();
  if (raw.startsWith('/') && raw.includes('@') && raw.split('@')[1].toLowerCase() !== username) return null;
  let command = raw.startsWith('/') ? raw.split('@')[0].toLowerCase() : '';
  if (message.chat.type !== 'private' && command !== '/info') return null;
  if (command === '/start') command = '/register';
  const response = await registrationMessage(env, message, command, tokens.join(' '), send);
  if (response) return {method:'sendMessage',chat_id:message.chat.id,...response,
    ...(command === '/info' ? registrationReplyTo(message) : {}),
    ...(message.chat.type === 'private' ? {reply_markup:response.reply_markup || registrationKeyboard(response.text)} : {})};
  if (message.chat.type !== 'private') return null;
  return {method:'sendMessage',chat_id:message.chat.id,text:
    ['/add','/done','/top','/weekly','/monthly','/rating','/status'].includes(command) || message.location
      ? 'Игра, панорамы и рейтинги — в игровом боте: '+gameLink
      : 'Регистрация в клубе — /register. Информация об участнике — /info @username в чате клуба. Игра: '+gameLink};
}
