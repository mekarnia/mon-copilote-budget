import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  categorize, useCategories, useConfirmTransaction, useDeleteTransaction, useExtractReceipt, useHabits, useLabels, useParseSpeech,
  useReglagesFoyer, useRemovePhoto, useSaveTransaction, useTransaction, useTransactionContext, useUploadPhoto, useWallets,
} from "@/lib/queries";
import { Link } from "react-router-dom";
import { monthLabel } from "@shared/dates";
import { dicteeDisponible, ecouter, SILENCE_MS, type Ecoute } from "@/lib/speech";
import { paiementDuPortefeuille, paiementParDefaut, portefeuillePour } from "@shared/dictee";
import { ApiError } from "@/lib/erreur";
import { nouvelleCle } from "@/lib/reseau";
import { PropositionEpargne } from "@/components/PropositionEpargne";
import { MoneyInput, Field, ErrorBanner, useGoBack, Bandeau } from "@/components/ui";
import { IconCamera, IconCard, IconCash, IconLeft, IconMic, IconPen } from "@/components/icons";
import { CategoryPicker } from "@/components/CategoryPicker";
import { todayIso } from "@shared/dates";
import { formatCents } from "@shared/money";
import { PAYMENT_LABEL, PAYMENT_METHODS, type PaymentMethod, type TransactionDraft, type TxType } from "@shared/types";

const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const TYPE_OPTIONS: { value: TxType; label: string }[] = [
  { value: "expense", label: "Dépense" },
  { value: "income", label: "Revenu" },
  { value: "transfer", label: "Virement" },
];

export function TransactionFormPage() {
  const goBack = useGoBack();
  const params = useParams();
  const editId = params.id ? Number(params.id) : null;
  const { data: existing } = useTransaction(editId);
  const { data: wallets = [] } = useWallets();
  const { data: categories = [] } = useCategories();
  const save = useSaveTransaction();
  const remove = useDeleteTransaction();
  const confirmTx = useConfirmTransaction();
  const upload = useUploadPhoto();
  const removePhoto = useRemovePhoto();
  const extract = useExtractReceipt();
  const parseSpeech = useParseSpeech();
  const fileRef = useRef<HTMLInputElement>(null);
  const receiptRef = useRef<HTMLInputElement>(null);

  const [type, setType] = useState<TxType>("expense");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState(nowTime());
  const { data: reglages } = useReglagesFoyer();
  const paiementDefaut = paiementParDefaut(reglages?.paiementParDefaut);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);
  const [walletId, setWalletId] = useState<number | null>(null);
  const [toWalletId, setToWalletId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [labelFocused, setLabelFocused] = useState(false);
  const { data: suggestions = [] } = useLabels(labelFocused ? label : "");
  const { data: habits = [] } = useHabits(type, categoryId, amount);
  const { data: context } = useTransactionContext(editId);
  const visibleHabits = editId ? [] : habits.filter((h) => h.label !== label);

  // MVC 2 : brouillon IA, dictée, catégorie proposée
  const [draftInfo, setDraftInfo] = useState<{ source: "photo" | "voice"; question: string | null } | null>(null);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [suggested, setSuggested] = useState<"rule" | "ai" | null>(null);
  const [describe, setDescribe] = useState("");
  const [showDescribe, setShowDescribe] = useState(false);
  const insecure = typeof window !== "undefined" && !window.isSecureContext;
  const recognizerRef = useRef<Ecoute | null>(null);
  const speechAvailable = dicteeDisponible();
  // La clé de cette saisie : appuyer deux fois, ou réessayer après une coupure, n'ajoute qu'une opération.
  const cle = useRef(nouvelleCle());
  const envoi = useRef(false);
  const [enregistree, setEnregistree] = useState(false);
  const [aEpargner, setAEpargner] = useState<{ amount: number; walletId: number } | null>(null);
  const [erreurMicro, setErreurMicro] = useState<string | null>(null);

  // Nouvelle dépense : espèces et portefeuille Espèces par défaut (réglage du foyer), sauf si on choisit autre chose.
  const defautApplique = useRef(false);
  useEffect(() => {
    if (editId || defautApplique.current || !wallets.length || reglages === undefined) {
      if (editId && walletId === null && wallets.length) setWalletId(wallets[0].id);
      return;
    }
    defautApplique.current = true;
    if (paiementDefaut) {
      setPaymentMethod(paiementDefaut);
      setWalletId(portefeuillePour(paiementDefaut, wallets) ?? wallets[0].id);
    } else if (walletId === null) {
      setWalletId(wallets[0].id);
    }
  }, [wallets, walletId, reglages, paiementDefaut, editId]);


  useEffect(() => {
    if (!existing) return;
    setType(existing.type);
    setAmount(existing.amount);
    setDate(existing.date);
    setTime(existing.time ?? "");
    setPaymentMethod(existing.paymentMethod ?? null);
    setWalletId(existing.walletId);
    setToWalletId(existing.toWalletId);
    setCategoryId(existing.technical ? null : existing.categoryId);
    setLabel(existing.label);
    setNote(existing.note);
    if (existing.note) setShowMore(true);
  }, [existing]);

  useEffect(() => {
    return () => {
      recognizerRef.current?.annuler();
    };
  }, []);

  function applyDraft(d: TransactionDraft) {
    if (d.type) setType(d.type);
    if (d.amount) setAmount(d.amount);
    if (d.date) setDate(d.date);
    if (d.paymentMethod) choosePayment(d.paymentMethod);
    else if (d.walletId) chooseWallet(d.walletId);
    if (d.toWalletId) setToWalletId(d.toWalletId);
    if (d.categoryId && categories.some((c) => c.id === d.categoryId)) setCategoryId(d.categoryId);
    setLabel(d.label);
    setDraftInfo({ source: d.source, question: d.question });
  }

  /** Espèces -> portefeuille de type espèces ; Carte -> compte courant, si ces portefeuilles existent. */
  function choosePayment(m: PaymentMethod) {
    setPaymentMethod(m);
    const voulu = m === "cash" ? "especes" : "courant";
    if (wallets.find((w) => w.id === walletId)?.type === voulu) return; // déjà le bon, quand il y en a plusieurs
    const target = wallets.find((w) => w.type === voulu);
    if (target) setWalletId(target.id);
  }

  /** L'inverse : choisir le portefeuille règle le moyen de paiement, pour que les deux se suivent toujours. */
  function chooseWallet(id: number) {
    const w = wallets.find((x) => x.id === id);
    if (!w) return;
    setWalletId(id);
    setPaymentMethod(paiementDuPortefeuille(w.type));
  }

  async function onReceipt(file: File) {
    setPendingPhoto(file);
    setShowMore(true);
    try {
      applyDraft(await extract.mutateAsync(file));
    } catch {
      /* l'erreur est affichée par ErrorBanner, la photo reste attachée */
    }
  }

  function toggleListening() {
    if (listening) {
      recognizerRef.current?.terminer();
      return;
    }
    setTranscript("");
    setErreurMicro(null);
    // Pendant qu'on parle, la fonction IA se réveille : elle sera prête si on a besoin d'elle.
    void import("@/lib/backend").then((b) => b.prechaufferIa());
    const ecoute = ecouter({
      auFil: setTranscript,
      fin: (t) => {
        setListening(false);
        recognizerRef.current = null;
        setTranscript(t);
        if (t) parseSpeech.mutateAsync(t).then(applyDraft).catch(() => undefined);
      },
      erreur: (m) => { setListening(false); setErreurMicro(m); },
    });
    if (!ecoute) return;
    recognizerRef.current = ecoute;
    setListening(true);
  }

  async function onLabelBlur() {
    setTimeout(() => setLabelFocused(false), 150);
    if (categoryId !== null || type === "transfer" || label.trim().length < 2) return;
    try {
      const s = await categorize(label, type);
      if (s.categoryId && categories.some((c) => c.id === s.categoryId)) {
        setCategoryId(s.categoryId);
        setSuggested(s.source === "rule" ? "rule" : "ai");
        // Le paiement déjà choisi l'emporte sur le portefeuille dont la règle se souvient.
        if (s.walletId && !paymentMethod) chooseWallet(s.walletId);
      }
    } catch {
      /* pas de suggestion */
    }
  }

  const canSave = amount !== null && amount > 0 && walletId !== null && (type === "transfer" ? toWalletId !== null && toWalletId !== walletId : categoryId !== null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave || amount === null || walletId === null || envoi.current) return;
    envoi.current = true;
    try {
      const saved = await save.mutateAsync({
        id: editId ?? undefined,
        input: {
          type, amount, date, walletId, toWalletId: type === "transfer" ? toWalletId : null, categoryId: type === "transfer" ? null : categoryId,
          projectId: existing?.projectId ?? null, label, note, paymentMethod: type === "transfer" ? null : paymentMethod, time: time || null,
          cleSaisie: editId ? undefined : cle.current,
        },
      });
      setEnregistree(true);
      if (pendingPhoto) await upload.mutateAsync({ id: saved.id, file: pendingPhoto });
      // Un revenu arrive : c'est le bon moment pour mettre de côté, avant de dépenser.
      if (!editId && type === "income") setAEpargner({ amount, walletId });
      else goBack();
    } catch {
      /* affiché au-dessus des boutons ; la saisie reste à l'écran */
    } finally {
      envoi.current = false;
    }
  }

  const isAdjustment = existing?.technical && existing.type !== "transfer";
  const toVerify = existing?.status === "to_verify";
  const busy = extract.isPending || parseSpeech.isPending;

  return (
    <div className="mx-auto min-h-full max-w-lg px-4 pb-10 pt-4">
      <Bandeau>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="-ml-2 flex size-11 shrink-0 items-center justify-center text-white/80" onClick={goBack} aria-label="Retour"><IconLeft size={22} /></button>
          {!isAdjustment ? (
            <div className="flex min-w-0 flex-1 justify-center rounded-xl bg-white/15 p-[3px]">
              {TYPE_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => { setType(o.value); setCategoryId(null); setSuggested(null); }}
                  className={`flex h-[38px] min-w-0 flex-1 items-center justify-center rounded-lg px-2 text-sm font-semibold ${type === o.value ? "bg-white text-brand" : "text-white/85"}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          ) : <span className="flex-1 text-center text-[15px] font-semibold">Correction de solde</span>}
          <span className="size-11 shrink-0" />
        </div>
        <MoneyInput value={amount} onChange={setAmount} autoFocus={!editId} onBandeau />
      </Bandeau>

      {!editId && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          <button type="button" className={`btn h-12 px-2 py-0 text-sm ${listening ? "bg-red-600 text-white" : "btn-ghost"}`} onClick={toggleListening} disabled={!speechAvailable || insecure || busy}>
            <IconMic size={18} />{listening ? "Terminer" : "Dicter"}
          </button>
          <button type="button" className={`btn-ghost h-12 px-2 py-0 text-sm ${showDescribe ? "ring-2 ring-brand" : ""}`} onClick={() => setShowDescribe((v) => !v)} disabled={busy}><IconPen size={18} />Décrire</button>
          <button type="button" className="btn-ghost h-12 px-2 py-0 text-sm" onClick={() => receiptRef.current?.click()} disabled={busy}><IconCamera size={18} />Ticket</button>
          <input ref={receiptRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && onReceipt(e.target.files[0])} />
        </div>
      )}
      {!editId && showDescribe && (
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (describe.trim()) parseSpeech.mutateAsync(describe.trim()).then(applyDraft).catch(() => undefined);
          }}
        >
          <input className="input" autoFocus value={describe} onChange={(e) => setDescribe(e.target.value)} placeholder="1200 dinars de courses chez Ardis hier" disabled={busy} />
          <button className="btn-primary" disabled={!describe.trim() || busy}>OK</button>
        </form>
      )}
      {!editId && showDescribe && <p className="mb-3 text-xs text-slate-500">Astuce : le micro du clavier du téléphone fonctionne dans ce champ.</p>}
      {!editId && insecure && !showDescribe && (
        <p className="mb-3 text-xs text-slate-500">Micro et appareil photo indisponibles sur une adresse en http:// : utilisez « Décrire » avec le micro du clavier, ou autorisez cette adresse dans chrome://flags (« Insecure origins treated as secure »).</p>
      )}
      {!editId && !speechAvailable && !insecure && <p className="mb-3 text-xs text-slate-500">La dictée n'est disponible que dans Chrome (Android ou ordinateur).</p>}
      {(listening || transcript) && !busy && (
        <div className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
          <p>{transcript || "Parlez, par exemple : « 1200 dinars de courses chez Ardis hier »"}</p>
          {listening && (
            <p className="mt-1 text-xs text-slate-500">
              Prenez votre temps : j'écoute jusqu'à {SILENCE_MS / 1000} secondes de silence, ou touchez « Terminer ».
            </p>
          )}
        </div>
      )}
      {erreurMicro && <p className="mb-3 text-sm font-medium text-rose-600">{erreurMicro}</p>}
      {busy && <p className="mb-3 rounded-xl bg-brand/10 px-3 py-2 text-sm">Lecture en cours…</p>}
      {draftInfo && !busy && (
        <div className="mb-3 rounded-xl bg-brand/10 px-3 py-2 text-sm">
          <p>{draftInfo.source === "photo" ? "Ticket lu." : "Compris."} Vérifiez puis appuyez sur Ajouter.</p>
          {draftInfo.question && <p className="mt-1 font-semibold">{draftInfo.question}</p>}
        </div>
      )}
      <ErrorBanner error={extract.error || parseSpeech.error} />

      {toVerify && (
        <div className="mb-3 flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <span>Importée du relevé, à vérifier.</span>
          <button type="button" className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white" onClick={async () => { try { await confirmTx.mutateAsync(existing!.id); goBack(); } catch { /* affiché plus bas */ } }}>C'est bon</button>
        </div>
      )}
      {isAdjustment && <p className="mb-3 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800">Correction de solde automatique. Vous pouvez la supprimer si elle est erronée.</p>}

      <form onSubmit={submit} className="mt-2 space-y-5">

        {type !== "transfer" && !isAdjustment && (
          <div className="grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => choosePayment(m)}
                className={`btn h-13 py-0 ${paymentMethod === m ? "bg-brand text-white" : "btn-ghost"}`}
                style={{ height: 52 }}
              >
                {m === "card" ? <IconCard size={20} /> : <IconCash size={20} />} {PAYMENT_LABEL[m]}
              </button>
            ))}
          </div>
        )}

        {type !== "transfer" && !isAdjustment && (
          <Field label={suggested ? `Catégorie (${suggested === "rule" ? "d'après vos habitudes" : "proposée par l'IA"})` : "Catégorie"}>
            <CategoryPicker categories={categories} type={type} value={categoryId} onChange={(id) => { setCategoryId(id); setSuggested(null); }} />
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label={type === "transfer" ? "Depuis" : "Portefeuille"}>
            <select className="input min-w-0 px-3" value={walletId ?? ""} onChange={(e) => chooseWallet(Number(e.target.value))}>
              {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          {type === "transfer" ? (
            <Field label="Vers">
              <select className="input" value={toWalletId ?? ""} onChange={(e) => setToWalletId(Number(e.target.value))}>
                <option value="">Choisir…</option>
                {wallets.filter((w) => w.id !== walletId).map((w) => <option key={w.id} value={w.id}>{w.name} ({formatCents(w.balance)})</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          )}
        </div>
        {type === "transfer" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
            <Field label="Heure"><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          </div>
        ) : (
          <Field label="Heure"><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        )}

        {editId && context?.parent && (
          <div className="rounded-xl bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
            <p className="mb-1 text-xs text-slate-500">{type === "income" ? "Reçu" : "Dépensé"} en {monthLabel(context.month!)}</p>
            <Link to={`/transactions?categoryId=${context.parent.id}&month=${context.month}`} className="flex items-center justify-between py-0.5 font-semibold">
              <span>Total {context.parent.icon} {context.parent.name} <span className="font-normal text-slate-500">· {context.parent.count} op.</span></span>
              <span>{formatCents(context.parent.total)} ›</span>
            </Link>
            {context.subs.map((sub) => (
              <Link key={sub.id} to={`/transactions?categoryId=${sub.id}&month=${context.month}`} className={`flex items-center justify-between py-0.5 pl-3 ${sub.id === context.currentId ? "" : "text-slate-600 dark:text-slate-300"}`}>
                <span>{sub.id === context.currentId ? "▸ " : ""}{sub.name} <span className="text-slate-500">· {sub.count} op.</span></span>
                <span>{formatCents(sub.total)} ›</span>
              </Link>
            ))}
          </div>
        )}

        {visibleHabits.length > 0 && (
          <div>
            <span className="label">Vos habitudes</span>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {visibleHabits.map((h) => (
                <button
                  key={h.label}
                  type="button"
                  className="chip shrink-0 bg-brand/10 text-left"
                  onClick={() => {
                    setLabel(h.label);
                    if (amount === null) setAmount(h.typicalAmount);
                    if (h.categoryId && categories.some((c) => c.id === h.categoryId)) { setCategoryId(h.categoryId); setSuggested("rule"); }
                    chooseWallet(h.walletId);
                  }}
                >
                  {h.label} <span className="text-slate-500">· {formatCents(h.typicalAmount)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {!isAdjustment && (
          <Field label="Libellé (facultatif)">
            <div className="relative">
              <input className="input" value={label} placeholder={type === "expense" ? "Carrefour, cantine, essence…" : "Salaire, CAF…"} onChange={(e) => setLabel(e.target.value)}
                onFocus={() => setLabelFocused(true)} onBlur={onLabelBlur} />
              {labelFocused && suggestions.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow dark:border-slate-700 dark:bg-slate-900">
                  {suggestions.map((s) => (
                    <li key={s.label}>
                      <button type="button" className="w-full px-4 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => { setLabel(s.label); if (s.type === type && s.categoryId) setCategoryId(s.categoryId); chooseWallet(s.walletId); setLabelFocused(false); }}>
                        {s.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Field>
        )}

        {!showMore ? (
          <button type="button" className="-my-2 flex h-11 items-center text-sm font-medium text-brand" onClick={() => setShowMore(true)}>+ Note ou photo</button>
        ) : (
          <div className="space-y-3">
            <Field label="Note"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="space-y-2">
              <span className="label">Photo</span>
              {existing?.photoPath && !pendingPhoto && (
                <div className="space-y-2">
                  <img src={existing.photoPath} alt="Ticket" className="max-h-64 rounded-xl" />
                  <button type="button" className="btn-danger w-full" onClick={() => removePhoto.mutate(existing.id)}>Retirer la photo</button>
                </div>
              )}
              {pendingPhoto && <p className="text-sm text-slate-500">Photo prête : {pendingPhoto.name}</p>}
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPendingPhoto(e.target.files?.[0] ?? null)} />
              <button type="button" className="btn-ghost w-full" onClick={() => fileRef.current?.click()}>📷 Joindre une photo</button>
            </div>
          </div>
        )}

        {save.error instanceof ApiError && save.error.status === 0 ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
            Connexion perdue. Votre saisie est conservée ici : appuyez de nouveau sur « {editId ? "Enregistrer" : "Ajouter"} », elle ne sera pas enregistrée deux fois.
          </p>
        ) : <ErrorBanner error={save.error} />}
        {upload.error && enregistree && <p className="text-sm">L'opération est enregistrée. Seule la photo n'est pas partie : réessayez, ou revenez en arrière.</p>}
        <ErrorBanner error={upload.error || confirmTx.error || remove.error} />
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button type="button" className="btn-ghost text-lg" onClick={goBack}>{enregistree ? "Retour" : "Annuler"}</button>
          <button className="btn-primary text-lg" disabled={!canSave || save.isPending || upload.isPending || busy}>{save.isPending || upload.isPending ? "Envoi…" : editId ? "Enregistrer" : "Ajouter"}</button>
        </div>
        {editId && (
          <button type="button" className="btn-danger w-full" onClick={async () => { if (confirm("Supprimer cette transaction ?")) { try { await remove.mutateAsync(editId); goBack(); } catch { /* affiché au-dessus */ } } }}>
            Supprimer
          </button>
        )}
      </form>
      {aEpargner && <PropositionEpargne {...aEpargner} fini={goBack} />}
    </div>
  );
}
