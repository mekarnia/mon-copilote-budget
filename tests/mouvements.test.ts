import { expect, it } from "vitest";
import { mouvements } from "../shared/mouvements.js";
import type { Transaction } from "../shared/types.js";

const t = (type: Transaction["type"], amount: number, technical = false, walletId = 8, toWalletId: number | null = null) =>
  ({ type, amount, technical, walletId, toWalletId }) as Transaction;

it("sépare les corrections de solde des vrais mouvements d'un portefeuille", () => {
  // Les chiffres d'un vrai mois : 318 610 DA affichés en sortie pour 160 565 DA réels.
  const liste = [
    t("expense", 15056500), t("transfer", 1000000, true, 8, 15),
    t("expense", 5959500, true), t("expense", 4970000, true), t("expense", 4875000, true), t("income", 5970000, true),
  ];
  expect(mouvements(liste, 8)).toEqual({ entre: 0, sorti: 16056500, corrections: -9834500 });
  expect(mouvements([t("transfer", 1000000, true, 8, 15)], 15)).toEqual({ entre: 1000000, sorti: 0, corrections: 0 });
});
