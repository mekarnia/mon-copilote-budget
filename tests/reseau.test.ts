import { describe, expect, it } from "vitest";
import { fetchTenace, nouvelleCle, sansRisque } from "../src/lib/reseau";
import { estCoupure } from "../src/lib/erreur";

const REST = "https://x.supabase.co/rest/v1";
const coupe = () => { throw new TypeError("Failed to fetch"); };

describe("réseau instable", () => {
  it("ne relance que ce qui peut partir deux fois", () => {
    expect(sansRisque(`${REST}/transactions?on_conflict=foyer_id%2Ccle_saisie&select=id`, "POST")).toBe(true);
    expect(sansRisque(`${REST}/transactions?id=eq.189`, "PATCH")).toBe(true);
    expect(sansRisque(`${REST}/rpc/accueil`, "POST")).toBe(true);
    expect(sansRisque(`${REST}/transactions?select=id`, "POST")).toBe(false);
    expect(sansRisque(`${REST}/rpc/ajuster_portefeuille`, "POST")).toBe(false);
    expect(sansRisque(`${REST}/transactions?id=eq.1`, "DELETE")).toBe(false);
    expect(sansRisque("https://x.supabase.co/functions/v1/ia", "POST")).toBe(false);
  });

  it("réessaie puis réussit", async () => {
    let n = 0;
    const f = fetchTenace((async () => (++n < 3 ? coupe() : new Response("ok"))) as typeof fetch, [1, 1]);
    expect(await (await f(`${REST}/transactions?id=eq.1`, { method: "PATCH" })).text()).toBe("ok");
    expect(n).toBe(3);
  });

  it("abandonne après les essais prévus, et une seule fois pour une écriture risquée", async () => {
    let n = 0;
    const f = fetchTenace((async () => { n++; coupe(); }) as unknown as typeof fetch, [1, 1]);
    await expect(f(`${REST}/transactions?id=eq.1`, { method: "PATCH" })).rejects.toThrow(/fetch/);
    expect(n).toBe(3);
    n = 0;
    await expect(f(`${REST}/transactions?select=id`, { method: "POST" })).rejects.toThrow(/fetch/);
    expect(n).toBe(1);
  });

  it("reconnaît une coupure, pas une erreur de saisie", () => {
    expect(estCoupure({ message: "TypeError: Failed to fetch" })).toBe(true);
    expect(estCoupure({ message: "AbortError: signal is aborted without reason" })).toBe(true);
    expect(estCoupure({ message: "violates foreign key constraint" })).toBe(false);
  });

  it("donne une clé unique au format attendu", () => {
    expect(nouvelleCle()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(nouvelleCle()).not.toBe(nouvelleCle());
  });
});
