// Ambiance sonore des cartes, entièrement synthétisée avec la Web Audio API (aucun fichier son à télécharger) :
//   - nature : vent, vagues, ruissellement, chants d'oiseaux, cris de buse et de mouettes, grillons, hulotte,
//     pic, coucou, voiture qui passe au loin, sonnailles ;
//   - musique : nappe très douce (accords lents) et quelques notes de carillon, dans une gamme pentatonique.
// Les événements (cris, chants, voitures) arrivent au hasard, avec des pauses : rien ne tourne en boucle visible.
//
// La « recette » de chaque carte est une donnée pure (testée) ; le moteur audio la joue.

import type { Cri } from './cris';

export type Layer =
  | 'vent'
  | 'brise'
  | 'vagues'
  | 'feuillage'
  | 'oiseaux'
  | 'buse'
  | 'mouettes'
  | 'voiture'
  | 'grillons'
  | 'hulotte'
  | 'pic'
  | 'coucou'
  | 'chien'
  | 'sonnailles';

export interface Recipe {
  /** Sons de nature, avec leur intensité relative (0..1). */
  layers: Partial<Record<Layer, number>>;
  /** Niveau global des sons de nature (pour que toutes les cartes sonnent aussi fort). */
  level: number;
  /** Musique : note de base (Hz) et couleur (gamme majeure ou mineure pentatonique). */
  music: { root: number; mode: 'majeur' | 'mineur' };
}

/** Ambiance de chaque carte (fonction pure). */
export function recipeFor(decorId: string): Recipe {
  switch (decorId) {
    case 'montagne':
      return { level: 1.2, layers: { vent: 1, buse: 0.9, sonnailles: 0.35 }, music: { root: 196, mode: 'majeur' } }; // sol
    case 'mer':
      return { level: 1, layers: { vagues: 1, mouettes: 0.9, brise: 0.5 }, music: { root: 220, mode: 'majeur' } }; // la
    case 'maison':
      return { level: 3.6, layers: { oiseaux: 1, brise: 0.35, voiture: 0.7, coucou: 0.3 }, music: { root: 261.6, mode: 'majeur' } }; // do
    case 'foret':
      return { level: 3.6, layers: { feuillage: 0.8, oiseaux: 1, pic: 0.6, coucou: 0.4 }, music: { root: 174.6, mode: 'majeur' } }; // fa
    case 'canyon':
      return { level: 1.3, layers: { vent: 0.8, buse: 0.7 }, music: { root: 207.7, mode: 'mineur' } }; // sol dièse
    case 'nuit':
      return { level: 3.6, layers: { grillons: 1, hulotte: 0.8, brise: 0.3 }, music: { root: 164.8, mode: 'mineur' } }; // mi
    case 'parc':
    default:
      // Oiseaux, brise, la ville au loin, et des chiens qui aboient de temps en temps.
      return { level: 3.6, layers: { oiseaux: 1, brise: 0.5, voiture: 0.25, chien: 0.5 }, music: { root: 293.7, mode: 'majeur' } }; // ré
  }
}

const SCALES = { majeur: [0, 2, 4, 7, 9], mineur: [0, 3, 5, 7, 10] };

/** Fréquence du degré `deg` de la gamme pentatonique (peut dépasser l'octave). */
export function scaleFreq(root: number, mode: 'majeur' | 'mineur', deg: number): number {
  const s = SCALES[mode];
  const oct = Math.floor(deg / s.length);
  const k = ((deg % s.length) + s.length) % s.length;
  return root * 2 ** ((s[k] + 12 * oct) / 12);
}

export interface Ambiance {
  /** Volumes 0..1 de la musique et des sons de nature. */
  setVolumes(music: number, nature: number, effects?: number): void;
  /** Pause du jeu : on baisse le son (sans couper net). */
  setPaused(p: boolean): void;
  /** Onglet caché : on suspend tout. */
  setHidden(h: boolean): void;
  /** Heure (0 la nuit .. 1 le jour) et pluie (0..1) : oiseaux de jour, grillons, pluie. */
  setSky(daylight: number, rain: number): void;
  /** Bruitages de l'animal joué (battements d'ailes, pas, réception de saut). */
  sfx(e: Sfx): void;
  /** Bourdonnement continu des ailes du colibri (0 = silence, 1 = plein). */
  setHum(level: number): void;
  /** Saut chargé en cours (0 = rien, 1 = prêt) : grondement qui monte. */
  setCharge?(level: number): void;
  /** Sous l'eau : tous les sons sont étouffés (filtre passe-bas). */
  setUnderwater(on: boolean): void;
  dispose(): void;
}

/** Bruitage ponctuel. `size` : envergure (oiseau) ou longueur (animal) en mètres ; `strength` 0..1. */
export type Sfx =
  | { kind: 'aile'; size: number; strength: number }
  | { kind: 'patte'; size: number; strength: number; hard: boolean }
  | { kind: 'reception'; size: number; strength: number; hard: boolean }
  | { kind: 'fil'; size: number; strength: number }
  /** Pic qui tambourine (mission) : `pan` −1 (gauche) … 1 (droite), `strength` selon la distance. */
  | { kind: 'tambour'; size: number; strength: number; pan: number }
  /** Plongeon ou sortie de l'eau. */
  | { kind: 'plouf'; size: number; strength: number }
  /** Humains : double saut (souffle) ou départ du saut chargé (`super` : coup sourd et grand souffle). */
  | { kind: 'saut'; size: number; strength: number; super?: boolean }
  /** Réception du saut chargé : choc grave et gravillons. */
  | { kind: 'impact'; size: number; strength: number }
  /** Cri de l'animal joué (cris.ts). */
  | { kind: 'cri'; size: number; strength: number; cri: Cri }
  /** Objet saisi, lâché ou posé ; os qui se casse. */
  | { kind: 'prise'; size: number; strength: number; casse?: boolean };

type Ctx = AudioContext;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/** Démarre l'ambiance d'une carte. Renvoie null si le navigateur n'a pas la Web Audio API. */
/**
 * `light` (téléphones) : le son est calculé sur un fil à part qui doit livrer chaque petit paquet d'échantillons
 * à temps, sinon on entend un saut. On lui donne donc des paquets plus grands (latence « lecture » : ~0,1-0,2 s
 * de décalage, sans importance pour une ambiance) et moins de calcul (réverbération plus courte, une seule
 * voix par note de la nappe).
 */
export function startAmbiance(decorId: string, volumes: { music: number; nature: number; effects?: number }, opts: { light?: boolean } = {}): Ambiance | null {
  const AC: typeof AudioContext | undefined =
    typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  const light = !!opts.light;
  let ctx: Ctx;
  try {
    ctx = new AC(light ? { latencyHint: 'playback' } : undefined);
  } catch {
    ctx = new AC(); // anciens navigateurs : pas d'options
  }
  const recipe = recipeFor(decorId);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let alive = true;
  const later = (s: number, fn: () => void) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, s * 1000);
    timers.add(id);
  };

  // --- Bus : nature et musique → maître → compresseur doux → sortie. Réverbération partagée (espace).
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 3;
  // Filtre « sous l'eau » (ouvert en temps normal).
  const muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 20000;
  master.connect(muffle).connect(comp).connect(ctx.destination);
  master.gain.value = 0;
  master.gain.setTargetAtTime(1, ctx.currentTime, 1.2); // fondu d'entrée
  const natureBus = ctx.createGain();
  const musicBus = ctx.createGain();
  // Bruitages de l'animal joué : bus à part, indépendant du niveau propre à chaque carte.
  const sfxBus = ctx.createGain();
  natureBus.connect(master);
  musicBus.connect(master);
  sfxBus.connect(master);
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, light ? 1.6 : 3.2, light ? 2 : 2.4); // la convolution coûte en proportion de sa longueur
  const reverbOut = ctx.createGain();
  reverbOut.gain.value = 0.5;
  reverb.connect(reverbOut).connect(master);

  const applyVolumes = (m: number, n: number, e = 0.7) => {
    musicBus.gain.setTargetAtTime(0.42 * m * m, ctx.currentTime, 0.3);
    natureBus.gain.setTargetAtTime(n * n * recipe.level, ctx.currentTime, 0.3);
    sfxBus.gain.setTargetAtTime(e * e, ctx.currentTime, 0.1);
  };
  applyVolumes(volumes.music, volumes.nature, volumes.effects);

  const noise = noiseBuffer(ctx, 4);
  /** Source de bruit en boucle (démarrage décalé au hasard pour éviter les répétitions synchrones). */
  const noiseSource = () => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.start(ctx.currentTime, Math.random() * 3);
    return s;
  };
  /** Sortie d'un son ponctuel : panoramique, niveau, part envoyée dans la réverbération. */
  const out = (gain: number, pan: number, wet = 0.35, bus: AudioNode = natureBus) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const send = ctx.createGain();
    send.gain.value = wet;
    g.connect(p);
    p.connect(bus);
    p.connect(send).connect(reverb);
    return g;
  };

  // Heure (setSky) : les chanteurs de jour se taisent la nuit, grillons et hulotte prennent le relais.
  const isNight = decorId === 'nuit';
  const L: Partial<Record<Layer, number>> = isNight ? recipe.layers : { grillons: 0.6, hulotte: 0.5, ...recipe.layers };
  let dayK = 1;
  let nightK = isNight ? 1 : 0;

  // --- Vent (montagne) : bruit filtré dont la hauteur et la force varient par rafales.
  const wind = (level: number, base: number, strong: boolean) => {
    const src = noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = base;
    bp.Q.value = strong ? 0.9 : 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = strong ? 1600 : 1100;
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = ctx.createStereoPanner();
    src.connect(bp).connect(lp).connect(g).connect(p).connect(natureBus);
    const gust = () => {
      const t = ctx.currentTime;
      const d = rand(2.5, 7);
      g.gain.setTargetAtTime(level * rand(strong ? 0.25 : 0.15, strong ? 0.75 : 0.4), t, d / 3);
      bp.frequency.setTargetAtTime(base * rand(0.6, strong ? 2.2 : 1.5), t, d / 2.5);
      p.pan.setTargetAtTime(rand(-0.6, 0.6), t, d / 2);
      later(d, gust);
    };
    gust();
  };
  if (L.vent) {
    wind(L.vent, 420, true);
    wind(L.vent * 0.6, 900, true); // sifflement plus aigu, décalé
  }
  if (L.brise) wind(L.brise, 650, false);

  // --- Vagues : grondement grave qui monte et retombe, écume plus aiguë sur la retombée.
  if (L.vagues) {
    const lvl = L.vagues;
    const rumble = noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    rumble.connect(lp).connect(g).connect(natureBus);
    const foam = noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const gf = ctx.createGain();
    gf.gain.value = 0;
    const pf = ctx.createStereoPanner();
    foam.connect(hp).connect(gf).connect(pf).connect(natureBus);
    const wave = () => {
      const t = ctx.currentTime;
      const up = rand(2.2, 3.5);
      const down = rand(3.5, 5.5);
      const peak = lvl * rand(0.35, 0.6);
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(peak, t + up);
      g.gain.linearRampToValueAtTime(lvl * 0.06, t + up + down);
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.linearRampToValueAtTime(900, t + up);
      lp.frequency.linearRampToValueAtTime(320, t + up + down);
      gf.gain.cancelScheduledValues(t);
      gf.gain.setValueAtTime(0, t + up * 0.8);
      gf.gain.linearRampToValueAtTime(lvl * rand(0.06, 0.12), t + up + 0.4);
      gf.gain.exponentialRampToValueAtTime(0.0005, t + up + down);
      pf.pan.setValueAtTime(rand(-0.5, 0.5), t);
      later(up + down * rand(0.7, 1), wave);
    };
    wave();
  }

  // --- Feuillage (forêt) : bruissement aigu et doux, par vagues.
  if (L.feuillage) {
    const src = noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(hp).connect(g).connect(natureBus);
    const rustle = () => {
      g.gain.setTargetAtTime(L.feuillage! * rand(0.02, 0.09), ctx.currentTime, 1.5);
      later(rand(2, 5), rustle);
    };
    rustle();
  }

  // --- Chants d'oiseaux : phrases de notes sifflées, plusieurs « espèces », des silences entre deux.
  const chirp = (t: number, f0: number, f1: number, dur: number, gain: number, dest: AudioNode, vib = 0) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    if (vib) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = vib;
      lg.gain.value = f0 * 0.06;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  if (L.oiseaux) {
    const species = [
      // Mésange : « ti-tu ti-tu ti-tu »
      (t: number, d: AudioNode) => {
        const n = Math.floor(rand(3, 6));
        for (let i = 0; i < n; i++) {
          chirp(t + i * 0.28, 5200, 5000, 0.09, 0.5, d);
          chirp(t + i * 0.28 + 0.12, 3900, 3700, 0.11, 0.5, d);
        }
        return n * 0.28;
      },
      // Rouge-gorge : notes fluides qui montent et descendent
      (t: number, d: AudioNode) => {
        let tt = t;
        const n = Math.floor(rand(6, 12));
        for (let i = 0; i < n; i++) {
          const f = rand(2800, 6500);
          const du = rand(0.05, 0.16);
          chirp(tt, f, f * rand(0.75, 1.3), du, rand(0.25, 0.5), d, Math.random() < 0.3 ? 40 : 0);
          tt += du + rand(0.02, 0.09);
        }
        return tt - t;
      },
      // Pinson : trille qui accélère et finit par une fioriture
      (t: number, d: AudioNode) => {
        let tt = t;
        for (let i = 0; i < 9; i++) {
          chirp(tt, 4200 - i * 120, 3600 - i * 120, 0.06, 0.4, d);
          tt += 0.11 - i * 0.006;
        }
        chirp(tt + 0.03, 3000, 5200, 0.22, 0.45, d);
        return tt - t + 0.3;
      },
      // Merle : sifflements graves et mélodieux
      (t: number, d: AudioNode) => {
        let tt = t;
        const n = Math.floor(rand(4, 7));
        for (let i = 0; i < n; i++) {
          const f = rand(1600, 2800);
          const du = rand(0.15, 0.35);
          chirp(tt, f, f * rand(0.85, 1.15), du, 0.4, d, 6);
          tt += du + rand(0.05, 0.12);
        }
        return tt - t;
      },
    ];
    const sing = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(dayK * L.oiseaux! * rand(0.05, 0.11), rand(-0.9, 0.9), 0.45);
      const len = pick(species)(t, dest);
      later(len + rand(0.8, 6), sing);
    };
    later(rand(0.5, 2), sing);
    later(rand(3, 6), sing); // deux oiseaux qui se répondent
  }

  // --- Buse : « piiii-ouh » miaulé et descendant, lointain, repris parfois deux fois.
  if (L.buse) {
    const cry = () => {
      const t = ctx.currentTime + 0.05;
      const n = Math.random() < 0.4 ? 2 : 1;
      const dest = out(dayK * L.buse! * rand(0.06, 0.11), rand(-0.8, 0.8), 0.7);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3800; // la distance adoucit
      lp.connect(dest);
      for (let k = 0; k < n; k++) {
        const t0 = t + k * rand(1.6, 2.2);
        const dur = rand(1.2, 1.7);
        for (const [mult, amp, type] of [[1, 1, 'sine'], [2, 0.25, 'triangle'], [3, 0.08, 'sine']] as const) {
          const o = ctx.createOscillator();
          o.type = type;
          const f = rand(2300, 2700) * mult;
          o.frequency.setValueAtTime(f * 0.85, t0);
          o.frequency.linearRampToValueAtTime(f, t0 + 0.12);
          o.frequency.exponentialRampToValueAtTime(f * 0.62, t0 + dur);
          const vib = ctx.createOscillator();
          const vg = ctx.createGain();
          vib.frequency.value = 7;
          vg.gain.value = 18 * mult;
          vib.connect(vg).connect(o.frequency);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(amp, t0 + 0.08);
          g.gain.setValueAtTime(amp, t0 + dur * 0.5);
          g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
          o.connect(g).connect(lp);
          o.start(t0);
          vib.start(t0);
          o.stop(t0 + dur + 0.05);
          vib.stop(t0 + dur + 0.05);
        }
      }
      later(rand(9, 24), cry);
    };
    later(rand(2, 5), cry);
  }

  // --- Mouettes : « kiaou » nasillards, en série « ha-ha-ha ».
  if (L.mouettes) {
    const call = () => {
      const t = ctx.currentTime + 0.05;
      const n = Math.floor(rand(1, 5));
      const dest = out(dayK * L.mouettes! * rand(0.08, 0.15), rand(-0.9, 0.9), 0.55);
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = rand(1600, 2200);
      formant.Q.value = 2.5;
      formant.connect(dest);
      let tt = t;
      for (let i = 0; i < n; i++) {
        const long = i === 0 && Math.random() < 0.6;
        const dur = long ? rand(0.45, 0.7) : rand(0.16, 0.24);
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        const f = rand(900, 1150);
        o.frequency.setValueAtTime(f * 0.8, tt);
        o.frequency.linearRampToValueAtTime(f * 1.25, tt + dur * 0.3);
        o.frequency.exponentialRampToValueAtTime(f * 0.7, tt + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(0.5, tt + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0005, tt + dur);
        o.connect(g).connect(formant);
        o.start(tt);
        o.stop(tt + dur + 0.05);
        tt += dur + rand(0.06, 0.14);
      }
      later(tt - t + rand(4, 14), call);
    };
    later(rand(1, 4), call);
  }

  // --- Voiture qui passe au loin (maison) : ronronnement et souffle, de gauche à droite, effet Doppler.
  if (L.voiture) {
    const car = () => {
      const t = ctx.currentTime + 0.05;
      const dur = rand(6, 9);
      const dir = Math.random() < 0.5 ? -1 : 1;
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-0.9 * dir, t);
      p.pan.linearRampToValueAtTime(0.9 * dir, t + dur);
      const g = ctx.createGain();
      g.gain.value = 0.0001; // sinon le bruit des pneus part à plein volume avant l'enveloppe
      const peak = L.voiture! * rand(0.05, 0.09);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, t);
      lp.frequency.linearRampToValueAtTime(900, t + dur * 0.5);
      lp.frequency.linearRampToValueAtTime(350, t + dur);
      lp.connect(g).connect(p).connect(natureBus);
      const hum = ctx.createOscillator();
      hum.type = 'sawtooth';
      const f = rand(55, 75);
      hum.frequency.setValueAtTime(f * 1.06, t);
      hum.frequency.setValueAtTime(f * 1.06, t + dur * 0.45);
      hum.frequency.linearRampToValueAtTime(f * 0.94, t + dur * 0.55); // Doppler
      const hg = ctx.createGain();
      hg.gain.value = 0.25;
      hum.connect(hg).connect(lp);
      const tyres = noiseSource();
      const tg = ctx.createGain();
      tg.gain.value = 0.9;
      tyres.connect(tg).connect(lp);
      hum.start(t);
      hum.stop(t + dur);
      tyres.stop(t + dur);
      later(dur + rand(18, 50), car);
    };
    later(rand(8, 20), car);
  }

  // --- Grillons (nuit) : salves de stridulations aiguës, plusieurs individus.
  if (L.grillons) {
    for (let k = 0; k < 3; k++) {
      const pan = rand(-0.8, 0.8);
      const f = rand(4200, 4900);
      const chirps = () => {
        const t = ctx.currentTime + 0.05;
        const dest = out(nightK * L.grillons! * rand(0.015, 0.03), pan, 0.25);
        const n = Math.floor(rand(2, 5));
        for (let i = 0; i < n; i++) {
          const t0 = t + i * 0.12;
          const o = ctx.createOscillator();
          o.frequency.value = f;
          const am = ctx.createGain();
          am.gain.value = 0;
          const lfo = ctx.createOscillator();
          lfo.type = 'square';
          lfo.frequency.value = 45;
          const lg = ctx.createGain();
          lg.gain.value = 0.5;
          lfo.connect(lg).connect(am.gain);
          const env = ctx.createGain();
          env.gain.setValueAtTime(0, t0);
          env.gain.linearRampToValueAtTime(1, t0 + 0.01);
          env.gain.setValueAtTime(1, t0 + 0.06);
          env.gain.linearRampToValueAtTime(0, t0 + 0.08);
          o.connect(am).connect(env).connect(dest);
          o.start(t0);
          lfo.start(t0);
          o.stop(t0 + 0.1);
          lfo.stop(t0 + 0.1);
        }
        later(rand(0.5, 1.4), chirps);
      };
      later(rand(0, 1), chirps);
    }
  }

  // --- Hulotte : « hou… hou-hou-hou-houuu » grave et doux.
  if (L.hulotte) {
    const hoot = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(nightK * L.hulotte! * rand(0.08, 0.14), rand(-0.7, 0.7), 0.8);
      const notes: [number, number, number][] = [[0, 0.5, 410], [1.6, 0.12, 400], [1.85, 0.12, 400], [2.1, 0.9, 395]];
      for (const [dt0, dur, f] of notes) {
        const t0 = t + dt0;
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(f * 0.92, t0);
        o.frequency.linearRampToValueAtTime(f, t0 + 0.06);
        o.frequency.linearRampToValueAtTime(f * 0.96, t0 + dur);
        const vib = ctx.createOscillator();
        const vg = ctx.createGain();
        vib.frequency.value = 9;
        vg.gain.value = dur > 0.6 ? 8 : 0;
        vib.connect(vg).connect(o.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.6, t0 + 0.05);
        g.gain.setValueAtTime(0.6, t0 + dur * 0.7);
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g).connect(dest);
        o.start(t0);
        vib.start(t0);
        o.stop(t0 + dur + 0.05);
        vib.stop(t0 + dur + 0.05);
      }
      later(rand(14, 30), hoot);
    };
    later(rand(3, 8), hoot);
  }

  // --- Pic (forêt) : tambourinage rapide et sec, au loin.
  if (L.pic) {
    const drum = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(dayK * L.pic! * rand(0.08, 0.14), rand(-0.9, 0.9), 0.6);
      const n = Math.floor(rand(12, 22));
      for (let i = 0; i < n; i++) {
        const t0 = t + i * (0.055 + i * 0.0006);
        const s = ctx.createBufferSource();
        s.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1200;
        bp.Q.value = 4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.9 * (1 - i / n / 2), t0);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.04);
        s.connect(bp).connect(g).connect(dest);
        s.start(t0, Math.random() * 3, 0.05);
      }
      later(rand(15, 35), drum);
    };
    later(rand(6, 12), drum);
  }

  // --- Coucou : deux notes descendantes, de loin en loin.
  if (L.coucou) {
    const cuckoo = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(dayK * L.coucou! * rand(0.06, 0.1), rand(-0.9, 0.9), 0.8);
      const reps = Math.floor(rand(2, 5));
      for (let r = 0; r < reps; r++) {
        const t0 = t + r * 0.95;
        for (const [d0, f] of [[0, 690], [0.32, 560]] as const) {
          const o = ctx.createOscillator();
          o.frequency.value = f;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t0 + d0);
          g.gain.linearRampToValueAtTime(0.6, t0 + d0 + 0.04);
          g.gain.linearRampToValueAtTime(0, t0 + d0 + 0.26);
          o.connect(g).connect(dest);
          o.start(t0 + d0);
          o.stop(t0 + d0 + 0.3);
        }
      }
      later(rand(25, 60), cuckoo);
    };
    later(rand(10, 25), cuckoo);
  }

  // --- Chiens (parc) : deux ou trois « wouf » au loin, de temps en temps (le jour).
  if (L.chien) {
    const bark = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(dayK * L.chien! * rand(0.05, 0.1), rand(-0.9, 0.9), 0.7);
      const pitch = rand(0.75, 1.35); // petit chien aigu ou gros chien grave
      const n = Math.floor(rand(1, 4));
      for (let i = 0; i < n; i++) {
        const t0 = t + i * rand(0.28, 0.45);
        // « Wouf » : coup de voix (oscillateur en dents de scie qui chute) + souffle filtré en formant.
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(420 * pitch, t0);
        o.frequency.exponentialRampToValueAtTime(190 * pitch, t0 + 0.14);
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 900 * pitch;
        f.Q.value = 1.4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.8, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
        o.connect(f).connect(g).connect(dest);
        o.start(t0);
        o.stop(t0 + 0.2);
      }
      later(rand(12, 35), bark);
    };
    later(rand(4, 12), bark);
  }

  // --- Sonnailles (montagne) : clochettes de troupeau, très lointaines, irrégulières.
  if (L.sonnailles) {
    const bells = () => {
      const t = ctx.currentTime + 0.05;
      const dest = out(L.sonnailles! * rand(0.02, 0.04), rand(-0.9, 0.9), 0.9);
      const n = Math.floor(rand(3, 9));
      for (let i = 0; i < n; i++) bell(ctx, t + i * rand(0.25, 0.7), rand(650, 900), 1.2, dest, 0.5);
      later(rand(10, 30), bells);
    };
    later(rand(5, 15), bells);
  }

  // --- Musique : nappe d'accords lents (3 voix douces) + notes de carillon espacées.
  const { root, mode } = recipe.music;
  const chords = [
    [0, 2, 4],
    [3, 5, 7],
    [1, 3, 5],
    [4, 5, 7],
  ];
  let ci = 0;
  const pad = () => {
    const t = ctx.currentTime + 0.05;
    const dur = rand(9, 13);
    for (const deg of chords[ci % chords.length]) {
      const f = scaleFreq(root, mode, deg) / 2;
      for (const det of light ? [0] : [-4, 4]) {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        o.detune.value = det;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(light ? 0.07 : 0.05, t + dur * 0.4);
        g.gain.linearRampToValueAtTime(0, t + dur);
        const send = ctx.createGain();
        send.gain.value = 0.6;
        o.connect(lp).connect(g);
        g.connect(musicBus);
        g.connect(send).connect(reverb);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    }
    ci += Math.random() < 0.8 ? 1 : 2;
    later(dur * 0.62, pad); // les accords se chevauchent : pas de trou
  };
  const chime = () => {
    const t = ctx.currentTime + 0.05;
    const n = Math.random() < 0.5 ? 1 : Math.floor(rand(2, 4));
    for (let i = 0; i < n; i++) {
      const g = ctx.createGain();
      g.gain.value = rand(0.05, 0.09);
      const send = ctx.createGain();
      send.gain.value = 0.9;
      g.connect(musicBus);
      g.connect(send).connect(reverb);
      bell(ctx, t + i * rand(0.4, 0.9), scaleFreq(root, mode, Math.floor(rand(5, 12))), 3.5, g, 1);
    }
    later(rand(4, 11), chime);
  };
  later(1, pad);
  later(rand(5, 9), chime);

  // --- Pluie (météo) : bruit filtré doux, niveau suivi par setSky.
  const rainSrc = noiseSource();
  const rainHp = ctx.createBiquadFilter();
  rainHp.type = 'highpass';
  rainHp.frequency.value = 900;
  const rainLp = ctx.createBiquadFilter();
  rainLp.type = 'lowpass';
  rainLp.frequency.value = 5200;
  const rainGain = ctx.createGain();
  rainGain.gain.value = 0;
  rainSrc.connect(rainHp).connect(rainLp).connect(rainGain).connect(natureBus);

  // --- Bourdonnement du colibri : ronflement grave + souffle modulé à la fréquence des battements.
  const humGain = ctx.createGain();
  humGain.gain.value = 0;
  const humOsc = ctx.createOscillator();
  humOsc.type = 'triangle';
  humOsc.frequency.value = 85;
  const humOsc2 = ctx.createOscillator();
  humOsc2.type = 'sine';
  humOsc2.frequency.value = 170;
  const humOsc2g = ctx.createGain();
  humOsc2g.gain.value = 0.4;
  const humAir = noiseSource();
  const humBp = ctx.createBiquadFilter();
  humBp.type = 'bandpass';
  humBp.frequency.value = 400;
  humBp.Q.value = 0.8;
  const humAirG = ctx.createGain();
  humAirG.gain.value = 0.8;
  const humLp = ctx.createBiquadFilter();
  humLp.type = 'lowpass';
  humLp.frequency.value = 900;
  humOsc.connect(humLp);
  humOsc2.connect(humOsc2g).connect(humLp);
  humAir.connect(humBp).connect(humAirG).connect(humLp);
  humLp.connect(humGain).connect(sfxBus);
  humOsc.start();
  humOsc2.start();

  // --- Saut chargé : grondement qui monte (créé au premier usage).
  let charge: { g: GainNode; o1: OscillatorNode; o2: OscillatorNode; bp: BiquadFilterNode } | null = null;
  const chargeNodes = () => {
    if (charge) return charge;
    const g = ctx.createGain();
    g.gain.value = 0;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 55;
    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = 82.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const air = noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 300;
    bp.Q.value = 1.4;
    const ag = ctx.createGain();
    ag.gain.value = 0.9;
    o1.connect(lp);
    o2.connect(lp);
    air.connect(bp).connect(ag).connect(lp);
    lp.connect(g).connect(sfxBus);
    o1.start();
    o2.start();
    charge = { g, o1, o2, bp };
    return charge;
  };

  let paused = false;
  let hidden = false;
  const refresh = () => {
    if (hidden) void ctx.suspend();
    else {
      void ctx.resume();
      master.gain.setTargetAtTime(paused ? 0.35 : 1, ctx.currentTime, 0.4);
      if (paused) humGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); // pas de bourdonnement figé en pause
      if (paused && charge) charge.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    }
  };
  // Certains navigateurs démarrent l'audio suspendu tant qu'on n'a pas touché l'écran.
  const unlock = () => {
    if (!hidden) void ctx.resume();
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  void ctx.resume();

  return {
    setVolumes: applyVolumes,
    sfx(e) {
      if (paused || hidden || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner();
      p.pan.value = rand(-0.08, 0.08);
      if (e.kind === 'cri') {
        let t0 = t + 0.01;
        for (const n of e.cri.notes) {
          const o = ctx.createOscillator();
          o.type = e.cri.wave;
          o.frequency.setValueAtTime(n.f0, t0);
          o.frequency.exponentialRampToValueAtTime(n.f1, t0 + n.dur);
          const og = ctx.createGain();
          const peak = e.cri.gain * e.strength;
          const att = Math.min(0.03, n.dur * 0.25);
          og.gain.setValueAtTime(0.0001, t0);
          og.gain.exponentialRampToValueAtTime(peak, t0 + att);
          og.gain.setValueAtTime(peak, t0 + n.dur * 0.6);
          og.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
          let out: AudioNode = o;
          if (e.cri.mouth) {
            // Gueule qui s'ouvre puis se referme : « mi-aou ».
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.Q.value = 2.2;
            bp.frequency.setValueAtTime(n.f1 > n.f0 ? 2300 : 1500, t0);
            bp.frequency.exponentialRampToValueAtTime(n.f1 > n.f0 ? 1500 : 650, t0 + n.dur);
            out = o.connect(bp);
          }
          out.connect(og).connect(p);
          if (n.vib) {
            const lfo = ctx.createOscillator();
            const depth = ctx.createGain();
            lfo.frequency.value = n.vib[1];
            depth.gain.value = n.vib[0];
            lfo.connect(depth).connect(o.frequency);
            lfo.start(t0);
            lfo.stop(t0 + n.dur);
          }
          if (e.cri.rough) {
            const s2 = ctx.createBufferSource();
            s2.buffer = noise;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.Q.value = 3;
            bp.frequency.value = (n.f0 + n.f1) / 2;
            const g2 = ctx.createGain();
            g2.gain.value = e.cri.rough;
            s2.connect(bp).connect(g2).connect(og);
            s2.start(t0, Math.random() * 3, n.dur);
          }
          o.start(t0);
          o.stop(t0 + n.dur + 0.02);
          t0 += n.dur + n.gap;
        }
        p.connect(sfxBus);
        return;
      }
      if (e.kind === 'prise') {
        // Petit « toc » sec ; os cassé : craquement plus fort en plusieurs éclats.
        const hits = e.casse ? 5 : 1;
        for (let i = 0; i < hits; i++) {
          const t0 = t + i * rand(0.02, 0.05);
          const s2 = ctx.createBufferSource();
          s2.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.Q.value = 3;
          bp.frequency.value = e.casse ? rand(900, 2600) : 1400;
          const g2 = ctx.createGain();
          g2.gain.setValueAtTime(0.0001, t0);
          g2.gain.exponentialRampToValueAtTime((e.casse ? 0.6 : 0.2) * e.strength, t0 + 0.003);
          g2.gain.exponentialRampToValueAtTime(0.0001, t0 + (e.casse ? 0.09 : 0.05));
          s2.connect(bp).connect(g2).connect(p);
          s2.start(t0, Math.random() * 3, 0.1);
        }
        p.connect(sfxBus);
        return;
      }
      if (e.kind === 'plouf') {
        // Gerbe d'eau : souffle large et bref, puis glouglou (bulles) qui monte.
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3500, t);
        lp.frequency.exponentialRampToValueAtTime(500, t + 0.35);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.35 * e.strength, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        src.connect(lp).connect(g).connect(p).connect(sfxBus);
        src.start(t, Math.random() * 3, 0.5);
        for (let i = 0; i < 5; i++) {
          const o = ctx.createOscillator();
          o.type = 'sine';
          const t0 = t + 0.08 + i * rand(0.04, 0.09);
          const f0 = rand(350, 700);
          o.frequency.setValueAtTime(f0, t0);
          o.frequency.exponentialRampToValueAtTime(f0 * 2.2, t0 + 0.06);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.0001, t0);
          og.gain.exponentialRampToValueAtTime(0.08 * e.strength, t0 + 0.01);
          og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
          o.connect(og).connect(sfxBus);
          o.start(t0);
          o.stop(t0 + 0.1);
        }
        return;
      }
      if (e.kind === 'saut' || e.kind === 'impact') {
        // Saut chargé : coup sourd (sinus qui plonge) ; double saut et départ : souffle qui monte ;
        // réception du saut chargé : choc grave et gravillons.
        const big = e.kind === 'impact' || !!(e.kind === 'saut' && e.super);
        if (big) {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(e.kind === 'impact' ? 75 : 95, t);
          o.frequency.exponentialRampToValueAtTime(32, t + 0.5);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.0001, t);
          og.gain.exponentialRampToValueAtTime(0.5 * e.strength, t + 0.012);
          og.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
          o.connect(og).connect(sfxBus);
          o.start(t);
          o.stop(t + 0.7);
        }
        const bp = ctx.createBiquadFilter();
        bp.type = e.kind === 'impact' ? 'lowpass' : 'bandpass';
        bp.Q.value = 0.9;
        const dur = e.kind === 'impact' ? 0.55 : big ? 0.75 : 0.28;
        if (e.kind === 'impact') {
          bp.frequency.setValueAtTime(1600, t);
          bp.frequency.exponentialRampToValueAtTime(250, t + dur);
        } else {
          bp.frequency.setValueAtTime(big ? 380 : 900, t);
          bp.frequency.exponentialRampToValueAtTime(big ? 3200 : 2600, t + dur);
        }
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime((big ? 0.42 : 0.2) * e.strength, t + (e.kind === 'impact' ? 0.01 : dur * 0.35));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(bp).connect(g).connect(p).connect(sfxBus);
        src.start(t, Math.random() * 3, dur + 0.05);
        if (e.kind === 'saut') {
          // Petite étincelle aiguë (le « ting » du départ).
          const o = ctx.createOscillator();
          o.type = 'triangle';
          o.frequency.setValueAtTime(big ? 880 : 1320, t);
          o.frequency.exponentialRampToValueAtTime(big ? 1760 : 2200, t + 0.12);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.0001, t);
          og.gain.exponentialRampToValueAtTime(0.07 * e.strength, t + 0.01);
          og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
          o.connect(og).connect(sfxBus);
          o.start(t);
          o.stop(t + 0.35);
        }
        return;
      }
      if (e.kind === 'tambour') {
        // Rafale de petits coups secs sur le bois (≈ 16 par seconde, qui ralentissent).
        p.pan.value = e.pan;
        const n = 14;
        for (let i = 0; i < n; i++) {
          const t0 = t + i * (0.055 + i * 0.002);
          const s2 = ctx.createBufferSource();
          s2.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1100 + Math.random() * 150;
          bp.Q.value = 6;
          const g2 = ctx.createGain();
          g2.gain.setValueAtTime(0.0001, t0);
          g2.gain.exponentialRampToValueAtTime(0.5 * e.strength * (1 - i / (n * 1.6)), t0 + 0.003);
          g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.04);
          s2.connect(bp).connect(g2).connect(p);
          s2.start(t0, Math.random() * 3, 0.05);
        }
        p.connect(sfxBus);
        return;
      }
      if (e.kind === 'fil') {
        // Fil de soie tiré : « fffit » aigu et bref qui glisse vers le grave.
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 2.5;
        bp.frequency.setValueAtTime(6500, t);
        bp.frequency.exponentialRampToValueAtTime(1800, t + 0.16);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22 * e.strength, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        src.connect(bp).connect(g).connect(p).connect(sfxBus);
        src.start(t, Math.random() * 3, 0.25);
        return;
      }
      if (e.kind === 'aile') {
        // Battement : souffle de bruit filtré qui « balaie » vers le grave à l'abaissée. Plus l'oiseau est
        // grand, plus le son est grave, long et ample ; un petit froissement de plumes en plus.
        const span = Math.max(0.08, e.size);
        const f = 1500 / (1 + span * 2.6);
        const dur = 0.09 + span * 0.13;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 0.9;
        bp.frequency.setValueAtTime(f * 1.6, t);
        bp.frequency.exponentialRampToValueAtTime(f * 0.6, t + dur);
        const amp = (0.16 + 0.1 * Math.min(1, span)) * (0.5 + 0.5 * e.strength) * rand(0.85, 1.1);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(amp, t + dur * 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(bp).connect(g);
        if (span > 0.6) {
          // Grands oiseaux : coup sourd de l'air brassé.
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(70 / Math.sqrt(span), t);
          o.frequency.exponentialRampToValueAtTime(40 / Math.sqrt(span), t + dur);
          const og = ctx.createGain();
          og.gain.setValueAtTime(0.0001, t);
          og.gain.exponentialRampToValueAtTime(0.12 * e.strength, t + dur * 0.35);
          og.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.1);
          o.connect(og).connect(p);
          o.start(t);
          o.stop(t + dur * 1.2);
        }
        g.connect(p).connect(sfxBus);
        src.start(t, Math.random() * 3, dur + 0.05);
        return;
      }
      // Pas et réception : petit coup étouffé (coussinets) ; sur l'herbe un léger froissement, sur un sol dur
      // (parquet, table, carrelage) un toc plus net.
      const land = e.kind === 'reception';
      const dur = land ? 0.16 : 0.06;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = e.hard ? (land ? 1400 : 2200) : land ? 700 : 900;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = e.hard ? 250 : 120;
      const amp = (land ? 0.35 : 0.12) * (0.4 + 0.6 * e.strength) * (e.hard ? 1.2 : 1) * rand(0.75, 1.1);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(hp).connect(lp).connect(g).connect(p).connect(sfxBus);
      src.start(t, Math.random() * 3, dur + 0.05);
      if (!e.hard) {
        // Herbe : froissement aigu très court.
        const s2 = ctx.createBufferSource();
        s2.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = rand(3500, 5000);
        bp.Q.value = 1.2;
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.exponentialRampToValueAtTime(amp * 0.35, t + 0.01);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.6);
        s2.connect(bp).connect(g2).connect(p);
        s2.start(t, Math.random() * 3, dur * 2);
      }
    },
    setUnderwater(on) {
      muffle.frequency.setTargetAtTime(on ? 420 : 20000, ctx.currentTime, 0.15);
    },
    setHum(level) {
      humGain.gain.setTargetAtTime(0.05 * Math.max(0, Math.min(1, level)), ctx.currentTime, 0.06);
    },
    setCharge(level) {
      if (level <= 0 && !charge) return;
      const c = chargeNodes();
      const k = Math.max(0, Math.min(1, level));
      const now = ctx.currentTime;
      c.g.gain.setTargetAtTime(paused || hidden ? 0 : k > 0 ? 0.035 + 0.09 * k * k : 0, now, k > 0 ? 0.08 : 0.04);
      c.o1.frequency.setTargetAtTime(55 * (1 + 1.6 * k), now, 0.1);
      c.o2.frequency.setTargetAtTime(82.6 * (1 + 1.6 * k), now, 0.1);
      c.bp.frequency.setTargetAtTime(300 + 2600 * k * k, now, 0.1);
    },
    setSky(daylight, rain) {
      if (!isNight) {
        dayK = Math.min(1, Math.max(0, (daylight - 0.15) / 0.5)) * (1 - 0.7 * rain);
        nightK = Math.min(1, Math.max(0, (0.4 - daylight) / 0.3));
      }
      rainGain.gain.setTargetAtTime((0.05 * rain) / Math.max(0.5, recipe.level / 2), ctx.currentTime, 2);
    },
    setPaused(p) {
      paused = p;
      refresh();
    },
    setHidden(h) {
      hidden = h;
      refresh();
    },
    dispose() {
      alive = false;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      setTimeout(() => void ctx.close(), 500);
    },
  };
}

/** Cloche / carillon : quelques partiels inharmoniques qui s'éteignent. */
function bell(ctx: Ctx, t: number, f: number, decay: number, dest: AudioNode, level: number) {
  for (const [ratio, amp] of [[1, 1], [2.76, 0.35], [5.4, 0.15], [8.93, 0.06]] as const) {
    const o = ctx.createOscillator();
    o.frequency.value = f * ratio;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp * level, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0005, t + decay / ratio ** 0.5);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + decay + 0.1);
  }
}

/** Bruit « rose » approché (moins agressif que le bruit blanc), en mémoire. */
function noiseBuffer(ctx: Ctx, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
  }
  return buf;
}

/** Réponse impulsionnelle synthétique (réverbération d'un grand espace extérieur). */
function impulse(ctx: Ctx, seconds: number, decay: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay;
  }
  return buf;
}
