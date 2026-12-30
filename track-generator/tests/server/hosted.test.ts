import { request } from "node:http";
import { afterAll, describe, expect, test } from "vitest";
import { createApi } from "../../server/http.ts";
import { Patience } from "../../server/patience.ts";
import type { BuildService } from "../../server/builds.ts";
import { ApiError } from "../../server/errors.ts";
import { spec } from "./helpers.ts";

let build: (signal: AbortSignal) => Promise<unknown> = async () => ({ id: "x" });
const service = { solidcraft: async () => ({ version: "1", path: "/secret/place" }), build: (_: unknown, __: unknown, signal: AbortSignal) => build(signal) } as unknown as BuildService;
const server = createApi({ service, hosted: true, patience: new Patience(60, 150) });
const port = await new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
afterAll(() => void server.close());

const ask = (method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; body: any }> =>
  new Promise((resolve, reject) => {
    const r = request({ host: "127.0.0.1", port, method, path, headers: { Host: "trains.example", "Content-Type": "application/json", ...headers } }, (response) => {
      let text = "";
      response.setEncoding("utf8").on("data", (d: string) => (text += d)).on("end", () => resolve({ status: response.statusCode!, body: JSON.parse(text) }));
    });
    r.on("error", reject);
    r.end(body === undefined ? undefined : JSON.stringify(body));
  });
const post = () => ask("POST", "/api/build", { Origin: "https://trains.example" }, { spec: spec("straight") });
const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(resolve, ms, value));

describe("on a public host", () => {
  test("only its own pages may ask, and it does not tell where SolidCraft is", async () => {
    expect((await ask("GET", "/api/health")).body).toEqual({ ok: true, solidcraft: { found: true, version: "1" } });
    expect((await ask("GET", "/api/health", { Origin: "https://trains.example" })).status).toBe(200);
    for (const Origin of ["https://evil.example", "http://trains.example", "null"]) expect((await ask("GET", "/api/health", { Origin })).status, Origin).toBe(403);
    expect((await ask("GET", "/api/health", { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  });

  test("quick work is answered at once, slow work through a job", async () => {
    expect(await post()).toEqual({ status: 200, body: { id: "x" } });
    build = () => after(150, { id: "slow" });
    let answer = await post();
    expect(answer.status).toBe(202);
    const { job } = answer.body;
    let rounds = 0;
    while (answer.status === 202 && rounds++ < 10) answer = await ask("GET", `/api/jobs/${job}`);
    expect(answer).toEqual({ status: 200, body: { id: "slow" } });
    expect((await ask("GET", `/api/jobs/${job}`)).status).toBe(404);
  });

  test("a failure between two questions is told at the next one", async () => {
    build = () => after(90, 0).then(() => { throw new ApiError(500, "build-failed", "no"); });
    const { body } = await post();
    await after(60, 0);
    expect(await ask("GET", `/api/jobs/${body.job}`)).toMatchObject({ status: 500, body: { error: { code: "build-failed" } } });
  });

  test("work that nobody asks for is cancelled", async () => {
    let cancelled = false;
    build = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => { cancelled = true; reject(new Error("cancelled")); }));
    const { status, body } = await post();
    expect(status).toBe(202);
    await after(250, 0);
    expect(cancelled).toBe(true);
    expect((await ask("GET", `/api/jobs/${body.job}`)).status).toBe(404);
  });
});
