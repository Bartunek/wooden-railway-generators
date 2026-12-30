import { describe, expect, it } from "vitest";
import { TRACK_PARAMS } from "../../shared/catalog.ts";
import { DOCUMENTED_JOINTS } from "../../shared/compat.ts";
import { jointFit, type Peg, type Socket } from "../../shared/joint.ts";

/** Pulls a peg out of a socket step by step and looks for the first touch: slow, but without any formula. */
function pulled(peg: Peg, socket: Socket): number {
  const wall: [number, number][] = [];
  for (let a = 0; a < 2 * Math.PI; a += 0.0005) {
    const [x, y] = [socket.reach + (socket.diameter / 2) * Math.cos(a), (socket.diameter / 2) * Math.sin(a)];
    if (x > socket.reach || Math.abs(y) > socket.slot / 2) wall.push([x, y]);
  }
  for (let gap = 0; gap < 10; gap += 0.002) {
    const middle = peg.reach - gap;
    // Only the shoulders in front of the head can stop it.
    if (wall.some(([x, y]) => x < middle && Math.hypot(x - middle, y) < peg.diameter / 2)) return gap;
  }
  return Infinity;
}
const own: { peg: Peg; socket: Socket } = {
  peg: { diameter: TRACK_PARAMS.pegDiameter.default, neck: TRACK_PARAMS.pegNeck.default, reach: TRACK_PARAMS.pegReach.default },
  socket: { diameter: TRACK_PARAMS.socketDiameter.default, slot: TRACK_PARAMS.slotWidth.default, reach: TRACK_PARAMS.socketReach.default },
};

describe("a peg in a socket", () => {
  it.each([[own.peg, own.socket], [{ diameter: 12.5, neck: 6.1, reach: 12 }, { diameter: 13.5, slot: 7, reach: 11.8 }], [{ diameter: 11.5, neck: 6.5, reach: 12 }, { diameter: 15, slot: 7.6, reach: 12 }]])("can be pulled as far as a slow search says (%#)", (peg, socket) => {
    expect(Math.abs(jointFit(peg, socket, 40).play - pulled(peg, socket))).toBeLessThan(0.02);
  });
  it("gives the published play for the sizes of the fan site", () => {
    const { play } = jointFit({ diameter: 11.5, neck: 6.5, reach: 12 }, { diameter: 15, slot: 7.6, reach: 12 }, 40);
    expect(play).toBeGreaterThan(2);
    expect(play).toBeLessThan(3);
  });
  it("sees a neck that is too wide, a head that is too large, one that does not hold, and a gap", () => {
    expect(jointFit({ ...own.peg, neck: 8 }, own.socket, 40).fits).toBe(false);
    expect(jointFit({ ...own.peg, diameter: 14.4 }, own.socket, 40).fits).toBe(false);
    expect(jointFit({ ...own.peg, diameter: 7.5 }, own.socket, 40).fits).toBe(false);
    expect(jointFit({ ...own.peg, reach: 13.6 }, own.socket, 40).gap).toBeCloseTo(0.75, 6);
  });
});

describe("the default joint", () => {
  it("joins itself with room to print and a play like that of bought track", () => {
    const f = jointFit(own.peg, own.socket, 40);
    expect(f.fits).toBe(true);
    expect(f.gap).toBe(0);
    expect(Math.min(f.neckRoom, f.headRoom)).toBeGreaterThanOrEqual(0.3);
    expect(f.play).toBeGreaterThan(1);
    expect(f.play).toBeLessThan(3);
  });
  it("suits every published joint, with a missing size taken from our own", () => {
    for (const j of DOCUMENTED_JOINTS) {
      if (j.socket) expect(jointFit(own.peg, { slot: 7.5, reach: own.peg.reach, ...j.socket }, 40), j.label).toMatchObject({ fits: true, gap: 0 });
      if (j.peg) expect(jointFit({ neck: 6.5, reach: own.socket.reach, ...j.peg }, own.socket, 40), j.label).toMatchObject({ fits: true, gap: 0 });
    }
  });
});
