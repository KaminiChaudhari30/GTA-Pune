import { describe, expect, it } from 'vitest';
import { SpatialHash } from '../src/systems/SpatialHash';

describe('SpatialHash', () => {
  it('queries only nearby point entities and reuses the output array', () => {
    const hash = new SpatialHash(128);
    hash.insert(1, 100, 100);
    hash.insert(2, 1000, 1000);
    hash.insert(3, 150, 120);

    const out: number[] = [];
    const found = hash.query(110, 110, 60, out);
    expect(found).toBe(out);
    expect(out).toContain(1);
    expect(out).toContain(3);
    expect(out).not.toContain(2);

    hash.query(5000, 5000, 50, out);
    expect(out).toEqual([]);
  });

  it('finds AABB entities inserted across multiple cells', () => {
    const hash = new SpatialHash(128);
    hash.insertBounds(7, 200, 200, 500, 300);
    const out: number[] = [];
    hash.query(210, 210, 10, out);
    expect(out).toContain(7);
    hash.query(490, 290, 10, out);
    expect(out).toContain(7);
    hash.query(1000, 200, 10, out);
    expect(out).not.toContain(7);
  });

  it('clear() empties previous inserts', () => {
    const hash = new SpatialHash(128);
    hash.insert(1, 0, 0);
    hash.clear();
    const out: number[] = [];
    hash.query(0, 0, 64, out);
    expect(out).toEqual([]);
  });
});
