import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getAvailableAcademicYears,
  getDatasetIdsForYear,
  resolveSelectedAnnee,
  getStudentsJoined,
  applyStudentFilters,
  getSubjectGrades,
} from "@/lib/supabase/queries";
import { computeSubjectRisk } from "@/lib/analytics/risque-matiere";
import { buildCsv } from "@/lib/export/csv";
import { buildPdf } from "@/lib/export/pdf";
import { anneeForFilename, anneeForHeader } from "@/lib/export/filenames";
import { exportHeaders } from "@/lib/export/response";

export const dynamic = "force-dynamic";

/** Export "élèves à risque par matière" — une matière précise (?matiere=)
 * ou toutes les matières si absent, pour le filtre courant (année, niveau,
 * classe). Périmètre décidé par RLS (createSupabaseServerClient). */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response("Non authentifié.", { status: 401 });

  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const niveau = url.searchParams.get("niveau") || undefined;
  const classe = url.searchParams.get("classe") || undefined;
  const matiere = url.searchParams.get("matiere") || undefined;
  const anneeParam = url.searchParams.get("annee") || undefined;

  const anneesScolaires = await getAvailableAcademicYears();
  const selectedAnnee = resolveSelectedAnnee(anneeParam, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);

  const [students, { subjects, grades }] = await Promise.all([
    getStudentsJoined(datasetIds),
    getSubjectGrades(datasetIds),
  ]);
  const scoped = applyStudentFilters(students, { niveau, classe });
  const { summaries, studentsBySubject } = computeSubjectRisk(scoped, grades, subjects);
  const matieres = summaries.filter((s) => !matiere || s.code === matiere);

  const headerLine = [anneeForHeader(selectedAnnee), niveau, classe].filter(Boolean).join(" · ");
  const filenameBase = `risque_par_matiere_${matiere ? `${matiere.replace(/[^A-Za-z0-9]+/g, "-")}_` : ""}${anneeForFilename(selectedAnnee)}`;
  const label = (n: string) => (n === "critique" ? "Critique (<8)" : "À risque (<10)");

  if (format === "csv") {
    const csv = buildCsv(
      ["Matière", "Élève", "Année scolaire", "Niveau", "Classe", "Moyenne matière", "Moyenne générale", "Niveau de risque"],
      matieres.flatMap((m) =>
        (studentsBySubject.get(m.code) ?? []).map((s) => [
          m.nom_fr,
          s.nom_complet ?? s.student_pseudo,
          s.academic_year,
          s.niveau,
          s.classe,
          s.moyenne_matiere.toFixed(2),
          s.moyenne_generale !== null ? s.moyenne_generale.toFixed(2) : "",
          label(s.niveau_risque),
        ])
      )
    );
    return new Response(csv, { headers: exportHeaders("text/csv; charset=utf-8", `${filenameBase}.csv`) });
  }

  const pdf = buildPdf(
    "Élèves à risque par matière",
    headerLine,
    matieres.map((m) => ({
      title: `${m.nom_fr} — ${m.n_a_risque}/${m.n_suivi} élève(s) sous 10/20 (${(100 * m.pct_a_risque).toFixed(1)}%)`,
      head: ["Élève", "Classe", "Moyenne matière", "Moyenne générale", "Niveau de risque"],
      body: (studentsBySubject.get(m.code) ?? []).map((s) => [
        s.nom_complet ?? s.student_pseudo,
        s.classe,
        `${s.moyenne_matiere.toFixed(2)}/20`,
        s.moyenne_generale !== null ? `${s.moyenne_generale.toFixed(2)}/20` : "—",
        label(s.niveau_risque),
      ]),
    }))
  );
  return new Response(pdf, { headers: exportHeaders("application/pdf", `${filenameBase}.pdf`) });
}
