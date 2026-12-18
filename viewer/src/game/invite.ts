// Invite links: /?u=<github-login> opens straight into that universe; / is the trending hub.

const LOGIN = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;

/** The universe an invite link points at: a GitHub login, or "trending" when absent or invalid. */
export function inviteTarget(search: string): string {
  const u = new URLSearchParams(search).get("u")?.trim().replace(/^@/, "") ?? "";
  return u && u.toLowerCase() !== "trending" && LOGIN.test(u) ? u : "trending";
}

/** Path (with query) that opens the given room: "/" for the hub, "/?u=login" for a universe. */
export function invitePath(room: string, squad = ""): string {
  const path = room.startsWith("u:") ? `/?u=${encodeURIComponent(room.slice(2))}` : "/";
  return squad ? path + "#squad=" + squad : path;
}

/** Squad codes group pilots in a public universe. They are not secrets. */
export function squadFromHash(hash: string) {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("squad") ?? "";
  return /^[a-f0-9]{8}$/.test(code) ? code : "";
}
export function createSquad() {
  return crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, "0");
}
