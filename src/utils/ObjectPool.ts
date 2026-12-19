/**
 * Minimal object pool (architecture.md §7: entities are pooled, never
 * created/destroyed per frame in hot loops). `active` is exposed for
 * iteration (iterate backwards when releasing during the loop).
 */
export class ObjectPool<T> {
  public readonly active: T[] = [];
  private readonly freeList: T[] = [];

  public constructor(
    private readonly factory: () => T,
    private readonly onRelease?: (item: T) => void,
  ) {}

  public acquire(): T {
    const item = this.freeList.pop() ?? this.factory();
    this.active.push(item);
    return item;
  }

  public release(item: T): void {
    const i = this.active.indexOf(item);
    if (i >= 0) this.active.splice(i, 1);
    this.onRelease?.(item);
    this.freeList.push(item);
  }

  /** Total instances ever created (active + free). Stable once warmed up. */
  public get createdCount(): number {
    return this.active.length + this.freeList.length;
  }

  public get freeCount(): number {
    return this.freeList.length;
  }
}
