import { describe, expect, it } from 'vitest';
import { decoder, encoder, Phase, RETARD, Tampon, type EtatRecu } from '../src/famille/etat';
import { enumerer, EXPIRE, nouvelId, Vivants, type Presence } from '../src/famille/presence';
import { APPUI_COURT, Parole, volumeVoix } from '../src/famille/voix';
import { placerEtiquette } from '../src/game/compagnons';
import { initialState, type FlightState } from '../src/game/flight';
import { controlsHelp } from '../src/lib/aide';

const etat = (t: number, s: Partial<FlightState> = {}, p: Partial<EtatRecu> = {}): EtatRecu => ({
  t, s: { ...initialState(0), x: 0, y: 5, z: 0, ...s }, flapping: false, pause: false, parle: false, ciel: null, ...p,
});
const fiche = (id: string, at: number, decor = 'parc'): Presence => ({ id, uid: 'u', name: id, bird: 'mesange', decor, at });

describe('présences', () => {
  it('expire sans nouvelles, revient avec un signe de vie', () => {
    const v = new Vivants();
    v.recevoir([fiche('a', 1000)], 1000);
    expect(v.presents(1000 + EXPIRE - 1)).toHaveLength(1);
    expect(v.presents(1000 + EXPIRE)).toHaveLength(0);
    v.recevoir([fiche('a', 200_000)], 200_000);
    expect(v.presents(200_001)).toHaveLength(1);
  });
  it('horloge du téléphone en avance de 10 min : visible dès le signe de vie suivant', () => {
    const v = new Vivants();
    const now = 10 * 60_000;
    v.recevoir([fiche('a', 0)], now);
    expect(v.presents(now)).toHaveLength(0);
    v.recevoir([fiche('a', 30_000)], now + 30_000);
    expect(v.presents(now + 30_000)).toHaveLength(1);
  });
  it('fiche effacée : parti tout de suite ; le premier arrivé est en tête', () => {
    const v = new Vivants();
    const [a, b] = [nouvelId(1000), nouvelId(2000)];
    v.recevoir([fiche(b, 2000), fiche(a, 1000)], 2000);
    expect(v.presents(2000).map((p) => p.id)).toEqual([a, b]);
    v.recevoir([fiche(b, 2000)], 2001);
    expect(v.presents(2001).map((p) => p.id)).toEqual([b]);
  });
  it('liste de prénoms', () => {
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(enumerer)).toEqual(['', 'A', 'A et B', 'A, B et C']);
  });
});

describe('état envoyé aux autres', () => {
  it('aller-retour, araignée et ciel compris', () => {
    const e = etat(12.5, { mode: 'walk', grounded: true, jumpKind: 'super', jumpT: 0.4, sn: [0, 1, 0], sf: [0, 0, -1], anchor: [1, 2, 3], vy: -2 }, { flapping: true, parle: true, ciel: { time: 0.42, from: 'clair', to: 'pluie', k: 0.5 } });
    const d = decoder(encoder(e))!;
    expect(d).toMatchObject({ t: 12.5, flapping: true, parle: true, pause: false, ciel: e.ciel });
    expect(d.s).toMatchObject({ mode: 'walk', grounded: true, jumpKind: 'super', sn: [0, 1, 0], anchor: [1, 2, 3], vy: -2 });
  });
  it('message abîmé ignoré', () => {
    for (const m of ['', '{', '[]', '[[1,2]]', 'null', JSON.stringify([Array(15).fill('x')]), JSON.stringify([Array(15).fill(99)])]) expect(decoder(m)).toBeNull();
  });
  it('phase déroulée : colibri à 20 images/s, chat à reculons', () => {
    const vol = new Phase();
    let p = 0;
    vol.suivre(p, false);
    for (let i = 0; i < 100; i++) vol.suivre((p = (p + 2.8 * 2) % (Math.PI * 2)), false);
    expect(vol.total).toBeCloseTo(560, 5);
    const sol = new Phase();
    sol.suivre(0.1, true);
    expect(sol.suivre(Math.PI * 2 - 0.1, true)).toBeCloseTo(-0.2, 5);
  });
});

describe('mouvement des autres', () => {
  it('glisse entre deux états, cap par le plus court chemin', () => {
    const b = new Tampon();
    b.recevoir(etat(0, { x: 0, yaw: 3.1 }), 1000);
    b.recevoir(etat(100, { x: 1, yaw: -3.1 }), 1100);
    const m = b.lire(1000 + 50 + RETARD)!;
    expect(m.s.x).toBeCloseTo(0.5);
    expect(Math.abs(m.s.yaw)).toBeGreaterThan(3.1);
  });
  it('réseau irrégulier : le mouvement reste régulier', () => {
    const b = new Tampon();
    const gigue = [0, 60, 10, 90, 0, 40, 80, 5];
    const recus = Array.from({ length: 60 }, (_, i) => ({ t: i * 66, a: 500 + i * 66 + gigue[i % 8] })).sort((p, q) => p.a - q.a);
    let prec: number | null = null;
    let i = 0;
    for (let now = 900; now < 4000; now += 16) {
      while (i < recus.length && recus[i].a <= now) b.recevoir(etat(recus[i].t, { x: recus[i].t / 100 }), recus[i++].a);
      const x = b.lire(now)!.s.x;
      if (prec !== null) expect(x - prec).toBeCloseTo(0.16, 1);
      prec = x;
    }
  });
  it('coupure : prolonge un instant puis s’arrête ; téléportation : pas de glissade', () => {
    const b = new Tampon();
    b.recevoir(etat(0, { x: 0 }), 0);
    b.recevoir(etat(100, { x: 1 }), 100);
    expect(b.lire(10_000)!.s.x).toBeCloseTo(3.5);
    b.recevoir(etat(200, { x: 500 }), 200);
    expect(b.lire(150 + RETARD)!.s.x).toBe(1);
    expect(b.lire(260 + RETARD)!.s.x).toBe(500);
  });
});

describe('voix', () => {
  it('forte de près, faiblit en s’éloignant, jamais tout à fait muette', () => {
    expect(volumeVoix(0)).toBe(1);
    expect(volumeVoix(8)).toBe(1);
    let v = 1;
    for (const d of [10, 20, 40, 80, 160]) {
      expect(volumeVoix(d)).toBeLessThan(v);
      v = volumeVoix(d);
    }
    expect(volumeVoix(40)).toBeCloseTo(1 / 3, 2);
    expect(volumeVoix(5000)).toBeGreaterThan(0.03);
  });
  it('appui bref : ouvre puis ferme ; maintenu : ouvert tant qu’on tient', () => {
    const p = new Parole();
    expect(p.lire(true, 0)).toBe(true);
    expect(p.lire(false, 100)).toBe(true);
    expect(p.lire(false, 9000)).toBe(true);
    expect(p.lire(true, 10_000)).toBe(false);
    expect(p.lire(false, 10_050)).toBe(false);
    expect(p.lire(true, 20_000)).toBe(true);
    expect(p.lire(true, 20_000 + APPUI_COURT + 1)).toBe(true);
    expect(p.lire(false, 20_000 + APPUI_COURT + 2)).toBe(false);
  });
  it('question du navigateur pendant l’appui : le micro reste ouvert', () => {
    const p = new Parole();
    p.lire(true, 0);
    p.garder();
    expect(p.lire(false, 5000)).toBe(true);
    expect(p.lire(true, 6000)).toBe(false);
  });
  it('aide : la touche sert à parler en famille', () => {
    expect(controlsHelp({ cry: 'Miauler', famille: true, walker: true }, 'clavier', (a) => a).some((r) => r.action.startsWith('Parler'))).toBe(true);
  });
});

describe('étiquettes', () => {
  it('à l’écran, sur le bord, et du bon côté quand le joueur est derrière', () => {
    expect(placerEtiquette(0, 0, false, 800, 400)).toMatchObject({ x: 400, y: 200, bord: false });
    const d = placerEtiquette(3, 0, false, 800, 400);
    expect(d).toMatchObject({ bord: true, y: 200 });
    expect(d.x).toBeCloseTo(744);
    // Derrière à droite : la projection est inversée (x négatif), la flèche doit montrer la droite.
    expect(placerEtiquette(-0.5, 0, true, 800, 400).x).toBeCloseTo(744);
    expect(placerEtiquette(0, 0, true, 800, 400)).toMatchObject({ bord: true, x: 400 });
  });
});
