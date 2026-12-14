import { shouldRateLimit } from './rateLimit';

const commands = ['birthdays', 'add', 'birthdaybot'];
const botUsername = 'BirthdayBot';

describe('shouldRateLimit', () => {
  it('limits commands this bot handles', () => {
    expect(
      shouldRateLimit(
        { text: '/birthdays', chatType: 'group', botUsername },
        commands
      )
    ).toBe(true);
    expect(
      shouldRateLimit(
        { text: '/add John, 1990-01-01', chatType: 'group', botUsername },
        commands
      )
    ).toBe(true);
  });

  it('limits commands explicitly addressed to this bot', () => {
    expect(
      shouldRateLimit(
        { text: '/birthdays@birthdaybot', chatType: 'supergroup', botUsername },
        commands
      )
    ).toBe(true);
  });

  it('ignores commands it does not handle', () => {
    expect(
      shouldRateLimit(
        { text: '/roll 2d6', chatType: 'group', botUsername },
        commands
      )
    ).toBe(false);
  });

  it('ignores known command names addressed to another bot', () => {
    expect(
      shouldRateLimit(
        { text: '/add@SomeOtherBot foo', chatType: 'group', botUsername },
        commands
      )
    ).toBe(false);
  });

  it('ignores commands that merely start with a known name', () => {
    expect(
      shouldRateLimit(
        { text: '/address', chatType: 'group', botUsername },
        commands
      )
    ).toBe(false);
  });

  it('ignores plain group messages', () => {
    expect(
      shouldRateLimit({ text: 'hello', chatType: 'group', botUsername }, commands)
    ).toBe(false);
  });

  it('limits plain text in private chats', () => {
    expect(
      shouldRateLimit(
        { text: 'add John on 1 Jan', chatType: 'private', botUsername },
        commands
      )
    ).toBe(true);
  });

  it('ignores updates without text', () => {
    expect(shouldRateLimit({ chatType: 'private', botUsername }, commands)).toBe(
      false
    );
  });
});
