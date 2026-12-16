// Runs a server function (supabase/functions/<name>/index.ts) inside a test, without Deno and
// without Supabase. The function is bundled with esbuild, the same way a deploy bundles it, and
// the three things it reaches for from outside are swapped for pretend ones:
//   - `Deno` (its settings and `Deno.serve`): settings come from `env`, and the handler given to
//     Deno.serve is handed back to the test.
//   - `@supabase/supabase-js` and `@negrel/webpush` (named in each function's deno.json):
//     pretend modules (see fakeSupabase).
//   - `../_shared/src/...`: read straight from `src/`, so `npm run functions:shared` isn't needed first.
//
//   const fn = await loadFunction("push", { env: { SUPABASE_URL: "https://x.supabase.co" }, supabase });
//   const res = await fn(post({ key: true }, { Authorization: "Bearer ..." }));
//
// If you do this: change a function so it throws on start-up (a typo in an import)
// Then this happens: loadFunction fails in the test, before the broken function is deployed.
import { build } from "esbuild";
import { writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../..", import.meta.url).pathname;
let n = 0;

const outside = {
  name: "outside",
  setup(b) {
    // The shared logic the functions import is a copy of src/ (scripts/sync-shared.mjs).
    b.onResolve({ filter: /\/_shared\/src\// }, (a) => ({ path: join(ROOT, "src", a.path.split("/_shared/src/")[1]) }));
    // If you do this: let a function's outside package resolve from node_modules
    // Then this happens: the test runs the real Supabase client, which reaches the live server.
    b.onResolve({ filter: /^(npm:|jsr:|@supabase\/supabase-js$|@negrel\/webpush$)/ }, (a) => ({ path: a.path, namespace: "pretend" }));
    b.onLoad({ filter: /supabase-js/, namespace: "pretend" }, () => ({ contents: "export const createClient = (...a) => globalThis.__fn.supabase.createClient(...a);" }));
    b.onLoad({ filter: /webpush/, namespace: "pretend" }, () => ({
      contents: ["exportVapidKeys", "generateVapidKeys", "importVapidKeys", "exportApplicationServerKey"].map((k) => `export const ${k} = (...a) => globalThis.__fn.webpush.${k}(...a);`).join("\n")
        + "\nexport const ApplicationServer = { new: (...a) => globalThis.__fn.webpush.ApplicationServer.new(...a) };\nexport class PushMessageError extends Error { isGone() { return false; } }",
    }));
  },
};

// Bundles and starts one function. Returns its handler: (Request) => Promise<Response>.
export async function loadFunction(name, { env = {}, supabase, webpush = {}, file = "index.ts" } = {}) {
  const out = await build({
    entryPoints: [join(ROOT, "supabase/functions", name, file)], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent", plugins: [outside],
  });
  let handler = null;
  globalThis.__fn = { supabase, webpush };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  const dir = await mkdtemp(join(tmpdir(), "mm-fn-"));
  const path = join(dir, `${name}-${n++}.mjs`);
  await writeFile(path, out.outputFiles[0].text);
  await import(pathToFileURL(path).href);
  if (!handler) throw new Error(`supabase/functions/${name}/${file} never called Deno.serve`);
  return handler;
}

// A pretend Supabase. `user` is who auth.getUser() says is signed in (null: nobody). `table`
// answers a finished query: (table name, the calls made on it) => { data, error, count }. `rpc`
// answers a database function: (name, args) => { data, error }. Every call is kept in `.calls`.
export function fakeSupabase({ user = null, table = () => ({ data: null, error: null }), rpc = () => ({ data: true, error: null }) } = {}) {
  const calls = [];
  const query = (name) => {
    const steps = [];
    const q = new Proxy({}, {
      get(_t, key) {
        if (key === "then") return (ok, bad) => { calls.push({ table: name, steps }); return Promise.resolve(table(name, steps)).then(ok, bad); };
        return (...args) => { steps.push([key, ...args]); return q; };
      },
    });
    return q;
  };
  const client = (url, key, options) => ({
    auth: {
      getUser: async () => ({ data: { user: options?.global?.headers?.Authorization ? user : null } }),
      admin: { deleteUser: async (id) => { calls.push({ deleteUser: id }); return { error: null }; } },
    },
    from: (name) => query(name),
    rpc: async (fn, args) => { calls.push({ rpc: fn, args }); return rpc(fn, args); },
  });
  return { createClient: client, calls };
}

// A sign-in token like Supabase's (three dot-joined parts; only the middle one is read).
export const token = (claims = {}) => `Bearer x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;

// A POST as the site sends it. `body` that isn't a string is sent as JSON.
export function post(body, headers = {}, url = "https://x.supabase.co/functions/v1/fn") {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

// A POST whose body arrives in pieces with NO Content-Length, the way someone would send one
// to slip past a size check that trusts the header.
export function stream(bytes, headers = {}) {
  const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes; i += 1000) c.enqueue(new Uint8Array(Math.min(1000, bytes - i)).fill(32)); c.close(); } });
  return new Request("https://x.supabase.co/functions/v1/fn", { method: "POST", headers, body, duplex: "half" });
}
