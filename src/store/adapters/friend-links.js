// Friend links: the friendships table is the real list (the database decides who sees what
// from it). These turn its rows into who added whom, and a new friends list into the requests,
// accepts and removals that make the table match.
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const otherOf = (link, me) => (link.requester === me ? link.addressee : link.requester);

// Who counts as "added" on each side, from my friendship rows. Same meaning as v1:
// friends when both have added each other; one side only is a request.
export function friendLists(links, me) {
  const iAdded = new Set();
  const addedMe = new Set();
  for (const l of links) {
    const other = otherOf(l, me);
    if (l.requester === me || l.status === "accepted") iAdded.add(other);
    if (l.addressee === me || l.status === "accepted") addedMe.add(other);
  }
  return { iAdded, addedMe };
}

// What to send to the friendships table so it matches my new `friends` list.
export function friendChanges(links, me, wanted) {
  const want = new Set(wanted);
  const out = { send: [], accept: [], remove: [] };
  const linked = new Map(links.map((l) => [otherOf(l, me), l]));
  for (const id of want) {
    if (id === me || !UUID.test(id)) continue;
    const l = linked.get(id);
    if (!l) out.send.push(id);
    else if (l.addressee === me && l.status === "pending") out.accept.push(id);
  }
  for (const [id, l] of linked) {
    if (want.has(id)) continue;
    // A request someone sent me stays (Ignore hides it); anything else I've stopped wanting goes.
    if (l.requester === me || l.status === "accepted") out.remove.push(l);
  }
  return out;
}
