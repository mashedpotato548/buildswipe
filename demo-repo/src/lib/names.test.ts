import { describe, expect, it } from "vitest";
import { compareNames } from "./names";

describe("compareNames", () => {
  it("sorts alphabetically, ignoring case and accents", () => {
    const names = ["Souss Valley Market", "Épicerie du Détroit", "corniche Bakery Group", "Maison Zellige, SARL"];
    expect([...names].sort(compareNames)).toEqual([
      "corniche Bakery Group",
      "Épicerie du Détroit",
      "Maison Zellige, SARL",
      "Souss Valley Market",
    ]);
  });

  it("orders numbers inside names by value", () => {
    expect(["Depot 10", "Depot 2"].sort(compareNames)).toEqual(["Depot 2", "Depot 10"]);
  });
});
