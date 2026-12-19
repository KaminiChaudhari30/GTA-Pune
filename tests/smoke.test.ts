import { describe, expect, it } from 'vitest';

// Pipeline smoke test only. Real unit tests (RoadGraph, MissionSystem,
// Economy, SaveSystem) land with their milestones — see task.md M4.
describe('test pipeline', () => {
  it('runs vitest', () => {
    expect(1 + 1).toBe(2);
  });
});
