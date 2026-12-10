export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Une coupure de réseau porte le statut 0 : la demande n'est pas arrivée, ou sa réponse s'est perdue. */
export const COUPURE = "Connexion perdue. Vérifiez le réseau, puis réessayez.";

/** Les navigateurs ne s'accordent pas sur le texte d'une requête qui n'aboutit pas. */
export function estCoupure(e: { message?: string; name?: string } | null | undefined): boolean {
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed|aborterror|timeouterror|timed? ?out|connection (was )?lost/i.test(`${e?.name ?? ""} ${e?.message ?? ""}`);
}
