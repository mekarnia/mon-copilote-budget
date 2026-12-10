import { useState } from "react";
import { useMonthSummary } from "@/lib/queries";
import { currentMonth, monthLabel, shiftMonth } from "@shared/dates";
import { formatCents } from "@shared/money";
import { Money } from "./ui";
import { IconLeft, IconRight } from "./icons";

/** Solde de début + revenus − dépenses = solde de fin, mois par mois. */
export function ResumeMois() {
  const actuel = currentMonth();
  const [month, setMonth] = useState(actuel);
  const { data, error } = useMonthSummary(month);
  const enCours = month === actuel;
  return (
    <section className="card space-y-2">
      <div className="flex items-center justify-between">
        <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mois précédent" className="-my-2 -ml-3 flex size-11 items-center justify-center text-slate-500"><IconLeft size={20} /></button>
        <h2 className="font-semibold capitalize">{monthLabel(month)}</h2>
        <button onClick={() => setMonth(shiftMonth(month, 1))} disabled={enCours} aria-label="Mois suivant" className="-my-2 -mr-3 flex size-11 items-center justify-center text-slate-500 disabled:opacity-30"><IconRight size={20} /></button>
      </div>
      {!data ? <p className="text-sm text-slate-500">{error ? (error as Error).message : "Chargement…"}</p> : (
        <dl className={`space-y-1.5 text-sm ${data.month === month ? "" : "opacity-50"}`}>
          <Ligne nom="Solde de début" cents={data.opening} />
          <Ligne nom="Revenus" cents={data.income} signe />
          <Ligne nom="Dépenses" cents={-data.expense} signe />
          {data.other !== 0 && <Ligne nom="Corrections de solde" cents={data.other} signe />}
          <div className="border-t border-slate-200 pt-1.5 dark:border-slate-700">
            <Ligne nom={enCours ? "Solde actuel" : "Solde de fin"} cents={data.closing} fort />
          </div>
          {data.saved !== 0 && (
            <p className="text-xs text-slate-500">{data.saved > 0 ? `Dont ${formatCents(data.saved)} mis de côté ce mois-ci.` : `${formatCents(-data.saved)} repris sur l'épargne ce mois-ci.`}</p>
          )}
        </dl>
      )}
    </section>
  );
}

function Ligne({ nom, cents, signe = false, fort = false }: { nom: string; cents: number; signe?: boolean; fort?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${fort ? "font-bold" : ""}`}>
      <dt className={fort ? "" : "text-slate-500"}>{nom}</dt>
      <dd><Money cents={cents} signed={signe} /></dd>
    </div>
  );
}
