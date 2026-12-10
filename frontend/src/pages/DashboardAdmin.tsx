import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Activity, Clock, Download, RefreshCw, Users } from "lucide-react";
import "@/operations.css";
import API from '@/lib/api-client';
import { Button } from "@/components/ui/button";
import { SearchBar } from "@/components/ui/search-bar";
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI";
import { formatDateTime } from "@/components/achat-vente/format";
import { exportToCSV } from "@/utils/csvUtils";

const PAGE_SIZE = 25;
const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap";
const TD = "px-3 py-3 align-top";

interface ActivityItem {
  id: number;
  action: string;
  details: string;
  date: string;
  /** Auteur de l'action (nom complet ou e-mail), null si l'utilisateur a été supprimé. */
  utilisateur: string | null;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Date absolue lisible dans un tableur : AAAA-MM-JJ HH:MM (heure locale). */
function formatExportDate(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Télécharge les activités données en CSV (séparateur « ; », colonnes Date, Action, Détails, Auteur). */
function exportActivities(items: ActivityItem[], scope: 'journal' | 'selection', t: TFunction) {
  if (items.length === 0) return;
  const now = new Date();
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const rows = items.map(item => ({
    date: formatExportDate(item.date),
    action: item.action,
    details: item.details,
    utilisateur: item.utilisateur ?? t("activityPage.deletedUser"),
  }));
  exportToCSV(
    rows,
    `${scope === 'journal' ? 'journal_activites' : 'activites_filtrees'}_${stamp}.csv`,
    [t("activityPage.csv.date"), t("activityPage.csv.action"), t("activityPage.csv.details"), t("activityPage.csv.author")],
    ['date', 'action', 'details', 'utilisateur'],
  );
}

function relativeTime(dateString: string, t: TFunction): string {
  const diffMs = Date.now() - new Date(dateString).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return t("activityPage.relative.now");
  if (diffMins < 60) return t("activityPage.relative.minutes", { count: diffMins });
  if (diffHours < 24) return t("activityPage.relative.hours", { count: diffHours });
  return t("activityPage.relative.days", { count: diffDays });
}

const ActivityMonitor = () => {
  const { t } = useTranslation();
  const [activite, setActivite] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const fetchActivite = async () => {
      try {
        // Réponse `{success, data}` déjà déballée par l'intercepteur : `data` est la liste, la plus récente d'abord.
        const response = await API.get<ActivityItem[]>('notifications/activites/');
        if (!active) return;
        setActivite(Array.isArray(response.data) ? response.data : []);
        setError(false);
      } catch (err) {
        if (active) setError(true);
        console.error(err);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchActivite();
    return () => { active = false; };
  }, [attempt]);

  const reload = () => { setLoading(true); setAttempt(n => n + 1); };

  const searchLower = searchTerm.toLowerCase();
  const filteredActivite = activite.filter(
    item => item.action.toLowerCase().includes(searchLower) ||
      item.details.toLowerCase().includes(searchLower) ||
      (item.utilisateur ?? '').toLowerCase().includes(searchLower)
  );
  const totalPages = Math.ceil(filteredActivite.length / PAGE_SIZE);
  const page = Math.min(currentPage, Math.max(totalPages, 1));
  const paginated = filteredActivite.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const today = new Date().setHours(0, 0, 0, 0);
  const todayCount = filteredActivite.filter(a => new Date(a.date).setHours(0, 0, 0, 0) === today).length;
  const actorCount = new Set(activite.map(a => a.utilisateur).filter(Boolean)).size;

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading
        title={t("activityPage.title")}
        description={t("activityPage.description")}
        actions={<>
          <Button variant="outlined" onClick={reload} disabled={loading}>
            <RefreshCw aria-hidden="true" />{t("activityPage.refresh")}
          </Button>
          <Button disabled={activite.length === 0} onClick={() => exportActivities(activite, 'journal', t)}>
            <Download aria-hidden="true" />{t("activityPage.exportAll")}
          </Button>
        </>}
      />

      {loading ? (
        <p role="status" className="ops-surface p-6 text-sm text-muted-foreground">{t("activityPage.loading")}</p>
      ) : error ? (
        <section role="alert" className="ops-surface space-y-3 p-6">
          <h2 className="ops-section-title">{t("activityPage.error.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("activityPage.error.text")}</p>
          <Button variant="outlined" onClick={reload}>
            <RefreshCw aria-hidden="true" />{t("activityPage.error.retry")}
          </Button>
        </section>
      ) : (
        <>
          <div className="ops-grid" role="group" aria-label={t("activityPage.metrics.label")}>
            <OperationsMetric label={t("activityPage.metrics.total")} value={activite.length} icon={<Activity />} />
            <OperationsMetric label={t("activityPage.metrics.today")} value={todayCount}
              note={searchTerm ? t("activityPage.metrics.todayNote") : undefined} icon={<Clock />} />
            <OperationsMetric label={t("activityPage.metrics.actors")} value={actorCount} icon={<Users />} />
          </div>

          <section aria-labelledby="activity-journal" className="ops-surface">
            <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <h2 id="activity-journal" className="ops-section-title">{t("activityPage.journal")}</h2>
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {t("activityPage.found", { count: filteredActivite.length })}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <SearchBar label={t("activityPage.search")} placeholder={t("activityPage.searchPlaceholder")} value={searchTerm}
                  onValueChange={value => { setSearchTerm(value); setCurrentPage(1); }} className="w-full sm:w-72" />
                <Button
                  variant="outlined"
                  disabled={filteredActivite.length === 0}
                  onClick={() => exportActivities(filteredActivite, 'selection', t)}
                  aria-label={t("activityPage.exportFilteredLabel")}
                  title={t("activityPage.exportFilteredLabel")}
                >
                  <Download aria-hidden="true" />{t("activityPage.exportFiltered")}
                </Button>
              </div>
            </div>

            {filteredActivite.length === 0 ? (
              <p className="border-t border-border p-6 text-center text-sm text-muted-foreground">{t("activityPage.empty")}</p>
            ) : (
              <>
                <div className="ops-ledger-scroller">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t("activityPage.table")}</caption>
                    <thead className="bg-(--md-surface-container-low)">
                      <tr>
                        <th scope="col" className={TH}>{t("activityPage.columns.action")}</th>
                        <th scope="col" className={TH}>{t("activityPage.columns.details")}</th>
                        <th scope="col" className={TH}>{t("activityPage.columns.author")}</th>
                        <th scope="col" className={TH}>{t("activityPage.columns.date")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginated.map(activity => (
                        <tr key={activity.id} className="border-t border-border">
                          <td className={`${TD} whitespace-nowrap font-medium`}>{activity.action}</td>
                          <td className={`${TD} min-w-64 text-muted-foreground`}>{activity.details}</td>
                          <td className={`${TD} whitespace-nowrap`}>
                            {activity.utilisateur ?? <span className="text-muted-foreground">{t("activityPage.deletedUser")}</span>}
                          </td>
                          <td className={`${TD} whitespace-nowrap`}>
                            <time dateTime={activity.date}>{relativeTime(activity.date, t)}</time>
                            <span className="block text-xs text-muted-foreground">{formatDateTime(activity.date)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 pb-4">
                  <PageControls page={page} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
                    summary={<Trans i18nKey="ledger.summary" count={filteredActivite.length}
                      values={{ page, total: Math.max(totalPages, 1), count: filteredActivite.length }}
                      components={{ strong: <span className="font-medium text-foreground" /> }} />} />
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default ActivityMonitor;
