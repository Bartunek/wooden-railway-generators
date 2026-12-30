/** The maths of a round peg in a round socket. Formulas: docs/research/track-dimensions.md, section 1. Pure. */

export interface Peg {
  diameter: number;
  neck: number;
  /** From the end face of the track to the middle of the head. */
  reach: number;
}
export interface Socket {
  diameter: number;
  slot: number;
  reach: number;
}

export interface JointFit {
  /** Room of the neck in the slot, on each side. Negative: it does not go in. */
  neckRoom: number;
  /** Room of the head in the hole, on each side. */
  headRoom: number;
  /** Gap that stays between the two end faces. 0: they close. */
  gap: number;
  /** How far the pieces can be pulled apart before the head catches. Negative: the head does not go in. */
  play: number;
  /** How much wider the head is than the slot, on each side. At 0 or less nothing holds the pieces together. */
  hold: number;
  /** Largest bend to either side in degrees, before the end faces or the neck stop it. */
  bend: number;
  /** The peg goes in and holds. */
  fits: boolean;
}

/** The peg of one track in the socket of another. `width` is the width of the track. */
export function jointFit(peg: Peg, socket: Socket, width: number): JointFit {
  const neckRoom = (socket.slot - peg.neck) / 2;
  const headRoom = (socket.diameter - peg.diameter) / 2;
  const hold = (peg.diameter - socket.slot) / 2;
  const gap = Math.max(0, Math.abs(peg.reach - socket.reach) - headRoom);
  const catches = hold > 0 ? Math.sqrt(peg.diameter ** 2 - socket.slot ** 2) / 2 : 0;
  const play = peg.reach - socket.reach + Math.sqrt(Math.max(0, socket.diameter ** 2 - socket.slot ** 2)) / 2 - catches;
  // The end faces turn about one edge of the track; the neck turns in its slot, over the length of the throat.
  const throat = Math.max(1, socket.reach - Math.sqrt(Math.max(0, socket.diameter ** 2 - socket.slot ** 2)) / 2);
  const bend = (Math.min(Math.atan(Math.max(0, play) / (width / 2)), Math.atan((2 * Math.max(0, neckRoom)) / throat)) * 180) / Math.PI;
  return { neckRoom, headRoom, gap, play, hold, bend, fits: neckRoom >= 0 && headRoom >= 0 && hold > 0 && play >= 0 };
}
