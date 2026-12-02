// Server-sent-event hub for live dashboard and widget updates, plus team presence.
const channels = new Map(); // key -> Set<send>
const presence = new Map(); // workspaceId -> Map<userId, count>

export function subscribe(key, send, req) {
  if (!channels.has(key)) channels.set(key, new Set());
  channels.get(key).add(send);
  req.on("close", () => {
    channels.get(key)?.delete(send);
    if (!channels.get(key)?.size) channels.delete(key);
  });
}

export function publish(key, event, data) {
  for (const send of channels.get(key) || []) {
    try { send(event, data); } catch {}
  }
}

export const toWorkspace = (workspaceId, event, data) => publish(`ws:${workspaceId}`, event, data);
export const toConversation = (convId, event, data) => publish(`conv:${convId}`, event, data);

export function markOnline(workspaceId, userId, req) {
  if (!presence.has(workspaceId)) presence.set(workspaceId, new Map());
  const m = presence.get(workspaceId);
  m.set(userId, (m.get(userId) || 0) + 1);
  req.on("close", () => {
    const n = (m.get(userId) || 1) - 1;
    if (n <= 0) m.delete(userId); else m.set(userId, n);
  });
}

export function onlineUsers(workspaceId) {
  return [...(presence.get(workspaceId)?.keys() || [])];
}
