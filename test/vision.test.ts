import { describe, expect, it } from 'vitest';
import { nightVisionLevel, visionLift, visionMask, VISION } from '../src/game/visionNocturne';
import { BIRDS } from '../src/lib/catalog';

describe('vision nocturne de la chouette', () => {
  it('seule la chouette voit dans le noir', () => {
    expect(BIRDS.filter((b) => b.nightVision).map((b) => b.id)).toEqual(['hulotte']);
  });
  it('éteinte de jour, pleine la nuit', () => {
    expect(nightVisionLevel(1)).toBe(0);
    expect(nightVisionLevel(0.7)).toBe(0);
    expect(nightVisionLevel(0)).toBe(1);
  });
  it('trois cercles : cœur, anneau du milieu, bord, puis rien', () => {
    const [a, b, c] = VISION.rings;
    expect(visionMask(0)).toBe(1);
    const mid = visionMask((a.radius + b.radius - b.soft) / 2);
    const edge = visionMask((b.radius + c.radius - c.soft) / 2);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.7);
    expect(edge).toBeGreaterThan(0.05);
    expect(edge).toBeLessThan(mid);
    expect(visionMask(c.radius + 0.01)).toBe(0);
  });
  it('au cœur, un sol presque noir devient lisible ; le ciel ne s’emballe pas', () => {
    const ground = 0.004; // ≈ 12 % en sRGB
    expect(visionLift(ground, 1)).toBeGreaterThan(0.1);
    expect(visionLift(ground, 0)).toBe(ground);
    expect(visionLift(0.05, 1)).toBeLessThan(0.8);
    // Moins bien dans l'anneau du milieu qu'au cœur.
    expect(visionLift(ground, 0.5)).toBeLessThan(visionLift(ground, 1));
  });
});
