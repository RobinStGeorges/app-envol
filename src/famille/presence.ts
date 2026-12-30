// Qui vole en ce moment, et sur quelle carte. Contrat du « facteur » (Firestore en ligne, BroadcastChannel dans le
// bac à sable) et tri des présences encore vivantes. Pur, testé.

/** Un vol en cours : une fiche par partie lancée (deux appareils du même compte = deux fiches). */
export interface Presence {
  /** Identifiant de la partie ; commence par l'heure d'arrivée : le plus petit est là depuis le plus longtemps. */
  id: string;
  uid: string;
  name: string;
  bird: string;
  decor: string;
  /** Dernier signe de vie (ms, heure du serveur). */
  at: number;
}

/** Message de mise en relation entre deux joueurs (description WebRTC). */
export interface Appel {
  from: string;
  to: string;
  kind: 'offre' | 'reponse';
  /** Numéro de la tentative : une réponse à une ancienne offre est ignorée. */
  essai: string;
  sdp: string;
}

/** Transport des présences et des appels, limité à la famille. */
export interface Famille {
  moi: { uid: string; name: string };
  suivre(cb: (l: Presence[]) => void): () => void;
  /** Annonce la partie, ou donne un signe de vie. */
  annoncer(p: Omit<Presence, 'at'>): void;
  partir(id: string): void;
  ecouter(id: string, cb: (a: Appel) => void): () => void;
  appeler(a: Appel): void;
}

/** Signe de vie toutes les 30 s ; au-delà de 90 s sans nouvelles, le joueur est parti (téléphone éteint, réseau perdu). */
export const SIGNE_DE_VIE = 30_000;
export const EXPIRE = 90_000;

export function nouvelId(now = Date.now(), rnd: () => number = Math.random): string {
  return now.toString(36).padStart(9, '0') + '-' + Math.floor(rnd() * 36 ** 6).toString(36).padStart(6, '0');
}

/**
 * Garde les joueurs dont on a des nouvelles. L'heure du téléphone peut être fausse : dès qu'une fiche bouge sous
 * nos yeux, on compte à partir de ce moment-là plutôt qu'avec l'heure écrite dedans.
 */
export class Vivants {
  private vu = new Map<string, { at: number; local: number }>();
  private liste: Presence[] = [];
  recevoir(l: Presence[], now: number): void {
    for (const p of l) {
      const v = this.vu.get(p.id);
      if (!v) this.vu.set(p.id, { at: p.at, local: Math.min(now, p.at) });
      else if (v.at !== p.at) this.vu.set(p.id, { at: p.at, local: now });
    }
    const ids = new Set(l.map((p) => p.id));
    for (const id of this.vu.keys()) if (!ids.has(id)) this.vu.delete(id);
    this.liste = l;
  }
  presents(now: number): Presence[] {
    return this.liste.filter((p) => now - this.vu.get(p.id)!.local < EXPIRE).sort((a, b) => (a.id < b.id ? -1 : 1));
  }
}

/** « Justine », « Justine et Robin », « Justine, Robin et Léa ». */
export function enumerer(noms: string[]): string {
  return noms.length < 2 ? (noms[0] ?? '') : `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}
