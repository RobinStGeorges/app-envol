// Parler : volume selon la distance, bouton du micro (pur, testés) et ouverture du micro.

/** Voix pleine à moins de 8 m, puis elle faiblit ; au loin il en reste un filet, pour pouvoir se retrouver. */
export function volumeVoix(distance: number): number {
  if (!(distance > 8)) return 1;
  return Math.max(0.06, 16 / (16 + (distance - 8)));
}

/** Appui plus court que ça : le micro reste ouvert jusqu'à l'appui suivant. Plus long : ouvert tant qu'on tient. */
export const APPUI_COURT = 350;

/** Un bouton, deux usages : maintenir pour parler, ou un appui bref pour ouvrir puis fermer le micro. */
export class Parole {
  ouvert = false;
  private tenu = false;
  private depuis = 0;
  private garde = false;
  /** À appeler à chaque image avec l'état du bouton ; renvoie l'état du micro. */
  lire(appuye: boolean, now: number): boolean {
    if (appuye && !this.tenu) {
      this.garde = this.ouvert; // déjà ouvert : cet appui le ferme
      this.ouvert = !this.ouvert;
      this.depuis = now;
    } else if (!appuye && this.tenu && this.ouvert && !this.garde && now - this.depuis >= APPUI_COURT) this.ouvert = false;
    if (!appuye) this.garde = false;
    this.tenu = appuye;
    return this.ouvert;
  }
  /** Reste ouvert même si on lâche (la demande d'autorisation du navigateur a interrompu l'appui). */
  garder(): void {
    if (this.tenu) this.garde = true;
  }
  fermer(): void {
    this.ouvert = false;
  }
}

export function messageMicro(e: unknown): string {
  const n = (e as { name?: string } | null)?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Micro refusé : autorise-le pour ce site dans les réglages du navigateur.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Aucun micro trouvé sur cet appareil.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'Le micro est déjà utilisé par une autre application.';
  return 'Le micro n’est pas disponible ici.';
}

/** Micro gardé quelques secondes après la dernière phrase (réouverture immédiate), puis rendu au téléphone. */
export class Micro {
  private stream: MediaStream | null = null;
  private demande: Promise<MediaStreamTrack> | null = null;
  private minuterie = 0;
  private ferme = false;
  /** Vrai une fois l'autorisation donnée : ouvrir le micro n'interrompt plus l'appui par une question. */
  accorde = false;
  constructor() {
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((p) => (this.accorde ||= p.state === 'granted'))
      .catch(() => {});
  }
  get pret(): boolean {
    return this.stream?.getAudioTracks()[0]?.readyState === 'live';
  }
  async ouvrir(): Promise<MediaStreamTrack> {
    clearTimeout(this.minuterie);
    if (this.pret) return this.stream!.getAudioTracks()[0];
    this.demande ??= (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('micro indisponible');
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.ferme) {
        s.getTracks().forEach((t) => t.stop());
        throw new Error('partie quittée');
      }
      this.stream = s;
      this.accorde = true;
      return s.getAudioTracks()[0];
    })().finally(() => (this.demande = null));
    return this.demande;
  }
  reposer(): void {
    clearTimeout(this.minuterie);
    this.minuterie = setTimeout(() => this.liberer(), 15_000) as unknown as number;
  }
  liberer(): void {
    clearTimeout(this.minuterie);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
  dispose(): void {
    this.ferme = true;
    this.liberer();
  }
}
