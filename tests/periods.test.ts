import { describe, expect, it } from "vitest";
import { memDb, catId, walletId } from "./helpers.js";
import { createTransaction } from "../server/services/transactions.js";
import { avoidableStats, customRange, periodRange, periodStats } from "../server/services/periods.js";

const TODAY = "2026-09-12";
function exp(db: ReturnType<typeof memDb>, amount: number, date: string, cat: string) {
  createTransaction(db, { type: "expense", amount, date, walletId: walletId(db, "Compte courant"), toWalletId: null, categoryId: catId(db, cat), projectId: null, label: "", note: "" }, { learn: false });
}

describe("périodes", () => {
  it("l'objectif de secours ne descend jamais sous la moitié du niveau actuel", () => {
    const db = memDb();
    exp(db, 1000000, "2026-09-10", "Restaurant"); exp(db, 100000, "2026-08-01", "Restaurant");
    const a = avoidableStats(db, "1m", TODAY);
    expect(a.goal?.target).toBe(500000); // jamais sous la moitié de 10 000 DA
  });

  it("calcule les bornes et la période précédente", () => {
    expect(periodRange("7d", TODAY)).toMatchObject({ from: "2026-09-06", to: TODAY, prevFrom: "2026-08-30", prevTo: "2026-09-05", granularity: "day", days: 7 });
    expect(periodRange("1m", TODAY)).toMatchObject({ from: "2026-08-14", to: TODAY, prevFrom: "2026-07-15", prevTo: "2026-08-13", days: 30 });
    expect(periodRange("6m", TODAY)).toMatchObject({ from: "2026-04-01", to: TODAY, prevFrom: "2025-10-01", prevTo: "2026-03-31", granularity: "month" });
    expect(periodRange("1y", TODAY)).toMatchObject({ from: "2025-10-01", prevFrom: "2024-10-01", prevTo: "2025-09-30" });
  });

  it("cumule les dépenses par jour et compare à la période précédente", () => {
    const db = memDb();
    exp(db, 1000, "2026-09-10", "Supermarché"); exp(db, 2000, "2026-09-12", "Restaurant"); exp(db, 500, "2026-09-03", "Supermarché");
    const s = periodStats(db, "expense", "7d", TODAY);
    expect(s.total).toBe(3000);
    expect(s.previousTotal).toBe(500);
    expect(s.points).toHaveLength(7);
    expect(s.points[6].cumulative).toBe(3000);
    expect(s.points[4].cumulative).toBe(1000);
    expect(s.byCategory.map((c) => [c.name, c.total])).toEqual([["Sorties et loisirs", 2000], ["Courses", 1000]]);
    expect(s.deltaPct).toBe(5);
  });

  it("regroupe par mois sur 6 M et 1 A", () => {
    const db = memDb();
    exp(db, 1000, "2026-07-10", "Supermarché"); exp(db, 3000, "2026-09-01", "Supermarché");
    const s = periodStats(db, "expense", "6m", TODAY);
    expect(s.points.map((p) => p.label)).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
    expect(s.points[3].value).toBe(1000);
    expect(s.points[5].cumulative).toBe(4000);
  });

  it("isole les dépenses évitables et propose un objectif", () => {
    const db = memDb();
    exp(db, 1000000, "2026-09-10", "Supermarché"); exp(db, 500000, "2026-09-11", "Restaurant"); exp(db, 200000, "2026-09-12", "Sorties");
    const a = avoidableStats(db, "1m", TODAY);
    expect(a.total).toBe(700000);
    expect(a.allExpenses).toBe(1700000);
    expect(a.shareOfExpenses).toBeCloseTo(700000 / 1700000);
    expect(a.byCategory.map((c) => c.name)).toEqual(["Restaurant", "Sorties"]);
    expect(a.goal?.target).toBe(560000); // 80 % de 7 000 DA, arrondi à la centaine
    expect(a.goal?.saving).toBe(140000);
    expect(a.goal?.generatedBy).toBe("template");
    expect(a.goal?.actions.length).toBeGreaterThan(0);
  });

  it("période libre entre deux dates : bornes, période précédente et granularité", () => {
    expect(customRange("2026-09-01", "2026-09-10")).toMatchObject({ key: "custom", from: "2026-09-01", to: "2026-09-10", prevFrom: "2026-08-22", prevTo: "2026-08-31", granularity: "day", days: 10 });
    expect(customRange("2026-09-10", "2026-09-01")).toMatchObject({ from: "2026-09-01", to: "2026-09-10" }); // dates inversées remises dans l'ordre
    expect(customRange("2026-01-01", "2026-06-30")).toMatchObject({ granularity: "month", days: 181 });
    expect(customRange("2026-02-30", "2026-03-01")).toBeNull();
    expect(customRange("hier", "2026-03-01")).toBeNull();
    expect(customRange(undefined, "2026-03-01")).toBeNull();
  });

  it("période libre : total, catégories et évitables suivent les dates choisies", () => {
    const db = memDb();
    exp(db, 1000, "2026-08-31", "Supermarché"); // la veille : période précédente
    exp(db, 2000, "2026-09-02", "Supermarché"); exp(db, 3000, "2026-09-05", "Restaurant");
    exp(db, 9000, "2026-09-06", "Restaurant"); // hors période
    const r = customRange("2026-09-02", "2026-09-05")!;
    const s = periodStats(db, "expense", r, TODAY);
    expect(s.total).toBe(5000);
    expect(s.previousTotal).toBe(1000);
    expect(s.points).toHaveLength(4);
    expect(s.points[3].cumulative).toBe(5000);
    expect(s.byCategory.map((c) => [c.name, c.total])).toEqual([["Sorties et loisirs", 3000], ["Courses", 2000]]);
    const a = avoidableStats(db, r, TODAY);
    expect(a.total).toBe(3000);
    expect(a.allExpenses).toBe(5000);
  });
});
