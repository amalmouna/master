import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getAvailableAcademicYears,
  getDatasetIdsForYear,
  resolveSelectedAnnee,
  getStudentsJoined,
  applyStudentFilters,
  getPredictionsByStudent,
  getSubjectGrades,
} from "@/lib/supabase/queries";
import { buildStudentReussite } from "@/lib/analytics/reussite";
import { computeOrientation, isNiveauTroisieme, FILIERE_LABEL, type Filiere } from "@/lib/analytics/orientation";
import { buildCsv } from "@/lib/export/csv";
import { buildPdf } from "@/lib/export/pdf";
import { anneeForFilename, anneeForHeader } from "@/lib/export/filenames";
import { exportHeaders } from "@/lib/export/response";

export const dynamic = "force-dynamic";

/** Export "orientation 3APIC" pour le filtre courant de /orientation
 * (année, classe, filière). Périmètre décidé par RLS. */
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response("Non authentifié.", { status: 401 });

  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const classe = url.searchParams.get("classe") || undefined;
  const filiere = (url.searchParams.get("filiere") || undefined) as Filiere | undefined;
  const anneeParam = url.searchParams.get("annee") || undefined;

  const anneesScolaires = await getAvailableAcademicYears();
  const selectedAnnee = resolveSelectedAnnee(anneeParam, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);

  const [students, predictions, { subjects, grades }] = await Promise.all([
    getStudentsJoined(datasetIds),
    getPredictionsByStudent(datasetIds),
    getSubjectGrades(datasetIds),
  ]);
  const scoped = applyStudentFilters(
    students.filter((s) => isNiveauTroisieme(s.niveau)),
    { classe }
  );
  const { eligibles } = computeOrientation(buildStudentReussite(scoped, predictions), grades, subjects);
  const rows = eligibles.filter((r) => !filiere || r.filiere === filiere);

  const headerLine = [anneeForHeader(selectedAnnee), classe, filiere ? FILIERE_LABEL[filiere] : undefined]
    .filter(Boolean)
    .join(" · ");
  const filenameBase = `orientation_3apic_${anneeForFilename(selectedAnnee)}`;
  const note = (v: number | null) => (v !== null ? v.toFixed(2) : "");

  if (format === "csv") {
    const csv = buildCsv(
      [
        "Élève",
        "Année scolaire",
        "Classe",
        "Moyenne générale",
        "Moyenne sciences",
        "Moyenne maths",
        "Moyenne lettres",
        "Écart sciences - lettres",
        "Probabilité de réussite (%)",
        "Filière suggérée",
        "Justification",
      ],
      rows.map((r) => [
        r.nom_complet ?? r.student_pseudo,
        r.academic_year,
        r.classe,
        note(r.moyenne_generale),
        note(r.moyenne_sciences),
        note(r.moyenne_maths),
        note(r.moyenne_lettres),
        note(r.ecart),
        r.p_reussite !== null ? (r.p_reussite * 100).toFixed(0) : "",
        FILIERE_LABEL[r.filiere],
        r.justification,
      ])
    );
    return new Response(csv, { headers: exportHeaders("text/csv; charset=utf-8", `${filenameBase}.csv`) });
  }

  const byFiliere = new Map<Filiere, typeof rows>();
  for (const r of rows) (byFiliere.get(r.filiere) ?? byFiliere.set(r.filiere, []).get(r.filiere)!).push(r);

  const pdf = buildPdf(
    "Orientation des élèves de 3e année (aide à la décision)",
    headerLine,
    [...byFiliere.entries()].map(([f, list]) => ({
      title: `${FILIERE_LABEL[f]} — ${list.length} élève(s)`,
      head: ["Élève", "Classe", "Moy. générale", "Sciences", "Maths", "Lettres", "Justification"],
      body: list.map((r) => [
        r.nom_complet ?? r.student_pseudo,
        r.classe,
        note(r.moyenne_generale) || "—",
        note(r.moyenne_sciences) || "—",
        note(r.moyenne_maths) || "—",
        note(r.moyenne_lettres) || "—",
        r.justification,
      ]),
    }))
  );
  return new Response(pdf, { headers: exportHeaders("application/pdf", `${filenameBase}.pdf`) });
}
