import Link from "next/link";
import { Users, GraduationCap, AlertTriangle, TrendingUp } from "lucide-react";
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
} from "@/lib/supabase/queries";
import {
  buildStudentReussite,
  groupReussiteByClasse,
  VERDICT_LABEL,
  type VerdictReussite,
} from "@/lib/analytics/reussite";
import { SEUIL_REUSSITE_PROBABLE, formatNote, formatPct, moyenne } from "@/lib/analytics/seuils";

const VERDICT_STYLE: Record<VerdictReussite, string> = {
  reussite_probable: "bg-success-bg text-success",
  reussite_fragile: "bg-warning-bg text-warning",
  echec_probable: "bg-danger-bg text-danger",
  sans_prediction: "bg-background text-muted-foreground border border-border",
};

const VERDICTS: VerdictReussite[] = ["reussite_probable", "reussite_fragile", "echec_probable", "sans_prediction"];

export default async function ReussitePage({
  searchParams,
}: {
  searchParams: Promise<{ niveau?: string; classe?: string; annee?: string; verdict?: string }>;
}) {
  const { niveau, classe, annee, verdict } = await searchParams;
  const anneesScolaires = await getAvailableAcademicYears();

  if (anneesScolaires.length === 0) {
    return (
      <div className="p-8">
        <h1 className="text-lg font-semibold">Prédiction de réussite</h1>
        <p className="mt-2 text-sm text-muted-foreground">Aucun import chargé.</p>
      </div>
    );
  }

  const selectedAnnee = resolveSelectedAnnee(annee, anneesScolaires);
  const datasetIds = await getDatasetIdsForYear(selectedAnnee);
  const [students, predictions] = await Promise.all([
    getStudentsJoined(datasetIds),
    getPredictionsByStudent(datasetIds),
  ]);
  const options = getFilterOptions(students);
  const rows = buildStudentReussite(applyStudentFilters(students, { niveau, classe }), predictions);
  const parClasse = groupReussiteByClasse(rows);

  const withPred = rows.filter((r) => r.reussite_predite !== null);
  const nReussite = withPred.filter((r) => r.reussite_predite).length;
  const moyennePredite = moyenne(rows.map((r) => r.moyenne_predite));
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, rows.filter((r) => r.verdict === v).length])) as Record<
    VerdictReussite,
    number
  >;

  const selectedVerdict = VERDICTS.includes(verdict as VerdictReussite) ? (verdict as VerdictReussite) : undefined;
  const list = rows
    .filter((r) => !selectedVerdict || r.verdict === selectedVerdict)
    .sort(
      (a, b) =>
        (a.p_reussite ?? 2) - (b.p_reussite ?? 2) ||
        (a.nom_complet ?? a.student_pseudo).localeCompare(b.nom_complet ?? b.student_pseudo)
    );

  const exportQuery = [
    `annee=${encodeURIComponent(selectedAnnee)}`,
    niveau ? `niveau=${encodeURIComponent(niveau)}` : "",
    classe ? `classe=${encodeURIComponent(classe)}` : "",
    selectedVerdict ? `verdict=${selectedVerdict}` : "",
  ]
    .filter(Boolean)
    .join("&");

  return (
    <div className="p-8 max-w-6xl">
      <h1 className="text-lg font-semibold">Prédiction de réussite</h1>
      <p className="mt-1 text-xs text-muted-foreground">
        Probabilité de réussite = 1 − probabilité de risque du modèle retenu (régression logistique sur les
        composantes précoces, sans fuite). Réussite « probable » au-delà de {formatPct(SEUIL_REUSSITE_PROBABLE)},
        « fragile » entre 50% et {formatPct(SEUIL_REUSSITE_PROBABLE)}. Aide à la décision, pas un verdict.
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

      <div className="mt-6 grid grid-cols-4 gap-4">
        <StatCard
          icon={Users}
          label="Élèves avec prédiction"
          value={String(withPred.length)}
          sublabel={`sur ${rows.length} dans le périmètre`}
        />
        <StatCard
          icon={GraduationCap}
          label="Réussite prédite"
          value={withPred.length > 0 ? formatPct(nReussite / withPred.length, 1) : "—"}
          sublabel={`${nReussite} élève(s) · dont ${counts.reussite_fragile} fragile(s)`}
        />
        <StatCard
          icon={AlertTriangle}
          label="Risque d'échec"
          value={String(counts.echec_probable)}
          sublabel="élève(s) à accompagner"
          tone="danger"
        />
        <StatCard icon={TrendingUp} label="Moyenne prédite" value={formatNote(moyennePredite)} />
      </div>

      <section className="mt-6 rounded-lg border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Par classe</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 font-medium">Classe</th>
              <th className="px-4 py-2 font-medium">Élèves</th>
              <th className="px-4 py-2 font-medium">Réussite prédite</th>
              <th className="px-4 py-2 font-medium">Réussite observée</th>
            </tr>
          </thead>
          <tbody>
            {parClasse.map((c) => (
              <tr key={c.classe} className="border-t border-border">
                <td className="px-4 py-2 font-medium">{c.classe}</td>
                <td className="px-4 py-2 text-muted-foreground">{c.n}</td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-16 rounded-full bg-border">
                      <div
                        className="h-1.5 rounded-full bg-success"
                        style={{ width: `${Math.min((c.pct_reussite_predite ?? 0) * 100, 100)}%` }}
                      />
                    </div>
                    <span className="tabular-nums">
                      {formatPct(c.pct_reussite_predite, 1)}{" "}
                      <span className="text-xs text-muted-foreground">
                        ({c.n_reussite_predite}/{c.n_avec_prediction})
                      </span>
                    </span>
                  </div>
                </td>
                <td className="px-4 py-2 tabular-nums text-muted-foreground">
                  {formatPct(c.pct_reussite_observee, 1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold">Élèves</h2>
          <ParamSelect
            param="verdict"
            value={selectedVerdict ?? ""}
            allLabel={`Tous (${rows.length})`}
            options={VERDICTS.map((v) => ({ value: v, label: `${VERDICT_LABEL[v]} (${counts[v]})` }))}
          />
        </div>
        <ExportLinks
          csvHref={`/api/export/prediction-reussite?format=csv&${exportQuery}`}
          pdfHref={`/api/export/prediction-reussite?format=pdf&${exportQuery}`}
        />
      </div>

      <section className="mt-3 rounded-lg border border-border bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 font-medium">Élève</th>
              <th className="px-4 py-2 font-medium">Classe</th>
              <th className="px-4 py-2 font-medium">Moy. actuelle</th>
              <th className="px-4 py-2 font-medium">Moy. prédite</th>
              <th className="px-4 py-2 font-medium">Prob. de réussite</th>
              <th className="px-4 py-2 font-medium">Prédiction</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                  Aucun élève dans ce périmètre.
                </td>
              </tr>
            )}
            {list.map((r) => (
              <tr key={r.id} className="border-t border-border hover:bg-background" title={r.explication ?? undefined}>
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
                <td className="px-4 py-2 tabular-nums">{formatNote(r.moyenne_predite)}</td>
                <td className="px-4 py-2 tabular-nums">{formatPct(r.p_reussite)}</td>
                <td className="px-4 py-2">
                  <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${VERDICT_STYLE[r.verdict]}`}>
                    {VERDICT_LABEL[r.verdict]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
