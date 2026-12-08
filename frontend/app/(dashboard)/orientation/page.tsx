import Link from "next/link";
import { FlaskConical, BookOpen, Scale, HelpCircle, UserX } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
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
  getPredictionsByStudent,
  getSubjectGrades,
} from "@/lib/supabase/queries";
import { buildStudentReussite, VERDICT_LABEL } from "@/lib/analytics/reussite";
import {
  computeOrientation,
  countByFiliere,
  isNiveauTroisieme,
  FILIERE_LABEL,
  type Filiere,
} from "@/lib/analytics/orientation";
import { ECART_ORIENTATION, formatNote, formatPct } from "@/lib/analytics/seuils";

const FILIERE_STYLE: Record<Filiere, string> = {
  sciences: "bg-accent/10 text-accent",
  lettres: "bg-success-bg text-success",
  equilibre: "bg-warning-bg text-warning",
  a_discuter: "bg-danger-bg text-danger",
  donnees_insuffisantes: "bg-background text-muted-foreground border border-border",
};

const FILIERES: Filiere[] = ["sciences", "lettres", "equilibre", "a_discuter", "donnees_insuffisantes"];

export default async function OrientationPage({
  searchParams,
}: {
  searchParams: Promise<{ classe?: string; annee?: string; filiere?: string }>;
}) {
  const { classe, annee, filiere } = await searchParams;
  const anneesScolaires = await getAvailableAcademicYears();

  if (anneesScolaires.length === 0) {
    return (
      <div className="p-8">
        <h1 className="text-lg font-semibold">Orientation 3APIC</h1>
        <p className="mt-2 text-sm text-muted-foreground">Aucun import chargé.</p>
      </div>
    );
  }

  const selectedAnnee = resolveSelectedAnnee(annee, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);
  const [students, predictions, { subjects, grades }] = await Promise.all([
    getStudentsJoined(datasetIds),
    getPredictionsByStudent(datasetIds),
    getSubjectGrades(datasetIds),
  ]);

  const troisieme = students.filter((s) => isNiveauTroisieme(s.niveau));
  const options = getFilterOptions(students);
  const classes3 = [...new Set(troisieme.map((s) => s.classe))].sort();
  const scoped = applyStudentFilters(troisieme, { classe });
  const { eligibles, nonEligibles } = computeOrientation(buildStudentReussite(scoped, predictions), grades, subjects);
  const counts = countByFiliere(eligibles);

  const selectedFiliere = FILIERES.includes(filiere as Filiere) ? (filiere as Filiere) : undefined;
  const list = eligibles.filter((r) => !selectedFiliere || r.filiere === selectedFiliere);

  // Répartition par classe (élèves éligibles uniquement).
  const parClasse = new Map<string, Record<Filiere, number> & { non_eligibles: number }>();
  const empty = () => ({ ...countByFiliere([]), non_eligibles: 0 });
  for (const r of eligibles) (parClasse.get(r.classe) ?? parClasse.set(r.classe, empty()).get(r.classe)!)[r.filiere] += 1;
  for (const r of nonEligibles) (parClasse.get(r.classe) ?? parClasse.set(r.classe, empty()).get(r.classe)!).non_eligibles += 1;

  const exportQuery = [
    `annee=${encodeURIComponent(selectedAnnee)}`,
    classe ? `classe=${encodeURIComponent(classe)}` : "",
    selectedFiliere ? `filiere=${selectedFiliere}` : "",
  ]
    .filter(Boolean)
    .join("&");

  return (
    <div className="p-8 max-w-6xl">
      <h1 className="text-lg font-semibold">Orientation des élèves de 3e année (3APIC)</h1>
      <p className="mt-1 text-xs text-muted-foreground">
        Pour les élèves de 3e année dont la réussite est prédite, filière suggérée en comparant la moyenne
        scientifique (Maths, PC, SVT) à la moyenne lettres (langues + histoire-géographie). Écart d&apos;au moins{" "}
        {ECART_ORIENTATION} point et domaine dominant ≥ 10/20 → Sciences ou Lettres ; écart plus faible → profil
        équilibré. Aide à la décision du conseil de classe : le projet de l&apos;élève reste déterminant.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <FilterBar
          niveaux={options.niveaux}
          classesByNiveau={options.classesByNiveau}
          profils={options.profils}
          anneesScolaires={anneesScolaires}
          selectedAnnee={selectedAnnee}
          enabled={{ annee: true }}
        />
        <ParamSelect
          param="classe"
          value={classe ?? ""}
          allLabel="Toutes les classes de 3e"
          options={classes3.map((c) => ({ value: c, label: c }))}
        />
      </div>

      {troisieme.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Aucun élève de 3e année pour cette année scolaire.</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-5 gap-4">
            <StatCard
              icon={FlaskConical}
              label="Sciences"
              value={String(counts.sciences)}
              sublabel={eligibles.length > 0 ? formatPct(counts.sciences / eligibles.length) : undefined}
            />
            <StatCard
              icon={BookOpen}
              label="Lettres"
              value={String(counts.lettres)}
              sublabel={eligibles.length > 0 ? formatPct(counts.lettres / eligibles.length) : undefined}
            />
            <StatCard icon={Scale} label="Profil équilibré" value={String(counts.equilibre)} sublabel="les deux possibles" />
            <StatCard
              icon={HelpCircle}
              label="À discuter"
              value={String(counts.a_discuter + counts.donnees_insuffisantes)}
              sublabel={`dont ${counts.donnees_insuffisantes} sans données suffisantes`}
            />
            <StatCard
              icon={UserX}
              label="Réussite non prédite"
              value={String(nonEligibles.length)}
              sublabel="pas d'orientation proposée"
              tone="danger"
            />
          </div>

          <section className="mt-6 rounded-lg border border-border bg-surface">
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Répartition par classe</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Classe</th>
                  <th className="px-4 py-2 font-medium">Sciences</th>
                  <th className="px-4 py-2 font-medium">Lettres</th>
                  <th className="px-4 py-2 font-medium">Équilibré</th>
                  <th className="px-4 py-2 font-medium">À discuter</th>
                  <th className="px-4 py-2 font-medium">Réussite non prédite</th>
                </tr>
              </thead>
              <tbody>
                {[...parClasse.entries()]
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([c, n]) => (
                    <tr key={c} className="border-t border-border tabular-nums">
                      <td className="px-4 py-2 font-medium">{c}</td>
                      <td className="px-4 py-2">{n.sciences}</td>
                      <td className="px-4 py-2">{n.lettres}</td>
                      <td className="px-4 py-2">{n.equilibre}</td>
                      <td className="px-4 py-2">{n.a_discuter + n.donnees_insuffisantes}</td>
                      <td className="px-4 py-2 text-muted-foreground">{n.non_eligibles}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold">Élèves éligibles</h2>
              <ParamSelect
                param="filiere"
                value={selectedFiliere ?? ""}
                allLabel={`Toutes les filières (${eligibles.length})`}
                options={FILIERES.map((f) => ({ value: f, label: `${FILIERE_LABEL[f]} (${counts[f]})` }))}
              />
            </div>
            <ExportLinks
              csvHref={`/api/export/orientation?format=csv&${exportQuery}`}
              pdfHref={`/api/export/orientation?format=pdf&${exportQuery}`}
            />
          </div>

          <section className="mt-3 rounded-lg border border-border bg-surface">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Élève</th>
                  <th className="px-4 py-2 font-medium">Classe</th>
                  <th className="px-4 py-2 font-medium">Moy. générale</th>
                  <th className="px-4 py-2 font-medium">Sciences</th>
                  <th className="px-4 py-2 font-medium">Maths</th>
                  <th className="px-4 py-2 font-medium">Lettres</th>
                  <th className="px-4 py-2 font-medium">Prob. réussite</th>
                  <th className="px-4 py-2 font-medium">Filière suggérée</th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-muted-foreground">
                      Aucun élève dans ce périmètre.
                    </td>
                  </tr>
                )}
                {list.map((r) => (
                  <tr key={r.id} className="border-t border-border hover:bg-background" title={r.justification}>
                    <td className="px-4 py-2">
                      <Link
                        href={`/eleves/${r.student_pseudo}?annee=${encodeURIComponent(r.academic_year)}`}
                        className="font-medium text-accent hover:underline"
                      >
                        {r.nom_complet ?? r.student_pseudo.slice(0, 8)}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">{r.classe}</td>
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">{formatNote(r.moyenne_generale)}</td>
                    <td className="px-4 py-2 tabular-nums">{formatNote(r.moyenne_sciences)}</td>
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">{formatNote(r.moyenne_maths)}</td>
                    <td className="px-4 py-2 tabular-nums">{formatNote(r.moyenne_lettres)}</td>
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">
                      {r.p_reussite !== null ? formatPct(r.p_reussite) : "observée"}
                    </td>
                    <td className="px-4 py-2">
                      <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${FILIERE_STYLE[r.filiere]}`}>
                        {FILIERE_LABEL[r.filiere]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="mt-2 text-xs text-muted-foreground">
            Survolez une ligne pour voir la justification. Les {nonEligibles.length} élève(s) dont la réussite n&apos;est
            pas prédite ({VERDICT_LABEL.echec_probable.toLowerCase()}) sont à suivre via la page « Prédiction de
            réussite ».
          </p>
        </>
      )}
    </div>
  );
}
