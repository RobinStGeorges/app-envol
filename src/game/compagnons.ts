// Les autres membres de la famille sur la carte : leur animal, animé comme chez eux, et une étiquette avec leur
// prénom et la distance, qui glisse au bord de l'écran (avec une flèche) quand ils sont hors champ.
import * as THREE from 'three';
import { birdById, type BirdSpec } from '../lib/catalog';
import type { EtatRecu } from '../famille/etat';
import type { Voisin } from '../famille/salon';
import type { BirdModel } from './bird';
import type { SpiderModel } from './araignee';

export interface PlayerModel {
  bird: BirdModel;
  spider: SpiderModel | null;
}

interface Compagnon {
  bird: string;
  model: PlayerModel | null;
  label: HTMLElement;
  nom: HTMLElement;
  dist: HTMLElement;
  fleche: HTMLElement;
  texte: string;
}

/**
 * Place une étiquette : `x`, `y` du point projeté (-1..1), `derriere` si le point est dans le dos de la caméra.
 * Hors champ, elle est ramenée sur le bord dans la bonne direction. Pure, testée.
 */
export function placerEtiquette(x: number, y: number, derriere: boolean, w: number, h: number, marge = 56): { x: number; y: number; bord: boolean; angle: number } {
  // Derrière la caméra, la projection est inversée.
  if (derriere) (x = -x), (y = -y);
  const mx = 1 - (2 * marge) / w;
  const my = 1 - (2 * marge) / h;
  const k = Math.max(Math.abs(x) / mx, Math.abs(y) / my);
  const bord = derriere || k > 1;
  if (bord) {
    if (k < 1e-6) (x = 0), (y = -my);
    else (x /= k), (y /= k);
  }
  return { x: ((x + 1) / 2) * w, y: ((1 - y) / 2) * h, bord, angle: Math.atan2(-y * h, x * w) };
}

export class Compagnons {
  private gens = new Map<string, Compagnon>();
  private fini = false;
  private v = new THREE.Vector3();
  private bx = new THREE.Vector3();
  private by = new THREE.Vector3();
  private bz = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private size = new THREE.Vector2();
  constructor(
    private o: {
      scene: THREE.Scene;
      labels: HTMLElement;
      load: (spec: BirdSpec) => Promise<PlayerModel>;
      /** Style de la carte, ombres, compilation : avant d'apparaître. */
      prepare: (root: THREE.Object3D) => Promise<unknown>;
      onDistance: (id: string, d: number) => void;
    },
  ) {}

  private creer(v: Voisin): Compagnon {
    const label = document.createElement('div');
    label.className = 'compagnon';
    const mk = (tag: string, cls: string) => {
      const e = label.appendChild(document.createElement(tag));
      e.className = cls;
      return e;
    };
    const c: Compagnon = { bird: v.bird, model: null, label, fleche: mk('i', 'fleche'), nom: mk('strong', 'nom'), dist: mk('span', 'dist'), texte: '' };
    c.nom.textContent = v.name;
    label.style.visibility = 'hidden';
    this.o.labels.appendChild(label);
    this.o
      .load(birdById(v.bird))
      .then(async (model) => {
        const root = model.bird.root;
        root.rotation.order = 'YXZ';
        root.userData.noWeb = true;
        root.traverse((x) => (x.userData.keepShadow = !x.name.includes('coque')));
        root.visible = false;
        await this.o.prepare(root).catch(() => {});
        if (this.fini || this.gens.get(v.id) !== c) return model.bird.dispose();
        this.o.scene.add(root);
        if (model.spider) this.o.scene.add(model.spider.web);
        c.model = model;
      })
      .catch((e) => console.warn('Animal du voisin indisponible', e));
    return c;
  }

  private retirer(id: string, c: Compagnon) {
    this.gens.delete(id);
    c.label.remove();
    if (!c.model) return;
    c.model.bird.root.removeFromParent();
    c.model.spider?.web.removeFromParent();
    c.model.bird.dispose();
  }

  update(dt: number, gens: { v: Voisin; e: EtatRecu | null }[], moi: { x: number; y: number; z: number }, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer) {
    const ids = new Set(gens.map((g) => g.v.id));
    for (const [id, c] of this.gens) if (!ids.has(id)) this.retirer(id, c);
    renderer.getSize(this.size);
    for (const { v, e } of gens) {
      let c = this.gens.get(v.id);
      if (!c) this.gens.set(v.id, (c = this.creer(v)));
      const vis = !!e;
      if (c.model) c.model.bird.root.visible = vis;
      if (c.model?.spider && !vis) c.model.spider.web.visible = false;
      c.label.style.visibility = vis ? 'visible' : 'hidden';
      if (!e) continue;
      const s = e.s;
      const spec = birdById(c.bird);
      if (c.model) {
        const root = c.model.bird.root;
        root.position.set(s.x, s.y, s.z);
        if (c.model.spider && s.sn && s.sf) {
          this.by.set(...s.sn);
          this.bz.set(-s.sf[0], -s.sf[1], -s.sf[2]);
          this.bx.crossVectors(this.by, this.bz).normalize();
          this.bz.crossVectors(this.bx, this.by).normalize();
          root.quaternion.setFromRotationMatrix(this.m.makeBasis(this.bx, this.by, this.bz));
          c.model.spider.animate(s, e.pause ? 0 : dt);
        } else {
          root.rotation.set(s.pitch, s.yaw, s.roll);
          c.model.bird.animate(s, e.flapping);
        }
      }
      const d = Math.hypot(s.x - moi.x, s.y - moi.y, s.z - moi.z);
      this.o.onDistance(v.id, d);
      // Au-dessus de la tête (humain) ou du dos (animal).
      this.v.set(s.x, s.y + (spec.human ? (spec.height ?? 1.8) * 0.95 : spec.wingspan * 0.35 + 0.05), s.z).applyMatrix4(camera.matrixWorldInverse);
      const derriere = this.v.z > -camera.near;
      this.v.applyMatrix4(camera.projectionMatrix);
      const p = placerEtiquette(this.v.x, this.v.y, derriere, this.size.x, this.size.y);
      c.label.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, ${p.bord ? '-50%' : '-130%'})`;
      const txt = v.pause ? 'en pause' : d < 3 ? '' : `${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'}`;
      if (txt !== c.texte) c.dist.textContent = c.texte = txt;
      c.label.classList.toggle('bord', p.bord);
      c.label.classList.toggle('parle', v.parle);
      if (p.bord) c.fleche.style.transform = `rotate(${p.angle.toFixed(2)}rad)`;
    }
  }

  dispose() {
    this.fini = true;
    for (const [id, c] of [...this.gens]) this.retirer(id, c);
  }
}
