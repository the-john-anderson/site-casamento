import { depthSpeed, HORIZON, SHORE } from './geometry';

describe('depthSpeed', () => {
  it('para no horizonte, vale 1 na linha dos pés e corre mais perto de quem vê', () => {
    expect(depthSpeed(HORIZON)).toBe(0);
    expect(depthSpeed(0)).toBe(1);
    expect(depthSpeed(55)).toBe(1.5);
  });

  it('cresce sempre em direção a quem vê e nunca anda para trás', () => {
    const speeds = [-200, HORIZON, -40, SHORE, -5, 0, 10, 80].map(depthSpeed);
    expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
    expect(Math.min(...speeds)).toBe(0);
  });
});
