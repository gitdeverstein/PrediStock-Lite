import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatDate } from "@/components/achat-vente/format";
import { reportStatus, REPORT_STATUS_TONE } from "@/components/reportStatus";

// Type Report
type Report = {
  id: string
  name: string
  type?: string
  description?: string
  format?: string
  size?: string
  created_at?: string
  status?: string
}

interface ReportsDetailsModalProps {
  report: Report;
  isOpen: boolean;
  onClose: () => void;
}

export function ReportsDetails({ report, isOpen, onClose }: ReportsDetailsModalProps) {
  const { t } = useTranslation();
  const status = reportStatus(report.status);
  const unknown = t("reportsPage.details.unknown");
  const facts = [
    { label: t("reportsPage.details.type"), value: report.type || unknown },
    { label: t("reportsPage.details.format"), value: report.format || unknown },
    { label: t("reportsPage.details.size"), value: report.size || unknown },
    {
      label: t("reportsPage.details.status"),
      value: <span className="ops-pill" data-tone={REPORT_STATUS_TONE[status]}>{status === "unknown" && report.status ? report.status : t(`reportsPage.status.${status}`)}</span>,
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-all">{report.name}</DialogTitle>
          <DialogDescription>
            {t("reportsPage.details.created")} {!report.created_at ? unknown : /^\d{4}-\d{2}-\d{2}/.test(report.created_at) ? formatDate(report.created_at) : report.created_at}
          </DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border text-sm">
          {facts.map(fact => (
            <div key={fact.label} className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className="min-w-0 text-right font-medium">{fact.value}</dd>
            </div>
          ))}
        </dl>
        <DialogFooter>
          <Button variant="outlined" onClick={onClose}>{t("reportsPage.details.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
