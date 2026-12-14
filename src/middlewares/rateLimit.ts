import { Context, MiddlewareFn } from 'grammy';
import { limit } from '@grammyjs/ratelimiter';

type RateLimitInput = {
  text?: string;
  chatType?: string;
  botUsername?: string;
};

/**
 * Decides whether an update should count towards the rate limit.
 *
 * Only updates the bot actually acts on are limited:
 * - commands this bot handles (and, in groups, not addressed to another bot)
 * - free text in private chats (handled by the natural-language command)
 *
 * Everything else (other bots' commands, regular group chatter, service
 * messages, etc.) is ignored, so the bot doesn't reply "too many messages"
 * to traffic it was never going to respond to.
 */
export function shouldRateLimit(
  { text, chatType, botUsername }: RateLimitInput,
  knownCommands: string[]
): boolean {
  if (!text) return false;

  const match = text.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s|$)/);
  if (match) {
    const [, command, target] = match;
    if (
      target &&
      (!botUsername || target.toLowerCase() !== botUsername.toLowerCase())
    ) {
      return false;
    }
    return knownCommands.includes(command);
  }

  return chatType === 'private';
}

export function rateLimit<C extends Context>(
  knownCommands: string[]
): MiddlewareFn<C> {
  const limiter = limit<C, never>({
    timeFrame: 6000,
    limit: 1,
    onLimitExceeded: async (ctx) => {
      console.warn(
        `[rate-limit] User ${ctx.from?.id} (${
          ctx.from?.username || 'unknown'
        }) exceeded rate limit in chat ${ctx.chat?.id}`
      );
      await ctx.reply(
        'Too many messages. Please wait a few seconds before trying again.'
      );
    },
  });

  return (ctx, next) => {
    const message = ctx.message;
    const limited = shouldRateLimit(
      {
        text: message?.text,
        chatType: message?.chat.type,
        botUsername: ctx.me?.username,
      },
      knownCommands
    );
    return limited ? limiter(ctx, next) : next();
  };
}
