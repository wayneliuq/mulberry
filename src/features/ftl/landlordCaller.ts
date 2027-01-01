import { ftlSeasonYearForInstant } from "./seasons";

/**
 * Who called Landlord. From the 2027 season on, every structured Fight the
 * Landlord round records the one player who called ("the Landlord"); everyone
 * else on the landlord side is a Landlord Friend. It is stored as
 * `metadata.landlordCallerId` and does not affect scoring. Earlier rounds have
 * no record of the caller.
 */
export const FTL_LANDLORD_CALLER_FIRST_SEASON = 2027;

export function ftlSeasonTracksLandlordCaller(seasonId: number): boolean {
  return seasonId >= FTL_LANDLORD_CALLER_FIRST_SEASON;
}

/** Whether a round recorded at `now` should say who called Landlord. */
export function tracksLandlordCallerAt(now: Date = new Date()): boolean {
  return ftlSeasonTracksLandlordCaller(ftlSeasonYearForInstant(now));
}

export type LandlordSideState = {
  /** Landlord-side picks per player id. */
  selections: Record<number, number>;
  callerId: number | null;
};

/**
 * Set a player's landlord-side pick count, keeping the caller consistent: the
 * first player put on an empty landlord side becomes the caller, and a caller
 * taken off the side is cleared. The caller never moves to a friend on its
 * own; once cleared with friends still on the side it has to be ticked.
 */
export function setLandlordSelection<T extends LandlordSideState>(
  state: T,
  playerId: number,
  count: number,
): T {
  const sideWasEmpty = Object.values(state.selections).every((n) => n <= 0);
  let callerId = state.callerId;
  if (count <= 0 && callerId === playerId) {
    callerId = null;
  } else if (count > 0 && sideWasEmpty) {
    callerId = playerId;
  }
  return {
    ...state,
    selections: { ...state.selections, [playerId]: count },
    callerId,
  };
}
