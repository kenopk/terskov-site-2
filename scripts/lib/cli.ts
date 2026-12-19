/** Общий обработчик ошибок для CLI-скриптов: понятное сообщение без стека. */
import { ContentError } from '../../src/content/validate.ts';

export async function runCli(main: () => Promise<void> | void) {
  try {
    await main();
  } catch (e) {
    if (e instanceof ContentError) console.error(`\n✖ ${e.message}\n`);
    else console.error(`\n✖ ${(e as Error).message ?? e}\n`);
    process.exit(1);
  }
}
