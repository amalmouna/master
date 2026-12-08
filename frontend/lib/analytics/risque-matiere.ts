import type { Subject } from "@/lib/supabase/types";
import type { StudentJoined } from "@/lib/supabase/queries";
import { SEUIL_CRITIQUE, SEUIL_PASSAGE } from "./seuils";

export interface GradeLite {
  student_id: string;
  subject_code: string;
  moyenne_matiere: number | null;
}

export type NiveauRisqueMatiere = "critique" | "a_risque";

export interface SubjectRiskSummary {
  code: string;
  nom_fr: string;
  domaine: string;
  n_suivi: number;
  n_a_risque: number; // moyenne matière < 10 (inclut les critiques)
  n_critique: number; // moyenne matière < 8
  pct_a_risque: number; // 0..1
  moyenne: number | null;
}

export interface SubjectRiskStudent extends StudentJoined {
  moyenne_matiere: number;
  niveau_risque: NiveauRisqueMatiere;
}

export interface ClassSubjectRisk {
  niveau: string;
  classe: string;
  n_suivi: number;
  n_a_risque: number;
  n_critique: number;
  pct_a_risque: number;
}

export function niveauRisqueMatiere(moyenne: number): NiveauRisqueMatiere | null {
  if (moyenne < SEUIL_CRITIQUE) return "critique";
  if (moyenne < SEUIL_PASSAGE) return "a_risque";
  return null;
}

/** Risque PAR MATIÈRE : un élève est "à risque en X" si sa moyenne observée
 * dans X est sous 10/20 (critique sous 8/20). Complémentaire du risque
 * global (students.a_risque) : un élève globalement hors risque peut être
 * en grande difficulté dans une seule matière, et c'est précisément ce que
 * cette vue fait ressortir. Seules les matières réellement suivies (ligne
 * grades avec une moyenne) comptent — jamais d'imputation. */
export function computeSubjectRisk(
  students: StudentJoined[],
  grades: GradeLite[],
  subjects: Subject[]
): {
  summaries: SubjectRiskSummary[];
  studentsBySubject: Map<string, SubjectRiskStudent[]>;
  classesBySubject: Map<string, ClassSubjectRisk[]>;
} {
  const studentById = new Map(students.map((s) => [s.id, s]));
  const studentsBySubject = new Map<string, SubjectRiskStudent[]>();
  const followed = new Map<string, number[]>();
  const classAgg = new Map<string, Map<string, ClassSubjectRisk>>();

  for (const g of grades) {
    if (g.moyenne_matiere === null) continue;
    const s = studentById.get(g.student_id);
    if (!s) continue; // hors périmètre filtré (niveau/classe) ou hors RLS

    (followed.get(g.subject_code) ?? followed.set(g.subject_code, []).get(g.subject_code)!).push(
      g.moyenne_matiere
    );

    const perClass = classAgg.get(g.subject_code) ?? classAgg.set(g.subject_code, new Map()).get(g.subject_code)!;
    const c =
      perClass.get(s.classe) ??
      perClass
        .set(s.classe, { niveau: s.niveau, classe: s.classe, n_suivi: 0, n_a_risque: 0, n_critique: 0, pct_a_risque: 0 })
        .get(s.classe)!;
    c.n_suivi += 1;

    const niveau = niveauRisqueMatiere(g.moyenne_matiere);
    if (niveau) {
      c.n_a_risque += 1;
      if (niveau === "critique") c.n_critique += 1;
      (studentsBySubject.get(g.subject_code) ?? studentsBySubject.set(g.subject_code, []).get(g.subject_code)!).push({
        ...s,
        moyenne_matiere: g.moyenne_matiere,
        niveau_risque: niveau,
      });
    }
  }

  for (const list of studentsBySubject.values()) {
    list.sort((a, b) => a.moyenne_matiere - b.moyenne_matiere);
  }

  const classesBySubject = new Map<string, ClassSubjectRisk[]>();
  for (const [code, perClass] of classAgg) {
    classesBySubject.set(
      code,
      [...perClass.values()]
        .map((c) => ({ ...c, pct_a_risque: c.n_suivi > 0 ? c.n_a_risque / c.n_suivi : 0 }))
        .sort((a, b) => b.pct_a_risque - a.pct_a_risque || a.classe.localeCompare(b.classe))
    );
  }

  const summaries = subjects
    .map((subject) => {
      const notes = followed.get(subject.code) ?? [];
      const atRisk = studentsBySubject.get(subject.code) ?? [];
      return {
        code: subject.code,
        nom_fr: subject.nom_fr,
        domaine: subject.domaine,
        n_suivi: notes.length,
        n_a_risque: atRisk.length,
        n_critique: atRisk.filter((s) => s.niveau_risque === "critique").length,
        pct_a_risque: notes.length > 0 ? atRisk.length / notes.length : 0,
        moyenne: notes.length > 0 ? notes.reduce((a, b) => a + b, 0) / notes.length : null,
      };
    })
    .filter((s) => s.n_suivi > 0)
    .sort((a, b) => b.pct_a_risque - a.pct_a_risque);

  return { summaries, studentsBySubject, classesBySubject };
}
