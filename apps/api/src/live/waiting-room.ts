/**
 * The waiting room: participants of a group condition wait here until enough others who may work
 * with them are connected. Only connected participants are grouped, first come, first served.
 */

export interface WaitingEntry {
  sessionId: string;
  participantId: string;
  /** Who may be grouped together; see `waitingKey`. */
  key: string;
  /** Members a group needs. */
  size: number;
  /** When the participant started waiting (their session's start), in ms. */
  since: number;
}

/**
 * Participants may work together if they are in the same study, condition and scheduled session,
 * got the same task versions, are in the same team (manual formation), and are all test
 * participants or all not.
 */
export function waitingKey(parts: {
  studyId: string;
  conditionId: string;
  index: number;
  tasks: readonly { id: string; version: string }[];
  team: number | null;
  isTest: boolean;
}): string {
  const tasks = parts.tasks.map((t) => `${t.id}@${t.version}`).join(',');
  return [
    parts.studyId,
    parts.conditionId,
    String(parts.index),
    tasks,
    parts.team === null ? '-' : String(parts.team),
    parts.isTest ? 'test' : 'real',
  ].join('|');
}

export class WaitingRoom {
  readonly #byKey = new Map<string, WaitingEntry[]>();
  readonly #keyOf = new Map<string, string>();

  /**
   * Adds a participant (again, after a reconnection). If that completes a group, its members
   * leave the room and are returned, earliest first.
   */
  add(entry: WaitingEntry): WaitingEntry[] | null {
    this.remove(entry.sessionId);
    const list = [...(this.#byKey.get(entry.key) ?? []), entry].sort((a, b) => a.since - b.since);
    this.#byKey.set(entry.key, list);
    this.#keyOf.set(entry.sessionId, entry.key);
    if (list.length < entry.size) return null;
    const members = list.slice(0, entry.size);
    for (const member of members) this.remove(member.sessionId);
    return members;
  }

  /** Takes a participant out; returns the key they waited under, if they were waiting. */
  remove(sessionId: string): string | null {
    const key = this.#keyOf.get(sessionId);
    if (key === undefined) return null;
    this.#keyOf.delete(sessionId);
    const rest = (this.#byKey.get(key) ?? []).filter((e) => e.sessionId !== sessionId);
    if (rest.length > 0) this.#byKey.set(key, rest);
    else this.#byKey.delete(key);
    return key;
  }

  has(sessionId: string): boolean {
    return this.#keyOf.has(sessionId);
  }

  /** Who waits under a key, earliest first. */
  entries(key: string): readonly WaitingEntry[] {
    return this.#byKey.get(key) ?? [];
  }

  /** Everyone waiting, for the "active now" panel. */
  all(): WaitingEntry[] {
    return [...this.#byKey.values()].flat();
  }
}
