const AIAnswerRunner = {
  async retry(work, maxRetries, signal, onRetry = () => {}) {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      try { return await work(attempt); }
      catch (error) {
        signal?.throwIfAborted();
        if (error.contextLimit || !error.retryable || attempt >= maxRetries) throw error;
        onRetry(error, attempt + 1);
        await new Promise((resolve, reject) => {
          const cancel = () => { clearTimeout(timer); reject(signal.reason); };
          const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); },
            1000 * (2 ** attempt) + Math.floor(Math.random() * 250));
          signal?.addEventListener('abort', cancel, { once: true });
        });
      }
    }
  },
  async pool(concurrency, worker, controller) {
    let failure;
    const run = async () => {
      try { await worker(); }
      catch (error) {
        failure ??= error;
        controller?.abort();
      }
    };
    await Promise.all(Array.from({ length: concurrency }, run));
    if (failure) throw failure;
  }
};
FK.ai.answer.runner = AIAnswerRunner;
