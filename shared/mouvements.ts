import type { Transaction } from "./types.js";

type Mouvement = Pick<Transaction, "type" | "amount" | "technical" | "walletId" | "toWalletId">;

/** Ce qu'une opération change, en centimes. Vu d'un portefeuille, un virement entre ou sort ; vu de l'ensemble, il ne fait que déplacer. */
export function effet(t: Mouvement, walletId: number | null): number {
  if (t.type === "transfer") return walletId && t.toWalletId !== walletId ? -t.amount : t.amount;
  return t.type === "income" ? t.amount : -t.amount;
}

/**
 * Entrées et sorties d'un portefeuille. Une correction de solde n'est ni une
 * rentrée ni une dépense : mêlée aux mouvements, elle doublait les sorties
 * affichées. Elle est donc comptée à part.
 */
export function mouvements(liste: Mouvement[], walletId: number | null) {
  let entre = 0, sorti = 0, corrections = 0;
  for (const t of liste) {
    const cents = effet(t, walletId);
    if (t.technical && t.type !== "transfer") corrections += cents;
    else if (cents > 0) entre += cents;
    else sorti -= cents;
  }
  return { entre, sorti, corrections };
}
