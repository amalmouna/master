import type { Subject } from "@/lib/supabase/types";
import type { GradeLite } from "./risque-matiere";
import type { StudentReussite } from "./reussite";
import { ECART_ORIENTATION, SEUIL_PASSAGE, moyenne } from "./seuils";

/** Orientation de fin de collège (3APIC → tronc commun du lycée). Deux
 * grandes filières sont distinguées ici : Sciences (tronc commun
 * scientifique / technologique) et Lettres (tronc commun lettres et
 * sciences humaines). C'est une AIDE à la décision du conseil de classe,
 * fondée uniquement sur les moyennes observées — jamais une décision. */
export type Filiere = "sciences" | "lettres" | "equilibre" | "a_discuter" | "donnees_insuffisantes";

export const FILIERE_LABEL: Record<Filiere, string> = {
  sciences: "Sciences",
  lettres: "Lettres",
  equilibre: "Profil équilibré",
  a_discuter: "À discuter",
  donnees_insuffisantes: "Données insuffisantes",
};

export interface StudentOrientation extends StudentReussite {
  moyenne_sciences: number | null; // Maths, PC, SVT (domaine "scientifique")
  moyenne_lettres: number | null; // langues + histoire-géo
  moyenne_maths: number | null;
  n_matieres_sciences: number;
  n_matieres_lettres: number;
  ecart: number | null; // sciences − lettres
  filiere: Filiere;
  justification: string;
}

/** Niveau de fin de collège : "3APIC" dans les données réelles. Détecté par
 * préfixe plutôt qu'en dur, pour rester valable si le libellé évolue (ex.
 * "3AC"). */
export function isNiveauTroisieme(niveau: string): boolean {
  return /^3/.test(niveau.trim());
}

const MATHS_CODE = /MATH/i;

function f(v: number): string {
  return v.toFixed(2);
}

/** Règle transparente, explicable en une phrase au conseil de classe :
 *  - pas de note scientifique → données insuffisantes (pas d'imputation) ;
 *  - |sciences − lettres| < 1 pt → profil équilibré (les deux possibles) ;
 *  - sciences ≥ lettres + 1 et sciences ≥ 10 → Sciences ;
 *  - lettres ≥ sciences + 1 et lettres ≥ 10 → Lettres ;
 *  - sinon (domaine dominant sous 10) → à discuter. */
export function decideFiliere(
  moyenneSciences: number | null,
  moyenneLettres: number | null
): { filiere: Filiere; justification: string } {
  if (moyenneSciences === null || moyenneLettres === null) {
    return {
      filiere: "donnees_insuffisantes",
      justification:
        moyenneSciences === null
          ? "Aucune note scientifique importée (Maths/PC/SVT) : comparaison impossible."
          : "Aucune note de langues ou d'histoire-géographie importée : comparaison impossible.",
    };
  }
  const ecart = moyenneSciences - moyenneLettres;
  const resume = `Sciences ${f(moyenneSciences)} vs Lettres ${f(moyenneLettres)} (écart ${ecart >= 0 ? "+" : ""}${f(ecart)})`;
  if (Math.abs(ecart) < ECART_ORIENTATION) {
    return {
      filiere: "equilibre",
      justification: `${resume} : résultats proches, les deux filières restent ouvertes — tenir compte du projet de l'élève.`,
    };
  }
  if (ecart > 0 && moyenneSciences >= SEUIL_PASSAGE) {
    return { filiere: "sciences", justification: `${resume} : nettement plus solide en matières scientifiques.` };
  }
  if (ecart < 0 && moyenneLettres >= SEUIL_PASSAGE) {
    return { filiere: "lettres", justification: `${resume} : nettement plus solide en langues et sciences humaines.` };
  }
  return {
    filiere: "a_discuter",
    justification: `${resume} : le domaine le plus fort reste sous 10/20, orientation à discuter en conseil de classe.`,
  };
}

/** Calcule l'orientation suggérée de chaque élève de 3e année. Les élèves
 * dont la réussite n'est PAS prédite sont renvoyés à part (`nonEligibles`) :
 * on ne propose une filière qu'aux élèves que le modèle voit passer. */
export function computeOrientation(
  rows: StudentReussite[],
  grades: GradeLite[],
  subjects: Subject[]
): { eligibles: StudentOrientation[]; nonEligibles: StudentReussite[] } {
  const domaineByCode = new Map(subjects.map((s) => [s.code, s.domaine]));
  const gradesByStudent = new Map<string, GradeLite[]>();
  for (const g of grades) {
    if (g.moyenne_matiere === null) continue;
    (gradesByStudent.get(g.student_id) ?? gradesByStudent.set(g.student_id, []).get(g.student_id)!).push(g);
  }

  const troisieme = rows.filter((r) => isNiveauTroisieme(r.niveau));
  // Élève sans prédiction : on se rabat sur la réussite observée (non à
  // risque) plutôt que de l'exclure silencieusement.
  const reussit = (r: StudentReussite) => (r.reussite_predite === null ? !r.a_risque : r.reussite_predite);

  const eligibles = troisieme.filter(reussit).map((r) => {
    const gs = gradesByStudent.get(r.id) ?? [];
    const sciences = gs.filter((g) => domaineByCode.get(g.subject_code) === "scientifique");
    const lettres = gs.filter((g) => {
      const d = domaineByCode.get(g.subject_code);
      return d === "linguistique" || d === "sciences_humaines";
    });
    const moyenneSciences = moyenne(sciences.map((g) => g.moyenne_matiere));
    const moyenneLettres = moyenne(lettres.map((g) => g.moyenne_matiere));
    const { filiere, justification } = decideFiliere(moyenneSciences, moyenneLettres);
    return {
      ...r,
      moyenne_sciences: moyenneSciences,
      moyenne_lettres: moyenneLettres,
      moyenne_maths: moyenne(gs.filter((g) => MATHS_CODE.test(g.subject_code)).map((g) => g.moyenne_matiere)),
      n_matieres_sciences: sciences.length,
      n_matieres_lettres: lettres.length,
      ecart: moyenneSciences !== null && moyenneLettres !== null ? moyenneSciences - moyenneLettres : null,
      filiere,
      justification,
    };
  });

  const ordre: Filiere[] = ["sciences", "lettres", "equilibre", "a_discuter", "donnees_insuffisantes"];
  eligibles.sort(
    (a, b) =>
      ordre.indexOf(a.filiere) - ordre.indexOf(b.filiere) ||
      a.classe.localeCompare(b.classe) ||
      (a.nom_complet ?? a.student_pseudo).localeCompare(b.nom_complet ?? b.student_pseudo)
  );

  return { eligibles, nonEligibles: troisieme.filter((r) => !reussit(r)) };
}

export function countByFiliere(rows: StudentOrientation[]): Record<Filiere, number> {
  const counts: Record<Filiere, number> = {
    sciences: 0,
    lettres: 0,
    equilibre: 0,
    a_discuter: 0,
    donnees_insuffisantes: 0,
  };
  for (const r of rows) counts[r.filiere] += 1;
  return counts;
}
