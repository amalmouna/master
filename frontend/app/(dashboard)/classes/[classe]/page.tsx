import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import {
  getAvailableAcademicYears,
  getDatasetIdsForYear,
  resolveSelectedAnnee,
  getClassCoverage,
  getClassRecommendations,
} from "@/lib/supabase/queries";
import { PrioriteBadge } from "@/components/ui/PrioriteBadge";
import { ExportLinks } from "@/components/export/ExportLinks";

export default async function ClasseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ classe: string }>;
  searchParams: Promise<{ annee?: string }>;
}) {
  const { classe: classeParam } = await params;
  const classe = decodeURIComponent(classeParam);
  const { annee } = await searchParams;
  const anneesScolaires = await getAvailableAcademicYears();

  if (anneesScolaires.length === 0) {
    return (
      <div className="p-8">
        <p className="text-sm text-muted-foreground">Aucun import chargé.</p>
      </div>
    );
  }

  const selectedAnnee = resolveSelectedAnnee(annee, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);
  const [{ eleves, matieres }, recommandations] = await Promise.all([
    getClassCoverage(datasetIds, classe),
    getClassRecommendations(datasetIds, classe),
  ]);
  const exportQuery = `annee=${encodeURIComponent(selectedAnnee)}&classe=${encodeURIComponent(classe)}`;

  return (
    <div className="p-8 max-w-5xl">
      <Link href="/classes" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
        <ArrowLeft size={14} /> Retour
      </Link>

      <div className="mt-3 flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">{classe}</h1>
        <span className="text-xs text-muted-foreground">
          Année {selectedAnnee} · {eleves.length} élève(s)
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Une cellule vide (—) signifie qu&apos;aucun fichier n&apos;a encore été importé pour cette
        matière et cet élève — un fichier Massar à la fois suffit (§10, import additif).
      </p>

      {eleves.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          Aucun élève trouvé pour cette classe et cette année.
        </p>
      ) : (
        <section className="mt-6 overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 font-medium sticky left-0 bg-surface">Élève</th>
                {matieres.map((m) => (
                  <th key={m.code} className="px-4 py-2 font-medium whitespace-nowrap">
                    {m.nom_fr}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {eleves.map((e) => (
                <tr key={e.student_id} className="border-t border-border">
                  <td className="px-4 py-2 font-medium sticky left-0 bg-surface">
                    {e.nom_complet ?? e.student_pseudo.slice(0, 8)}
                  </td>
                  {matieres.map((m) => {
                    const v = e.parMatiere[m.code];
                    return (
                      <td key={m.code} className="px-4 py-2 tabular-nums text-center">
                        {v !== null && v !== undefined ? (
                          v.toFixed(2)
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            Recommandations de la classe{" "}
            <span className="font-normal text-muted-foreground">({recommandations.length})</span>
          </h2>
          {recommandations.length > 0 && (
            <ExportLinks
              csvHref={`/api/export/recommandations-par-classe?format=csv&${exportQuery}`}
              pdfHref={`/api/export/recommandations-par-classe?format=pdf&${exportQuery}`}
            />
          )}
        </div>
        {recommandations.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Aucune recommandation pour cette classe et cette année.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Élève</th>
                  <th className="px-4 py-2 font-medium">Priorité</th>
                  <th className="px-4 py-2 font-medium">Justification</th>
                  <th className="px-4 py-2 font-medium">Action</th>
                  <th className="px-4 py-2 font-medium">Matières</th>
                </tr>
              </thead>
              <tbody>
                {recommandations.map((r, i) => (
                  <tr key={`${r.student_pseudo}-${i}`} className="border-t border-border align-top">
                    <td className="px-4 py-2 font-medium whitespace-nowrap">
                      <Link
                        href={`/eleves/${r.student_pseudo}?annee=${encodeURIComponent(r.academic_year)}`}
                        className="text-accent hover:underline"
                      >
                        {r.nom_complet ?? r.student_pseudo.slice(0, 8)}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <PrioriteBadge priorite={r.priorite} />
                    </td>
                    <td className="px-4 py-2">{r.justification}</td>
                    <td className="px-4 py-2 text-muted-foreground">{r.action}</td>
                    <td className="px-4 py-2 text-xs text-muted-foreground">
                      {r.matieres_concernees.join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
