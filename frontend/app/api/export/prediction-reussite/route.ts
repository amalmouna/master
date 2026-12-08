import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getAvailableAcademicYears,
  getDatasetIdsForYear,
  resolveSelectedAnnee,
  getStudentsJoined,
  applyStudentFilters,
  getPredictionsByStudent,
} from "@/lib/supabase/queries";
import { buildStudentReussite, VERDICT_LABEL, type VerdictReussite } from "@/lib/analytics/reussite";
import { buildCsv } from "@/lib/export/csv";
import { buildPdf } from "@/lib/export/pdf";
import { anneeForFilename, anneeForHeader } from "@/lib/export/filenames";
import { exportHeaders } from "@/lib/export/response";

export const dynamic = "force-dynamic";

/** Export "prédiction de réussite" pour le filtre courant de /reussite
 * (année, niveau, classe, verdict). Périmètre décidé par RLS. */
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
  const verdict = (url.searchParams.get("verdict") || undefined) as VerdictReussite | undefined;
  const anneeParam = url.searchParams.get("annee") || undefined;

  const anneesScolaires = await getAvailableAcademicYears();
  const selectedAnnee = resolveSelectedAnnee(anneeParam, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);

  const [students, predictions] = await Promise.all([
    getStudentsJoined(datasetIds),
    getPredictionsByStudent(datasetIds),
  ]);
  const rows = buildStudentReussite(applyStudentFilters(students, { niveau, classe }), predictions)
    .filter((r) => !verdict || r.verdict === verdict)
    .sort(
      (a, b) =>
        a.classe.localeCompare(b.classe) ||
        (a.p_reussite ?? 2) - (b.p_reussite ?? 2)
    );

  const headerLine = [anneeForHeader(selectedAnnee), niveau, classe, verdict ? VERDICT_LABEL[verdict] : undefined]
    .filter(Boolean)
    .join(" · ");
  const filenameBase = `prediction_reussite_${anneeForFilename(selectedAnnee)}`;
  const note = (v: number | null) => (v !== null ? v.toFixed(2) : "");
  const pct = (v: number | null) => (v !== null ? (v * 100).toFixed(0) : "");

  if (format === "csv") {
    const csv = buildCsv(
      [
        "Élève",
        "Année scolaire",
        "Niveau",
        "Classe",
        "Moyenne actuelle",
        "Moyenne prédite",
        "Probabilité de réussite (%)",
        "Prédiction",
        "Explication",
      ],
      rows.map((r) => [
        r.nom_complet ?? r.student_pseudo,
        r.academic_year,
        r.niveau,
        r.classe,
        note(r.moyenne_generale),
        note(r.moyenne_predite),
        pct(r.p_reussite),
        VERDICT_LABEL[r.verdict],
        r.explication ?? "",
      ])
    );
    return new Response(csv, { headers: exportHeaders("text/csv; charset=utf-8", `${filenameBase}.csv`) });
  }

  const byClasse = new Map<string, typeof rows>();
  for (const r of rows) (byClasse.get(r.classe) ?? byClasse.set(r.classe, []).get(r.classe)!).push(r);

  const pdf = buildPdf(
    "Prédiction de réussite",
    headerLine,
    [...byClasse.entries()].map(([c, list]) => {
      const avec = list.filter((r) => r.reussite_predite !== null);
      const ok = avec.filter((r) => r.reussite_predite).length;
      return {
        title: `${c} — réussite prédite : ${ok}/${avec.length}`,
        head: ["Élève", "Moyenne actuelle", "Moyenne prédite", "Prob. de réussite", "Prédiction"],
        body: list.map((r) => [
          r.nom_complet ?? r.student_pseudo,
          r.moyenne_generale !== null ? `${r.moyenne_generale.toFixed(2)}/20` : "—",
          r.moyenne_predite !== null ? `${r.moyenne_predite.toFixed(2)}/20` : "—",
          r.p_reussite !== null ? `${pct(r.p_reussite)}%` : "—",
          VERDICT_LABEL[r.verdict],
        ]),
      };
    })
  );
  return new Response(pdf, { headers: exportHeaders("application/pdf", `${filenameBase}.pdf`) });
}
