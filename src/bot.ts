import express, { NextFunction, Request, Response } from 'express';
import { Bot, Context, GrammyError, HttpError } from 'grammy';
import proxy from 'express-http-proxy';
import {
  birthdaysCommand,
  listCommand,
  nextCommand,
  addCommand,
  removeCommand,
  helpCommand,
  magicCommand,
  configCommand,
  allBirthdaysCommand,
  allCommands,
  startCommand,
  feedbackCommand,
} from './commands';
import { insertGroupChat } from './postgres';
import { setConfigForGroup } from './config';
import { withChatId, withReply } from './middlewares';
import { rateLimit } from './middlewares/rateLimit';
import { t } from 'i18next';
import './i18n';

import apiRoutes from './api';
import miniappRoutes from './api/miniapp';
import calendarRoutes from './api/calendar';
import triggerEndpoint from './endpoints/trigger';
import setLanguage from './middlewares/setLanguage';
import nunjucks from 'nunjucks';
import { isGroup } from './utils';

export type MyContext = Context & { parsedChatId: number } & {
  config: CtxConfig;
};
interface CtxConfig {
  language: string;
}
const bot = new Bot<MyContext>(process.env.TELEGRAM_TOKEN, {
  client: {
    environment: (process.env.BOT_ENV as 'prod' | 'test' | undefined) || 'prod',
  },
});

/** sorry everyone!! **/
// @ts-ignore
BigInt.prototype['toJSON'] = function () {
  return this.toString();
};
/** ---- ignore, proceed ---- **/

const COMMANDS = {
  birthdays: ['aniversarios', 'birthdays'],
  list: ['idades', 'list', 'ages'],
  next: ['proximo', 'next'],
  config: ['config'],
  help: ['ajuda', 'help'],
  all: ['all', 'calendar'],
  start: ['start'],
  feedback: ['feedback'],
  debug: ['debug'],
  add: ['add'],
  remove: ['remove'],
  magic: ['birthdaybot'],
};

// Only rate limit updates the bot actually handles - otherwise other bots'
// commands (or general chatter) in groups trigger "too many messages" replies.
bot.use(rateLimit(Object.values(COMMANDS).flat()));

bot.use(setLanguage);

bot.command(COMMANDS.birthdays, withChatId, birthdaysCommand);
bot.command(COMMANDS.list, withChatId, listCommand);
bot.command(COMMANDS.next, withChatId, nextCommand);
bot.command(COMMANDS.config, withChatId, configCommand);
bot.command(COMMANDS.help, helpCommand);

bot.command(COMMANDS.all, allBirthdaysCommand);
bot.command(COMMANDS.start, startCommand);
bot.command(COMMANDS.feedback, feedbackCommand);

bot.command(COMMANDS.debug, debug);

async function debug(ctx: MyContext) {
  console.log(JSON.stringify(ctx, null, 2));
}

// /add name, date
// /add name, date, chatId (for private chats)
bot.command(COMMANDS.add, withChatId, addCommand);
bot.command(COMMANDS.remove, withChatId, removeCommand);

bot.command(COMMANDS.magic, withChatId, magicCommand);

// Triggers
bot.on('message:new_chat_members:me', async (ctx) => {
  if ('title' in ctx.chat) {
    const msg = t('welcomeGroup', {
      chatId: ctx.chat.id,
      chatTitle: ctx.chat.title,
    });

    ctx.reply(msg, {
      parse_mode: 'Markdown',
    });

    await insertGroupChat({
      id: ctx.chat.id,
      name: ctx.chat.title || 'Unknown group',
    });

    const masterId = ctx.from.id;

    await setConfigForGroup(ctx.chat.id, { masterId, notificationHour: 8 });
  }
});

bot.on(
  'message:text',
  withChatId,
  withReply,
  async function (ctx, next) {
    if (isGroup(ctx.chat)) return;
    console.log(
      `[message:text] userId=${ctx.from?.id} username=${
        ctx.from?.username || 'unknown'
      } chatId=${ctx.chat.id} text="${ctx.message?.text}"`
    );
    return await next();
  },
  magicCommand // only runs on pvt
);

// Command reference
bot.api.setMyCommands(allCommands);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.use('/api/miniapp', miniappRoutes);
app.use('/api', apiRoutes);
app.use('/calendar', calendarRoutes);

if (!process.env.IS_DEV) {
  // prod
  nunjucks.configure('web/dist', {
    autoescape: true,
    express: app,
  });

  app.set('view engine', 'html');

  app.get('/web', function (req, res) {
    res.render('index', {
      botHost: process.env.BOT_HOST,
    });
  });

  app.use('/web', express.static('web/dist'));
} else {
  // dev
  app.get('/web*', proxy('localhost:5173'));
}

app.post('/trigger', async (req, res, next) => {
  try {
    const birthdays = await triggerEndpoint({
      sendMessage: async (id: number, msg: string, opts?: any) =>
        await bot.api.sendMessage(id, msg, opts),
    });
    res.json({ birthdays });
  } catch (err) {
    next(err);
  }
});

// error handling
bot.catch(async (err) => {
  const ctx = err.ctx;
  console.error(`Error while handling update ${ctx.update.update_id}:`);
  const e = err.error;
  if (e instanceof GrammyError) {
    console.error('Error in request:', e);
  } else if (e instanceof HttpError) {
    console.error('Could not contact Telegram:', e);
  } else {
    console.error('Unknown error:', e);
  }

  await ctx.reply(
    t('errors.internalError', { message: (e as any).description }),
    {
      parse_mode: 'Markdown',
    }
  );
});

// express error handling
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error(err.stack);
  res.status(500).end();
});

// Start the bot
if (process.env.NODE_ENV === 'production') {
  // Using Webhook in production
  // We handle the webhook manually instead of using webhookCallback so we can
  // respond 200 immediately and process the update in the background.
  // This prevents Telegram from retrying when slow commands (e.g. magicCommand
  // calling OpenAI) take longer than Telegram's timeout.
  console.log('Using webhooks');
  app.use((req, res) => {
    res.status(200).end();
    bot.handleUpdate(req.body).catch((err) => {
      console.error('Error handling update:', err);
    });
  });
} else {
  // Use Long Polling for development
  console.log('Using long polling');
  bot.start();
}

const server = app.listen(PORT, async () => {
  if (process.env.NODE_ENV === 'production') {
    await bot.init();
  }
  console.log('HTTP server started');
  console.log(`Bot listening on port ${PORT}`);
});
