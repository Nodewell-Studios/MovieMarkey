// The mutation check's test reporter (scripts/mutation-check.mjs): one line of JSON per test
// that passed or failed, with how it failed. The check needs to tell a test that CAUGHT a planted
// bug (an assert failed, or a wait for something on the page never happened) from one that
// merely crashed or timed out, and Node's own reporters only print that as text.
export default async function* reporter(source) {
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const d = event.data, err = d.details?.error;
    if (d.details?.type === "suite") continue;
    yield JSON.stringify({
      ok: event.type === "test:pass",
      name: d.name,
      skip: Boolean(d.skip || d.todo),
      failureType: err?.failureType ?? null,
      causeName: err?.cause?.name ?? null,
      causeCode: err?.cause?.code ?? null,
      message: String(err?.cause?.message ?? err?.message ?? "").slice(0, 200),
    }) + "\n";
  }
}
