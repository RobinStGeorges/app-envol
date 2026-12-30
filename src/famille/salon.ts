// Les joueurs d'une même carte, reliés directement entre eux (WebRTC) : positions des animaux et voix ne passent
// par aucun serveur du portail. Firestore ne sert qu'à se trouver (présences) et à échanger deux messages par
// paire de joueurs pour établir la liaison.
import { decoder, encoder, Tampon, type EtatRecu } from './etat';
import { nouvelId, SIGNE_DE_VIE, Vivants, type Appel, type Famille, type Presence } from './presence';
import { Micro } from './voix';

export interface Voisin {
  id: string;
  name: string;
  bird: string;
  /** `echec` : les deux réseaux refusent la liaison directe. */
  lien: 'connexion' | 'ouvert' | 'echec';
  parle: boolean;
  pause: boolean;
}

export interface Salon {
  readonly id: string;
  voisins(): Voisin[];
  /** État à dessiner maintenant pour un voisin relié. */
  lire(id: string, now: number): EtatRecu | null;
  /** Dernière position connue de notre animal (envoyée ~15 fois par seconde). */
  moi(e: Omit<EtatRecu, 't' | 'parle' | 'pause'>): void;
  pause(on: boolean): void;
  /** Ouvre ou ferme le micro. Rejette si le micro est refusé ou absent. */
  parler(on: boolean): Promise<void>;
  /** Faux tant que le navigateur doit encore demander l'autorisation du micro. */
  readonly microAccorde: boolean;
  volume(id: string, v: number): void;
  fermer(): void;
}

/** Serveurs STUN publics : ils disent seulement à chaque appareil son adresse vue d'internet. */
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const DELAI_LIEN = 25_000;
const REPRISES = [1_000, 4_000, 10_000, 30_000];
const ENVOI = 66;

interface Lien {
  id: string;
  essai: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  emetteur: RTCRtpSender | null;
  tampon: Tampon;
  audio: HTMLAudioElement | null;
  ouvert: boolean;
  minuterie: ReturnType<typeof setTimeout>;
}

/** Attend la fin de la recherche d'adresses (2,5 s au plus) : tout part dans un seul message. */
function adresses(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((ok) => {
    const fin = () => {
      clearTimeout(t);
      pc.removeEventListener('icegatheringstatechange', vu);
      ok();
    };
    const vu = () => pc.iceGatheringState === 'complete' && fin();
    const t = setTimeout(fin, 2500);
    pc.addEventListener('icegatheringstatechange', vu);
  });
}

export function ouvrirSalon(o: { famille: Famille; bird: string; decor: string; onChange: (l: Voisin[]) => void }): Salon {
  const { famille } = o;
  const id = nouvelId();
  const fiche = { id, uid: famille.moi.uid, name: famille.moi.name, bird: o.bird, decor: o.decor };
  const vivants = new Vivants();
  const micro = new Micro();
  let presents = new Map<string, Presence>();
  const liens = new Map<string, Lien>();
  const echecs = new Map<string, number>();
  const reprises = new Map<string, ReturnType<typeof setTimeout>>();
  /** Joueurs qui ont raccroché : on attend un nouveau signe de vie avant de les rappeler. */
  const partis = new Map<string, number>();
  const volumes = new Map<string, number>();
  let monEtat: Omit<EtatRecu, 't' | 'parle' | 'pause'> | null = null;
  let enPause = false;
  let voulu = false;
  let piste: MediaStreamTrack | null = null;
  let fini = false;
  let cle = '';

  const voisins = (): Voisin[] =>
    [...presents.values()]
      .filter((p) => !partis.has(p.id))
      .map((p) => {
        const l = liens.get(p.id);
        const e = l?.tampon.dernier;
        return {
          id: p.id,
          name: p.name,
          bird: p.bird,
          lien: l?.ouvert ? ('ouvert' as const) : (echecs.get(p.id) ?? 0) > REPRISES.length ? ('echec' as const) : ('connexion' as const),
          parle: !!l?.ouvert && !!e?.parle,
          pause: !!l?.ouvert && !!e?.pause,
        };
      });
  const prevenir = () => {
    if (fini) return;
    const l = voisins();
    const c = JSON.stringify(l);
    if (c !== cle) {
      cle = c;
      o.onChange(l);
    }
  };

  function defaire(l: Lien) {
    clearTimeout(l.minuterie);
    if (liens.get(l.id) === l) liens.delete(l.id);
    if (l.dc) l.dc.onopen = l.dc.onclose = l.dc.onmessage = null;
    l.pc.onconnectionstatechange = l.pc.ondatachannel = l.pc.ontrack = null;
    l.pc.close();
    if (l.audio) {
      l.audio.pause();
      l.audio.srcObject = null;
    }
  }

  function rate(l: Lien) {
    if (liens.get(l.id) !== l) return;
    const n = (l.ouvert ? 0 : (echecs.get(l.id) ?? 0)) + 1;
    defaire(l);
    echecs.set(l.id, n);
    // Celui qui appelle recommence ; l'autre attend l'appel suivant.
    if (id < l.id && n <= REPRISES.length) {
      clearTimeout(reprises.get(l.id));
      reprises.set(l.id, setTimeout(() => (reprises.delete(l.id), accorder()), REPRISES[n - 1]));
    }
    prevenir();
  }

  function creer(autre: string, essai: string): Lien {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const l: Lien = { id: autre, essai, pc, dc: null, emetteur: null, tampon: new Tampon(), audio: null, ouvert: false, minuterie: setTimeout(() => rate(l), DELAI_LIEN) };
    liens.set(autre, l);
    pc.onconnectionstatechange = () => pc.connectionState === 'failed' && rate(l);
    pc.ontrack = (e) => {
      const a = new Audio();
      a.srcObject = new MediaStream([e.track]);
      a.volume = volumes.get(autre) ?? 1;
      l.audio = a;
      a.play().catch(() => {}); // refusé sans geste : retenté au prochain appui (voir `relancer`)
    };
    return l;
  }

  function canal(l: Lien, dc: RTCDataChannel) {
    l.dc = dc;
    dc.onopen = () => {
      l.ouvert = true;
      clearTimeout(l.minuterie);
      echecs.delete(l.id);
      prevenir();
    };
    dc.onmessage = (m) => {
      const e = decoder(m.data);
      if (!e) return;
      l.tampon.recevoir(e, performance.now());
      prevenir();
    };
    dc.onclose = () => {
      // Fermé par l'autre : il a quitté la carte.
      partis.set(l.id, presents.get(l.id)?.at ?? 0);
      defaire(l);
      prevenir();
    };
  }

  const brancher = (l: Lien, tr: RTCRtpTransceiver) => {
    tr.direction = 'sendrecv';
    l.emetteur = tr.sender;
    if (piste) void tr.sender.replaceTrack(piste);
  };

  async function appeler(autre: string) {
    const l = creer(autre, nouvelId());
    try {
      canal(l, l.pc.createDataChannel('etat', { ordered: false, maxRetransmits: 0 }));
      brancher(l, l.pc.addTransceiver('audio'));
      await l.pc.setLocalDescription();
      await adresses(l.pc);
      if (liens.get(autre) === l) famille.appeler({ from: id, to: autre, kind: 'offre', essai: l.essai, sdp: l.pc.localDescription!.sdp });
    } catch (e) {
      console.warn('Liaison impossible', e);
      rate(l);
    }
  }

  async function recevoir(a: Appel) {
    if (fini) return;
    if (a.kind === 'reponse') {
      const l = liens.get(a.from);
      if (l?.essai === a.essai && l.pc.signalingState === 'have-local-offer')
        await l.pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }).catch(() => rate(l));
      return;
    }
    const ancien = liens.get(a.from);
    if (ancien) defaire(ancien);
    partis.delete(a.from);
    const l = creer(a.from, a.essai);
    try {
      l.pc.ondatachannel = (e) => canal(l, e.channel);
      await l.pc.setRemoteDescription({ type: 'offer', sdp: a.sdp });
      const tr = l.pc.getTransceivers()[0];
      if (tr) brancher(l, tr);
      await l.pc.setLocalDescription();
      await adresses(l.pc);
      if (liens.get(a.from) === l) famille.appeler({ from: id, to: a.from, kind: 'reponse', essai: a.essai, sdp: l.pc.localDescription!.sdp });
    } catch (e) {
      console.warn('Liaison impossible', e);
      rate(l);
    }
  }

  /** Met les liaisons en accord avec les présences. */
  function accorder() {
    if (fini) return;
    const avant = presents;
    presents = new Map(
      vivants
        .presents(Date.now())
        .filter((p) => p.id !== id && p.decor === o.decor)
        .map((p) => [p.id, p]),
    );
    // Encore relié mais sans fiche (Firestore en retard) : on le garde tant que la liaison tient.
    for (const [k, l] of liens) if (!presents.has(k) && l.ouvert && avant.has(k)) presents.set(k, avant.get(k)!);
    for (const l of [...liens.values()]) if (!presents.has(l.id) && avant.has(l.id)) defaire(l);
    for (const [k, at] of partis) if (!presents.has(k) || presents.get(k)!.at !== at) partis.delete(k);
    for (const k of echecs.keys()) if (!presents.has(k)) echecs.delete(k);
    for (const k of presents.keys())
      if (id < k && !liens.has(k) && !partis.has(k) && !reprises.has(k) && (echecs.get(k) ?? 0) <= REPRISES.length) void appeler(k);
    prevenir();
  }

  const vivant = () => navigator.onLine !== false && famille.annoncer(fiche);
  const stops = [
    famille.ecouter(id, (a) => void recevoir(a)),
    famille.suivre((l) => {
      vivants.recevoir(l, Date.now());
      accorder();
    }),
  ];
  vivant();
  const battement = setInterval(() => {
    vivant();
    accorder();
  }, SIGNE_DE_VIE);
  const envoi = setInterval(() => {
    if (!monEtat) return;
    let m = '';
    for (const l of liens.values())
      if (l.dc?.readyState === 'open' && l.dc.bufferedAmount < 4000) {
        m ||= encoder({ ...monEtat, t: performance.now(), pause: enPause, parle: !!piste });
        l.dc.send(m);
      }
  }, ENVOI);
  const relancer = () => {
    for (const l of liens.values()) if (l.audio?.paused) l.audio.play().catch(() => {});
  };
  const revenir = () => {
    if (document.hidden) return;
    vivant();
    accorder();
  };
  addEventListener('pointerdown', relancer);
  addEventListener('keydown', relancer);
  addEventListener('online', revenir);
  document.addEventListener('visibilitychange', revenir);

  const fermer = () => {
    if (fini) return;
    fini = true;
    clearInterval(battement);
    clearInterval(envoi);
    reprises.forEach((t) => clearTimeout(t));
    stops.forEach((s) => s());
    for (const l of [...liens.values()]) defaire(l);
    micro.dispose();
    famille.partir(id);
    removeEventListener('pointerdown', relancer);
    removeEventListener('keydown', relancer);
    removeEventListener('online', revenir);
    removeEventListener('pagehide', fermer);
    document.removeEventListener('visibilitychange', revenir);
  };
  addEventListener('pagehide', fermer);

  const poser = (t: MediaStreamTrack | null) => {
    piste = t;
    for (const l of liens.values()) void l.emetteur?.replaceTrack(t).catch(() => {});
  };

  return {
    id,
    voisins,
    lire: (k, now) => (liens.get(k)?.ouvert ? liens.get(k)!.tampon.lire(now) : null),
    moi: (e) => (monEtat = e),
    pause: (on) => (enPause = on),
    get microAccorde() {
      return micro.accorde;
    },
    async parler(on) {
      voulu = on;
      if (!on) {
        poser(null);
        micro.reposer();
        return;
      }
      const t = await micro.ouvrir();
      // Relâché pendant l'ouverture du micro : on ne transmet rien.
      if (voulu && !fini) poser(t);
      else micro.reposer();
    },
    volume(k, v) {
      volumes.set(k, v);
      const a = liens.get(k)?.audio;
      if (a && Math.abs(a.volume - v) > 0.01) a.volume = v;
    },
    fermer,
  };
}
