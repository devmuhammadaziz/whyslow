export type SafeResult<T> = { ok: true; value: T } | { ok: false; warning: string };

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<SafeResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error("timeout"));
        }, ms);
      }),
    ]);
    return { ok: true, value };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "timeout") {
      return { ok: false, warning: `${label} skipped (too slow)` };
    }
    return { ok: false, warning: `${label} skipped (${message})` };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function safeCall<T>(fn: () => Promise<T>, label: string): Promise<SafeResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, warning: `${label} skipped (${message})` };
  }
}
