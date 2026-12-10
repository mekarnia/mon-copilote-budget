import { useState } from "react";
import { Link } from "react-router-dom";
import { useContribute, useProjects, useSaveTransaction, useWallets } from "@/lib/queries";
import { ErrorBanner, Field, MoneyInput, Sheet } from "./ui";
import { nouvelleCle } from "@/lib/reseau";
import { formatCents } from "@shared/money";
import { todayIso } from "@shared/dates";

const PARTS = [5, 10, 20];
/** Une part du revenu, arrondie à la centaine de dinars. */
const part = (cents: number, pct: number) => Math.round((cents * pct) / 100 / 10000) * 10000;

/**
 * Après chaque revenu, proposer d'en mettre une part de côté. C'est un virement :
 * l'argent change de portefeuille, il n'est ni dépensé ni compté deux fois.
 */
export function PropositionEpargne({ amount, walletId, fini }: { amount: number; walletId: number; fini: () => void }) {
  const { data: projets, isPending: p1 } = useProjects();
  const { data: portefeuilles, isPending: p2 } = useWallets();
  const contribuer = useContribute();
  const virer = useSaveTransaction();
  const [cle] = useState(nouvelleCle);
  const [montant, setMontant] = useState<number | null>(part(amount, 10) || null);
  const [choix, setChoix] = useState<string | null>(null);

  const livrets = (portefeuilles ?? []).filter((w) => w.type === "livret" && w.id !== walletId);
  const options = [
    ...livrets.map((w) => ({ cle: `w${w.id}`, nom: w.name, projet: null as number | null, portefeuille: w.id })),
    ...(projets ?? []).filter((p) => !p.done && p.walletId !== walletId).map((p) => ({ cle: `p${p.id}`, nom: `Projet : ${p.name}`, projet: p.id as number | null, portefeuille: p.walletId })),
  ];
  const cible = options.find((o) => o.cle === choix) ?? options[0];
  const enCours = contribuer.isPending || virer.isPending;

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    if (!montant || !cible || enCours) return;
    try {
      if (cible.projet !== null) await contribuer.mutateAsync({ id: cible.projet, amount: montant, fromWalletId: walletId, cleSaisie: cle });
      else {
        await virer.mutateAsync({
          input: { type: "transfer", amount: montant, date: todayIso(), walletId, toWalletId: cible.portefeuille, categoryId: null, projectId: null, label: "Mis de côté", note: "", cleSaisie: cle },
        });
      }
      fini();
    } catch {
      /* affiché ci-dessous */
    }
  }

  return (
    <Sheet open onClose={fini} title="Mettre une part de côté ?">
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">Revenu de {formatCents(amount)} enregistré.</p>
        {p1 || p2 ? <p className="text-sm text-slate-500">Chargement…</p> : options.length === 0 ? (
          <p className="text-sm">
            Il vous faut d'abord un portefeuille de type « Livret / épargne ».{" "}
            <Link to="/reglages/portefeuilles" replace className="font-semibold text-brand">Le créer dans Réglages</Link>
          </p>
        ) : (
          <form className="space-y-4" onSubmit={valider}>
            <div className="grid grid-cols-3 gap-2">
              {PARTS.map((pct) => (
                <button key={pct} type="button" className={`btn h-11 py-0 text-sm ${montant === part(amount, pct) ? "bg-brand text-white" : "btn-ghost"}`} onClick={() => setMontant(part(amount, pct))}>{pct} %</button>
              ))}
            </div>
            <MoneyInput value={montant} onChange={setMontant} />
            <Field label="Vers">
              <select className="input" value={cible?.cle} onChange={(e) => setChoix(e.target.value)}>
                {options.map((o) => <option key={o.cle} value={o.cle}>{o.nom}</option>)}
              </select>
            </Field>
            <p className="text-sm text-slate-500">C'est un virement entre vos portefeuilles : il ne compte pas comme une dépense.</p>
            <ErrorBanner error={contribuer.error || virer.error} />
            <button className="btn-primary w-full" disabled={enCours || !montant || montant > amount}>{enCours ? "Envoi…" : "Mettre de côté"}</button>
          </form>
        )}
        <button className="btn-ghost w-full" onClick={fini}>Plus tard</button>
      </div>
    </Sheet>
  );
}
