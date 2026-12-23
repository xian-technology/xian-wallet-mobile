import { accountSealCells, accountSealPath } from "../account-seal";

const alice = "91dfe41572981738fc019e076818941be14479f415bd2fedd2bbec5abd578f08";
const bob = "a1dfe41572981738fc019e076818941be14479f415bd2fedd2bbec5abd578f08";
const inked = (address: string) => accountSealCells(address).flat().filter(Boolean).length;

it("carves the same seal for an address every time and another for a near twin", () => {
  expect(accountSealPath(alice)).toBe(accountSealPath(alice));
  expect(accountSealPath(alice)).not.toBe(accountSealPath(bob));
});

it("carves the seal the browser wallet shows for the same address", () => {
  expect(accountSealCells(alice).map((row) => row.map((cell) => (cell ? "#" : ".")).join(""))).toEqual([".....", ".#.#.", "..#..", "#####", "#####"]);
});

it("mirrors every row and never leaves a seal blank or solid", () => {
  for (const address of ["", "0".repeat(64), "f".repeat(64), alice, bob, "con_multisig"]) {
    for (const row of accountSealCells(address)) {
      expect([...row].reverse()).toEqual(row);
    }
    expect(inked(address)).toBeGreaterThan(4);
    expect(inked(address)).toBeLessThan(21);
  }
});

it("draws one square per inked cell", () => {
  expect(accountSealPath(alice).match(/h1v1h-1z/g)).toHaveLength(inked(alice));
});
