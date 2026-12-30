/**
 * A web host gives up on an answer that takes too long to start; Netlify does so after 20 seconds. Work that needs longer
 * gets a number instead, and the app asks for that number until the work is done.
 */
import { randomUUID } from "node:crypto";

interface Job<T> {
  promise: Promise<T>;
  abort: AbortController;
  /** Cancels the work when nobody asks for it any more. */
  forgotten?: NodeJS.Timeout;
}

export class Patience<T> {
  readonly #jobs = new Map<string, Job<T>>();
  readonly #answerMs: number;
  readonly #forgetMs: number;

  constructor(answerMs = 12_000, forgetMs = 30_000) {
    this.#answerMs = answerMs;
    this.#forgetMs = forgetMs;
  }

  /** `gone` is aborted when the client leaves before it has an answer. */
  start(work: (signal: AbortSignal) => Promise<T>, gone: AbortSignal): Promise<T | { job: string }> {
    const abort = new AbortController();
    const job: Job<T> = { promise: work(abort.signal), abort };
    // Between two questions nobody listens, and a failure then must not stop the server.
    job.promise.catch(() => {});
    return this.#wait(randomUUID(), job, gone);
  }

  /** Null when there is no such job. */
  ask(id: string, gone: AbortSignal): Promise<T | { job: string }> | null {
    const job = this.#jobs.get(id);
    return job ? this.#wait(id, job, gone) : null;
  }

  async #wait(id: string, job: Job<T>, gone: AbortSignal): Promise<T | { job: string }> {
    clearTimeout(job.forgotten);
    const leave = () => { this.#jobs.delete(id); job.abort.abort(); };
    if (gone.aborted) leave();
    gone.addEventListener("abort", leave, { once: true });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => { timer = setTimeout(resolve, this.#answerMs, "late"); });
    try {
      const first = await Promise.race([job.promise.then((value) => ({ value })), late]);
      if (first !== "late") {
        this.#jobs.delete(id);
        return first.value;
      }
      this.#jobs.set(id, job);
      job.forgotten = setTimeout(leave, this.#forgetMs).unref();
      return { job: id };
    } catch (e) {
      this.#jobs.delete(id);
      throw e;
    } finally {
      clearTimeout(timer);
      gone.removeEventListener("abort", leave);
    }
  }
}
