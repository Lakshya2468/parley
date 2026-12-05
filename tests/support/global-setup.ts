// Starts the mock platform APIs and a throwaway Parley server (its own data folder and build folder,
// demo mode, no AI keys), creates the owner account, and hands the details to the tests.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { startMocks } from "./mock-platforms";

export const MOCK_PORT = 4398;
export const SERVER_PORT = Number(process.env.PARLEY_TEST_PORT || 4397);

declare module "vitest" {
  export interface ProvidedContext {
    baseUrl: string;
    mockBase: string;
    mockLog: string;
    dataDir: string;
    cookie: string;
  }
}

async function waitForServer(url: string, child: ChildProcess, ms = 180_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (child.exitCode !== null) throw new Error(`Test server exited with code ${child.exitCode}`);
    try {
      const r = await fetch(url, { redirect: "manual" });
      if (r.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Test server did not start within ${ms / 1000}s`);
}

export default async function setup(project: TestProject) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "parley-test-"));
  const dataDir = path.join(tmp, "data");
  const mockLog = path.join(tmp, "mock.log");
  const mockBase = `http://127.0.0.1:${MOCK_PORT}`;
  const baseUrl = `http://127.0.0.1:${SERVER_PORT}`;
  const mocks = await startMocks(MOCK_PORT, mockLog);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // No AI keys: demo mode answers instantly and deterministically.
    GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", DATABASE_URL: "",
    STRIPE_SECRET_KEY: "",
    NEXT_DIST_DIR: ".next-test",
    PARLEY_DATA_DIR: dataDir,
    PUBLIC_URL: baseUrl,
    PARLEY_ALLOW_PRIVATE_URLS: "1",
    PARLEY_METERED: "1",
    PARLEY_DISABLE_JOBS: "1",
    SLACK_API_BASE: `${mockBase}/slack`,
    META_GRAPH_BASE: `${mockBase}/graph`,
    TELEGRAM_API_BASE: `${mockBase}/tg`,
    TWILIO_API_BASE: `${mockBase}/twilio`,
    CALENDLY_API_BASE: `${mockBase}/calendly`,
    STRIPE_API_BASE: `${mockBase}/stripe`,
    PARLEY_TEST_API_BASE: `${mockBase}/x`,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  // Run Next's CLI through Node: node_modules/.bin/next is a shell shim (next.cmd on Windows) that spawn() can't start directly.
  const next = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [next, "dev", "--turbopack", "-p", String(SERVER_PORT), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"] });
  const output: string[] = [];
  child.stdout?.on("data", (d) => output.push(String(d)));
  child.stderr?.on("data", (d) => output.push(String(d)));

  const teardown = async () => {
    child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 500));
    mocks.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };

  try {
    await waitForServer(`${baseUrl}/login`, child);
    const r = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "parley" },
      body: JSON.stringify({ name: "Owner", email: "owner@example.com", password: "supersecret1", workspaceName: "Acme" }),
    });
    const cookie = r.headers.get("set-cookie")?.split(";")[0] || "";
    if (!r.ok || !cookie.startsWith("pl_session=")) throw new Error(`Owner setup failed: ${r.status} ${await r.text()}`);
    project.provide("baseUrl", baseUrl);
    project.provide("mockBase", mockBase);
    project.provide("mockLog", mockLog);
    project.provide("dataDir", dataDir);
    project.provide("cookie", cookie);
  } catch (e) {
    console.error(output.join("").slice(-4000));
    await teardown();
    throw e;
  }
  return teardown;
}
