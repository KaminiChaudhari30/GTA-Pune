/**
 * Uniform-grid spatial hash for broadphase queries (architecture.md §6).
 * Pure logic, no Phaser — reused by the future 3D renderer unchanged.
 *
 * Keys are numeric (cell coords offset into a 4096-wide virtual grid), and
 * query() fills a caller-owned output array, so hot loops stay allocation-free.
 */
export class SpatialHash {
  private readonly buckets = new Map<number, number[]>();
  private readonly stamps = new Map<number, number>();
  private queryStamp = 0;

  public constructor(private readonly cellSize = 128) {}

  private key(cx: number, cy: number): number {
    return (cx + 2048) * 8192 + (cy + 2048);
  }

  public clear(): void {
    this.buckets.forEach((arr) => {
      arr.length = 0;
    });
  }

  /** Insert a point entity (circle centre) under `id`. */
  public insert(id: number, x: number, y: number): void {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const k = this.key(cx, cy);
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = [];
      this.buckets.set(k, arr);
    }
    arr.push(id);
  }

  /** Insert an AABB entity under `id` into every cell it overlaps. */
  public insertBounds(id: number, minX: number, minY: number, maxX: number, maxY: number): void {
    const cx0 = Math.floor(minX / this.cellSize);
    const cx1 = Math.floor(maxX / this.cellSize);
    const cy0 = Math.floor(minY / this.cellSize);
    const cy1 = Math.floor(maxY / this.cellSize);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = this.key(cx, cy);
        let arr = this.buckets.get(k);
        if (!arr) {
          arr = [];
          this.buckets.set(k, arr);
        }
        arr.push(id);
      }
    }
  }

  /**
   * Fills `out` with ids whose cells intersect the circle (x,y,r).
   * Broadphase only: exact distance checks remain the caller's job.
   * Returns `out` for chaining.
   */
  public query(x: number, y: number, r: number, out: number[]): number[] {
    out.length = 0;
    this.queryStamp++;
    const cx0 = Math.floor((x - r) / this.cellSize);
    const cx1 = Math.floor((x + r) / this.cellSize);
    const cy0 = Math.floor((y - r) / this.cellSize);
    const cy1 = Math.floor((y + r) / this.cellSize);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const arr = this.buckets.get(this.key(cx, cy));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const id = arr[i];
          if (this.stamps.get(id) !== this.queryStamp) {
            this.stamps.set(id, this.queryStamp);
            out.push(id);
          }
        }
      }
    }
    return out;
  }
}
