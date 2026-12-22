// Shared by the sync socket and the HTTP API.
const secretPattern = /^[\w-]{32}$/;

// Who a connection or request acts for. A local superuser owns every run and
// exists only on a server that is not hosted. A keyed owner owns the runs its
// key created. A guest holds one run through an invite.
export function access(_run, role, extra = {}) {
  return { role, name: role === "owner" ? "Owner" : extra.name, ...extra };
}
export const superuser = (a) => a.role === "owner" && !a.owner;
export function visible(run, a, runId) {
  if (superuser(a)) return run.runs.has(runId);
  if (a.role === "owner") return !!run.owner(runId) && run.owner(runId) === a.owner;
  return a.run === runId;
}
// Runs this access may read, in creation order.
export function owned(run, a) {
  return [...run.runs.values()].filter((r) => visible(run, a, r.id));
}
export function ownerKey(value) {
  return typeof value === "string" && secretPattern.test(value) ? value : undefined;
}

