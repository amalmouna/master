import Link from "next/link";
import { FilterBar } from "@/components/filters/FilterBar";
import { ParamSelect } from "@/components/filters/ParamSelect";
import { ExportLinks } from "@/components/export/ExportLinks";
import {
  getAvailableAcademicYears,
  getDatasetIdsForYear,
  resolveSelectedAnnee,
  getStudentsJoined,
  getFilterOptions,
  applyStudentFilters,
  getSubjectGrades,
} from "@/lib/supabase/queries";
import { computeSubjectRisk } from "@/lib/analytics/risque-matiere";
import { SEUIL_CRITIQUE, SEUIL_PASSAGE, formatNote, formatPct } from "@/lib/analytics/seuils";

function RiskBar({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 rounded-full bg-border">
        <div className="h-1.5 rounded-full bg-danger" style={{ width: `${Math.min(pct * 100, 100)}%` }} />
      </div>
      <span className="tabular-nums">{formatPct(pct, 1)}</span>
    </div>
  );
}

export default async function RisqueMatieresPage({
  searchParams,
}: {
  searchParams: Promise<{ niveau?: string; classe?: string; annee?: string; matiere?: string }>;
}) {
  const { niveau, classe, annee, matiere } = await searchParams;
  const anneesScolaires = await getAvailableAcademicYears();

  if (anneesScolaires.length === 0) {
    return (
      <div className="p-8">
        <h1 className="text-lg font-semibold">Élèves à risque par matière</h1>
        <p className="mt-2 text-sm text-muted-foreground">Aucun import chargé.</p>
      </div>
    );
  }

  const selectedAnnee = resolveSelectedAnnee(annee, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);
  const [students, { subjects, grades }] = await Promise.all([
    getStudentsJoined(datasetIds),
    getSubjectGrades(datasetIds),
  ]);
  const options = getFilterOptions(students);
  const scoped = applyStudentFilters(students, { niveau, classe });
  const { summaries, studentsBySubject, classesBySubject } = computeSubjectRisk(scoped, grades, subjects);

  // Par défaut : la matière la plus touchée du périmètre.
  const selected = summaries.find((s) => s.code === matiere) ?? summaries[0];
  const selectedStudents = selected ? (studentsBySubject.get(selected.code) ?? []) : [];
  const selectedClasses = selected ? (classesBySubject.get(selected.code) ?? []) : [];

  const exportQuery = [
    `annee=${encodeURIComponent(selectedAnnee)}`,
    niveau ? `niveau=${encodeURIComponent(niveau)}` : "",
    classe ? `classe=${encodeURIComponent(classe)}` : "",
    selected ? `matiere=${encodeURIComponent(selected.code)}` : "",
  ]
    .filter(Boolean)
    .join("&");

  return (
    <div className="p-8 max-w-6xl">
      <h1 className="text-lg font-semibold">Élèves à risque par matière</h1>
      <p className="mt-1 text-xs text-muted-foreground">
        Un élève est à risque dans une matière si sa moyenne y est sous {SEUIL_PASSAGE}/20 (critique sous{" "}
        {SEUIL_CRITIQUE}/20). Seules les matières réellement suivies sont comptées.
      </p>

      <div className="mt-4">
        <FilterBar
          niveaux={options.niveaux}
          classesByNiveau={options.classesByNiveau}
          profils={options.profils}
          anneesScolaires={anneesScolaires}
          selectedAnnee={selectedAnnee}
          enabled={{ annee: true, niveau: true, classe: true, profil: false }}
        />
      </div>

      <section className="mt-6 rounded-lg border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Vue par matière</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 font-medium">Matière</th>
              <th className="px-4 py-2 font-medium">Élèves suivis</th>
              <th className="px-4 py-2 font-medium">Moyenne</th>
              <th className="px-4 py-2 font-medium">À risque (&lt;{SEUIL_PASSAGE})</th>
              <th className="px-4 py-2 font-medium">Critiques (&lt;{SEUIL_CRITIQUE})</th>
              <th className="px-4 py-2 font-medium">Taux</th>
            </tr>
          </thead>
          <tbody>
            {summaries.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                  Aucune note dans ce périmètre.
                </td>
              </tr>
            )}
            {summaries.map((s) => {
              const params = new URLSearchParams({ annee: selectedAnnee, matiere: s.code });
              if (niveau) params.set("niveau", niveau);
              if (classe) params.set("classe", classe);
              return (
                <tr
                  key={s.code}
                  className={`border-t border-border ${s.code === selected?.code ? "bg-accent/5" : "hover:bg-background"}`}
                >
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/risque-matieres?${params.toString()}`} className="text-accent hover:underline">
                      {s.nom_fr}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{s.n_suivi}</td>
                  <td className="px-4 py-2 tabular-nums text-muted-foreground">{formatNote(s.moyenne)}</td>
                  <td className="px-4 py-2 tabular-nums">{s.n_a_risque}</td>
                  <td className="px-4 py-2 tabular-nums text-danger">{s.n_critique}</td>
                  <td className="px-4 py-2">
                    <RiskBar pct={s.pct_a_risque} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {selected && (
        <>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold">Détail :</h2>
              <ParamSelect
                param="matiere"
                value={selected.code}
                options={summaries.map((s) => ({ value: s.code, label: s.nom_fr }))}
              />
              <span className="text-xs text-muted-foreground">
                {selectedStudents.length} élève(s) à risque sur {selected.n_suivi} suivi(s)
              </span>
            </div>
            <ExportLinks
              csvHref={`/api/export/risque-par-matiere?format=csv&${exportQuery}`}
              pdfHref={`/api/export/risque-par-matiere?format=pdf&${exportQuery}`}
            />
          </div>

          <div className="mt-3 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <section className="rounded-lg border border-border bg-surface lg:col-span-1">
              <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">Par classe</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Classe</th>
                    <th className="px-4 py-2 font-medium">À risque</th>
                    <th className="px-4 py-2 font-medium">Taux</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedClasses.map((c) => (
                    <tr key={c.classe} className="border-t border-border">
                      <td className="px-4 py-2 font-medium">{c.classe}</td>
                      <td className="px-4 py-2 tabular-nums text-muted-foreground">
                        {c.n_a_risque}/{c.n_suivi}
                      </td>
                      <td className="px-4 py-2">
                        <RiskBar pct={c.pct_a_risque} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="rounded-lg border border-border bg-surface lg:col-span-2">
              <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
                Élèves à risque en {selected.nom_fr}
              </h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Élève</th>
                    <th className="px-4 py-2 font-medium">Classe</th>
                    <th className="px-4 py-2 font-medium">Moy. matière</th>
                    <th className="px-4 py-2 font-medium">Moy. générale</th>
                    <th className="px-4 py-2 font-medium">Niveau</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedStudents.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                        Aucun élève sous {SEUIL_PASSAGE}/20 dans cette matière.
                      </td>
                    </tr>
                  )}
                  {selectedStudents.map((s) => (
                    <tr key={s.id} className="border-t border-border hover:bg-background">
                      <td className="px-4 py-2">
                        <Link
                          href={`/eleves/${s.student_pseudo}?annee=${encodeURIComponent(s.academic_year)}`}
                          className="font-medium text-accent hover:underline"
                        >
                          {s.nom_complet ?? s.student_pseudo.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="px-4 py-2 text-muted-foreground">{s.classe}</td>
                      <td className="px-4 py-2 tabular-nums font-medium">{formatNote(s.moyenne_matiere)}</td>
                      <td className="px-4 py-2 tabular-nums text-muted-foreground">
                        {formatNote(s.moyenne_generale)}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${
                            s.niveau_risque === "critique" ? "bg-danger-bg text-danger" : "bg-warning-bg text-warning"
                          }`}
                        >
                          {s.niveau_risque === "critique" ? "Critique" : "À risque"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
