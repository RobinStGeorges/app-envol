// Missions réussies et meilleurs temps, gardés sur le téléphone (localStorage), par mission.
export interface MissionRecord {
  done: boolean;
  /** Meilleur temps (s), pour les missions chronométrées. */
  best?: number;
}

const KEY = 'envol:missions';

/** Lecture tolérante (fichier abîmé ou ancien format → rien). Pure. */
export function parseRecords(raw: unknown): Record<string, MissionRecord> {
  const out: Record<string, MissionRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    out[id] = { done: r.done === true, best: typeof r.best === 'number' && Number.isFinite(r.best) && r.best > 0 ? r.best : undefined };
  }
  return out;
}

export function loadRecords(): Record<string, MissionRecord> {
  try {
    const s = localStorage.getItem(KEY);
    return parseRecords(s ? JSON.parse(s) : null);
  } catch {
    return {};
  }
}

/** Enregistre une réussite ; dit si c'est un nouveau record. Pure sur `records` (renvoie une copie). */
export function withSuccess(records: Record<string, MissionRecord>, id: string, time: number, timed: boolean) {
  const old = records[id];
  const record = timed && (old?.best === undefined || time < old.best);
  const next = { ...records, [id]: { done: true, best: timed ? (record ? time : old?.best) : undefined } };
  return { records: next, record, first: !old?.done };
}

export function saveRecords(records: Record<string, MissionRecord>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    // Stockage plein ou désactivé : tant pis, la mission reste réussie pour cette partie.
  }
}

/** « 1:23,4 » ou « 42,1 s ». */
export function formatTime(s: number): string {
  const t = Math.round(s * 10) / 10;
  if (t < 60) return `${t.toFixed(1).replace('.', ',')} s`;
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0').replace('.', ',')}`;
}
