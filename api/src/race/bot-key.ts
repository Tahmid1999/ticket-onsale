// Unset BOT_KEY means no caller is a bot, so an empty header can never match.
export const isBotKey = (header: unknown) =>
  !!process.env.BOT_KEY && header === process.env.BOT_KEY;
