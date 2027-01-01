import { describe, expect, it } from "vitest";
import {
  setLandlordSelection,
  tracksLandlordCallerAt,
  type LandlordSideState,
} from "./landlordCaller";

const empty: LandlordSideState = { selections: {}, callerId: null };

describe("landlord caller", () => {
  it("is tracked from the start of the 2027 season, Pacific time", () => {
    expect(tracksLandlordCallerAt(new Date("2027-01-01T07:59:59Z"))).toBe(false);
    expect(tracksLandlordCallerAt(new Date("2027-01-01T08:00:00Z"))).toBe(true);
  });

  it("is the first player picked, and stays put as friends join", () => {
    let state = setLandlordSelection(empty, 2, 1);
    state = setLandlordSelection(state, 1, 1);
    state = setLandlordSelection(state, 2, 2);
    expect(state).toEqual({ selections: { 1: 1, 2: 2 }, callerId: 2 });
  });

  it("moves to the next first pick after a mis-tap is undone", () => {
    let state = setLandlordSelection(empty, 1, 1);
    state = setLandlordSelection(state, 1, 0);
    expect(state.callerId).toBeNull();
    expect(setLandlordSelection(state, 2, 1).callerId).toBe(2);
  });

  it("is never handed to a friend when the caller leaves the side", () => {
    let state = setLandlordSelection(empty, 1, 1);
    state = setLandlordSelection(state, 2, 1);
    state = setLandlordSelection(state, 1, 0);
    state = setLandlordSelection(state, 3, 1);
    expect(state.callerId).toBeNull();
  });
});
