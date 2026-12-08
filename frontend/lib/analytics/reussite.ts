import type { StudentJoined, PredictionSummary } from "@/lib/supabase/queries";
import { SEUIL_REUSSITE_PROBABLE } from "./seuils";

export type VerdictReussite = "reussite_probable" | "reussite_fragile" | "echec_probable" | "sans_prediction";

export const VERDICT_LABEL: Record<VerdictReussite, string> = {
  reussite_probable: "Réussite probable",
  reussite_fragile: "Réussite fragile",
  echec_probable: "Risque d'échec",
  sans_prediction: "Sans prédiction",
};

export interface StudentReussite extends StudentJoined {
  p_reussite: number | null; // 0..1
  reussite_predite: boolean | null;
  moyenne_predite: number | null;
  verdict: VerdictReussite;
  explication: string | null;
}

/** Réussite prédite = complément du risque prédit par le modèle retenu
 * (régression logistique, features précoces sans fuite — cf.
 * src/models/run_stage6_classification.py). La décision binaire reprend
 * exactement celle du modèle (a_risque_predit, seuil 0,5) ; la probabilité
 * ne sert qu'à distinguer "probable" de "fragile". Aucune nouvelle
 * prédiction n'est fabriquée ici : un élève sans ligne `predictions` reste
 * "sans prédiction". */
export function verdictReussite(prediction: PredictionSummary | undefined): {
  p_reussite: number | null;
  reussite_predite: boolean | null;
  verdict: VerdictReussite;
} {
  const pRisque = prediction?.probabilite_risque;
  if (prediction === undefined || pRisque === null || pRisque === undefined) {
    return { p_reussite: null, reussite_predite: null, verdict: "sans_prediction" };
  }
  const p_reussite = 1 - pRisque;
  const reussite_predite =
    prediction.a_risque_predit === null || prediction.a_risque_predit === undefined
      ? p_reussite >= 0.5
      : !prediction.a_risque_predit;
  const verdict: VerdictReussite = !reussite_predite
    ? "echec_probable"
    : p_reussite >= SEUIL_REUSSITE_PROBABLE
      ? "reussite_probable"
      : "reussite_fragile";
  return { p_reussite, reussite_predite, verdict };
}

export function buildStudentReussite(
  students: StudentJoined[],
  predictions: Map<string, PredictionSummary>
): StudentReussite[] {
  return students.map((s) => {
    const p = predictions.get(s.id);
    return {
      ...s,
      ...verdictReussite(p),
      moyenne_predite: p?.moyenne_generale_predite ?? null,
      explication: p?.explication_risque_fr ?? null,
    };
  });
}

export interface ReussiteGroup {
  niveau: string;
  classe: string;
  n: number;
  n_avec_prediction: number;
  n_reussite_predite: number;
  n_reussite_observee: number; // élèves non à risque (cible observée)
  pct_reussite_predite: number | null; // 0..1, sur les élèves avec prédiction
  pct_reussite_observee: number | null; // 0..1
}

/** Agrégat par classe : réussite prédite vs observée (a_risque = false). */
export function groupReussiteByClasse(rows: StudentReussite[]): ReussiteGroup[] {
  const groups = new Map<string, StudentReussite[]>();
  for (const r of rows) (groups.get(r.classe) ?? groups.set(r.classe, []).get(r.classe)!).push(r);
  return [...groups.entries()]
    .map(([classe, list]) => {
      const withPred = list.filter((r) => r.reussite_predite !== null);
      const nReussitePredite = withPred.filter((r) => r.reussite_predite).length;
      const nReussiteObservee = list.filter((r) => !r.a_risque).length;
      return {
        niveau: list[0].niveau,
        classe,
        n: list.length,
        n_avec_prediction: withPred.length,
        n_reussite_predite: nReussitePredite,
        n_reussite_observee: nReussiteObservee,
        pct_reussite_predite: withPred.length > 0 ? nReussitePredite / withPred.length : null,
        pct_reussite_observee: list.length > 0 ? nReussiteObservee / list.length : null,
      };
    })
    .sort((a, b) => a.niveau.localeCompare(b.niveau) || a.classe.localeCompare(b.classe));
}
