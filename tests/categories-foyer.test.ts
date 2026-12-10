import { describe, expect, it } from "vitest";
import { lireDictee, paiementDuPortefeuille } from "../shared/dictee.js";
import { categorieDuNom, matchBankCategory } from "../shared/banque.js";
import { rapprocheur } from "../shared/regles.js";
import type { Category } from "../shared/types.js";

// Un foyer qui a ajouté ses propres sous-catégories après avoir commencé à saisir.
const cats: Category[] = ([
  [1, "Courses", null], [2, "Boulangerie", 1], [3, "Boucherie", 1], [4, "Marché", 1], [5, "Sorties et loisirs", null], [6, "Café", 5], [7, "Sorties", 5],
  [8, "Abonnement", null], [9, "Abonnement sport adulte", 8], [10, "Abonnement portable téléphone", 8], [11, "Enfants", null], [12, "Vêtements", 11],
  [13, "Perso", null], [14, "Vêtements", 13], [15, "Beauté et coiffeur", 13], [16, "Santé", null], [17, "Pharmacie", 16],
] as [number, string, number | null][]).map(([id, name, parentId], sort) => ({ id, name, parentId, sort, kind: "expense", icon: null, technicalKey: null, avoidable: false }));
const wallets = [{ id: 7, name: "Compte courant", type: "courant" as const }, { id: 8, name: "Espèces", type: "especes" as const }];
const regles = rapprocheur([
  { pattern: "boucherie", category_id: 2, wallet_id: 7 }, { pattern: "boucherie viande", category_id: 2, wallet_id: 8 }, { pattern: "boucherie poulet", category_id: 3, wallet_id: 8 },
  { pattern: "cafe venoiserie", category_id: 2, wallet_id: 8 }, { pattern: "cafe ad", category_id: 6, wallet_id: 8 }, { pattern: "cafe du matin avec plat oeuf", category_id: 7, wallet_id: 8 },
  { pattern: "restaurant taj mahal", category_id: 5, wallet_id: 8 },
]);
const lire = (t: string) => lireDictee(t, "2026-12-10", { categories: cats, wallets, regle: (l) => regles.match(l), paiementParDefaut: "cash" }).draft;
const nom = (id: number | null) => cats.find((c) => c.id === id)?.name ?? null;

describe("catégories ajoutées par le foyer", () => {
  it("le nom exact d'une sous-catégorie l'emporte sur une vieille règle", () => {
    expect(nom(lire("boucherie 2000 dinars").categoryId)).toBe("Boucherie");
    expect(nom(lire("café 100 dinars").categoryId)).toBe("Café");
  });
  it("un mot présent dans des règles contraires ne choisit rien", () => {
    expect(regles.match("Café")).toBeNull();
    expect(regles.match("Taj Mahal")?.categoryId).toBe(5);
  });
  it("classe la salle de sport et la viande par mot-clé", () => {
    expect(nom(matchBankCategory(cats, "expense", "Salle de sport Alhambra", ""))).toBe("Abonnement sport adulte");
    expect(nom(matchBankCategory(cats, "expense", "viande hachée", ""))).toBe("Boucherie");
    const sans = cats.filter((c) => c.name !== "Boucherie");
    expect(nom(matchBankCategory(sans, "expense", "boucherie", ""))).toBe("Marché");
  });
  it("deux sous-catégories du même nom ne tranchent pas", () => expect(categorieDuNom(cats, "expense", "Vêtements")).toBeNull());
});

describe("libellé dicté", () => {
  it("retire les mots accentués inutiles", () => {
    expect(lire("j'ai payé le coiffeur 1500 dinars").label).toBe("Coiffeur");
    expect(lire("dépensé 800 dinars à la pharmacie").label).toBe("Pharmacie");
    expect(lire("3000 dinars de billets d'avion").label).toBe("Billets avion");
  });
});

it("le moyen de paiement suit le portefeuille", () => {
  expect(paiementDuPortefeuille("especes")).toBe("cash");
  expect(paiementDuPortefeuille("courant")).toBe("card");
  expect(paiementDuPortefeuille("livret")).toBeNull();
});
