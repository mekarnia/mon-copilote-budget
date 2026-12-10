/**
 * Un réseau mobile coupe souvent quelques secondes. Supabase relance déjà les
 * lectures ; ici on relance aussi les écritures, mais seulement celles que l'on
 * peut envoyer deux fois sans risque.
 */
const ATTENTES = [700, 2000];
/** Au-delà, une requête partie dans le vide est abandonnée et relancée. */
const DELAI = 12_000;

/** Fonctions SQL qui ne font que lire. */
const LECTURES = new Set([
  "accueil", "resume_mois", "disponible", "soldes", "projets", "echeances", "lignes_budget", "totaux_jour", "contexte_categorie",
  "suggestions_libelles", "libelles_evitables", "imports_detail",
]);

/** Renvoyer cette requête donne-t-il le même résultat que de l'envoyer une fois ? */
export function sansRisque(url: string, methode: string): boolean {
  const u = new URL(url, "http://local");
  if (!u.pathname.includes("/rest/v1/")) return false;
  if (methode === "PATCH") return true; // fixe des valeurs : la seconde fois ne change rien
  if (methode !== "POST") return false;
  const rpc = /\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname)?.[1];
  if (rpc) return LECTURES.has(rpc);
  return u.searchParams.has("on_conflict"); // avec une clé, la même ligne est mise à jour
}

const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function fetchTenace(base: typeof fetch = (...a) => fetch(...a), attentes = ATTENTES, delai = DELAI): typeof fetch {
  return async (entree, init) => {
    const url = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const methode = (init?.method ?? (entree instanceof Request ? entree.method : "GET")).toUpperCase();
    if (!sansRisque(url, methode)) return base(entree, init);
    for (let essai = 0; ; essai++) {
      const arret = new AbortController();
      const annuler = () => arret.abort();
      init?.signal?.addEventListener("abort", annuler);
      const minuteur = setTimeout(annuler, delai);
      try {
        return await base(entree, { ...init, signal: arret.signal });
      } catch (e) {
        if (init?.signal?.aborted || essai >= attentes.length) throw e;
        await attendre(attentes[essai]);
      } finally {
        clearTimeout(minuteur);
        init?.signal?.removeEventListener("abort", annuler);
      }
    }
  };
}

/** Identifiant unique d'une saisie. crypto.randomUUID n'existe pas sur une adresse en http://. */
export function nouvelleCle(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = [...o].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
