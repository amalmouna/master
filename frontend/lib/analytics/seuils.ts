/** Seuils pédagogiques partagés par les vues "risque par matière",
 * "prédiction de réussite" et "orientation 3APIC". Alignés sur le pipeline
 * Python (src/models/targets.py : PASSING_GRADE = 10, note de passage
 * marocaine) et sur getSubjectSignals (% sous 10 / % sous 8). */
export const SEUIL_PASSAGE = 10;
export const SEUIL_CRITIQUE = 8;

/** Probabilité de réussite (= 1 − probabilite_risque) au-dessus de laquelle
 * la réussite est jugée "probable" plutôt que "fragile". La décision binaire
 * elle-même reste celle du modèle (a_risque_predit, seuil 0,5 de
 * clf.predict dans src/score_import.py) — ce seuil ne fait que nuancer. */
export const SEUIL_REUSSITE_PROBABLE = 0.7;

/** Écart minimal (en points /20) entre moyenne scientifique et moyenne
 * lettres pour proposer une filière plutôt que "profil équilibré". */
export const ECART_ORIENTATION = 1;

/** Moyenne simple des valeurs non nulles ; null si aucune. */
export function moyenne(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function formatNote(v: number | null | undefined): string {
  return typeof v === "number" ? `${v.toFixed(2)}/20` : "—";
}

export function formatPct(v: number | null | undefined, digits = 0): string {
  return typeof v === "number" ? `${(v * 100).toFixed(digits)}%` : "—";
}
