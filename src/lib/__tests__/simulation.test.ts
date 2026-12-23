import { describe, expect, it } from "@jest/globals";

import { SimulationFailedError, simulationFailure } from "../simulation";

describe("simulationFailure", () => {
  it.each([
    ["a successful simulation", { status: 0, result: null }],
    ["a simulation without a status", { result: "x" }],
    ["a non-numeric status", { status: "1", result: "x" }],
    ["no simulation", undefined],
    ["a non-record", "failed"]
  ])("finds no failure in %s", (_case, simulation) => {
    expect(simulationFailure(simulation)).toBeUndefined();
  });

  it.each([
    ["its text result", { status: 1, result: "AssertionError('Not enough coins to send.')" }, "AssertionError('Not enough coins to send.')"],
    ["a structured result as JSON", { status: 1, result: { error: "boom" } }, '{"error":"boom"}'],
    ["a placeholder without a result", { status: 2 }, '"unknown failure"'],
    ["a falsy result as JSON", { status: 1, result: false }, "false"]
  ])("reports a failed simulation with %s", (_case, simulation, failure) => {
    expect(simulationFailure(simulation)).toBe(failure);
  });
});

it.each([
  ["AssertionError('Too late.')", "Too late."],
  ["out of chi", "out of chi"]
])("says why %s would fail in the contract's own words", (failure, said) => {
  const error = new SimulationFailedError({ estimated: 1, supply: 2 }, failure);
  expect(error.message).toBe(`This transaction would fail: ${said}`);
  expect(error.failure).toBe(failure);
});
