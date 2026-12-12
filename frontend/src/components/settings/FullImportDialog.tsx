import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Download, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { FullImport, ImportView } from "@/hooks/useFullImport"
import {
  CONFIRMATION_WORD, countKey, countRows, groupIssues, importErrorKey, totalCount,
  type Counts, type ImportIssue, type ImportJob, type ImportPreview,
} from "@/lib/full-import"
import { skippedCsv } from "@/services/fullImportService"
import { reportFilename } from "@/lib/filenames"

interface Props {
  flow: FullImport
  /** Ouvre le sélecteur de fichier. */
  pickFile: () => void
  /** Élément à refocaliser à la fermeture (la boîte n'a pas de déclencheur Radix). */
  returnFocusTo: () => HTMLElement | null
}

/**
 * Boîtes de dialogue de l'import complet, une par étape. L'action sans risque porte `data-autofocus` ;
 * Échap y équivaut, sauf pendant l'écriture où rien ne ferme la boîte.
 */
export function FullImportDialog({ flow, pickFile, returnFocusTo }: Props) {
  const content = useRef<HTMLDivElement>(null)
  const { view } = flow
  const focusSafeAction = () => {
    const root = content.current
    const target = root?.querySelector<HTMLElement>("[data-autofocus]") ?? root
    target?.focus()
  }
  // À chaque changement d'étape : l'élément qui avait le focus a disparu.
  useEffect(focusSafeAction, [view.name])

  const escape = () => {
    if (view.name === "analyzing" || view.name === "choice" || view.name === "confirm") flow.cancel()
    else if (view.name !== "writing") flow.close()
  }

  return (
    <Dialog open={view.name !== "closed"} onOpenChange={open => { if (!open) escape() }}>
      <DialogContent ref={content} role="alertdialog" hideClose tabIndex={-1}
        className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-lg flex-col rounded-lg"
        // Un clic à côté ne ferme pas la boîte et ne doit pas non plus lui retirer le focus : sans
        // bouton (pendant l’écriture), rien ne permettrait de l’y ramener au clavier.
        onPointerDownOutside={event => { event.preventDefault(); event.detail.originalEvent.preventDefault() }}
        onOpenAutoFocus={event => { event.preventDefault(); focusSafeAction() }}
        onCloseAutoFocus={event => { event.preventDefault(); returnFocusTo()?.focus() }}>
        <Step flow={flow} view={view} pickFile={pickFile} />
      </DialogContent>
    </Dialog>
  )
}

function Frame({ title, description, children, actions }: {
  title: string; description: ReactNode; children?: ReactNode; actions?: ReactNode
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle className="leading-snug">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {/* Seul le milieu défile : la question et les boutons restent visibles sur petit écran. */}
      {children && <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto px-1">{children}</div>}
      {actions && <DialogFooter className="gap-2 sm:flex-wrap">{actions}</DialogFooter>}
    </>
  )
}

function CountList({ title, counts, group }: { title: string; counts: Counts | undefined; group: "added" | "erased" }) {
  const { t, i18n } = useTranslation()
  const rows = countRows(counts, group === "erased")
  if (!rows.length) return null
  const number = new Intl.NumberFormat(i18n.language)
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-medium">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-6 text-sm sm:grid-cols-2">
        {rows.map(([key, value]) => (
          <div key={key} className="flex justify-between gap-2 border-b border-border py-1">
            <dt className="text-muted-foreground">{t(`settingsPage.data.counts.${group}.${countKey(key)}`, { defaultValue: key })}</dt>
            <dd className="font-medium tabular-nums">{number.format(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function IssueList({ issues, total }: { issues: ImportIssue[]; total: number }) {
  const { t } = useTranslation()
  if (!issues.length) return null
  return (
    <div tabIndex={0} role="group" aria-label={t("settingsPage.data.issues.label")}
      className="max-h-52 space-y-3 overflow-y-auto rounded-md border border-destructive/40 p-3 text-sm">
      {groupIssues(issues).map(([sheet, group]) => (
        <section key={sheet}>
          <h3 className="font-medium">{t("settingsPage.data.issues.sheet", { sheet })}</h3>
          <ul className="list-disc pl-5">
            {group.map((issue, index) => (
              <li key={index} className="break-words">
                {issue.row != null && `${t("settingsPage.data.issues.row", { row: issue.row })} `}
                {issue.column && `(${issue.column}) `}
                {issue.message}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {total > issues.length && <p>{t("settingsPage.data.issues.more", { count: total - issues.length })}</p>}
    </div>
  )
}

function Step({ flow, view, pickFile }: { flow: FullImport; view: ImportView; pickFile: () => void }) {
  const { t } = useTranslation()
  const close = <Button variant="text" data-autofocus onClick={flow.close}>{t("settingsPage.data.close")}</Button>

  switch (view.name) {
    case "closed":
      return null
    case "analyzing":
      return (
        <Frame title={t("settingsPage.data.analyzing.title")} description={t("settingsPage.data.analyzing.message")}
          actions={<Button variant="text" data-autofocus onClick={flow.cancel}>{t("settingsPage.data.cancel")}</Button>}>
          <p className="flex justify-center py-2" aria-hidden="true">
            <LoaderCircle className="size-8 animate-spin text-(--md-primary)" />
          </p>
        </Frame>
      )
    case "invalid":
      return (
        <Frame title={t("settingsPage.data.invalid.title")} description={t("settingsPage.data.nothingChanged")}
          actions={<>{close}<Button variant="tonal" onClick={pickFile}>{t("settingsPage.data.invalid.other")}</Button></>}>
          {view.code !== "invalid_workbook" && <p role="alert" className="text-sm">{t(importErrorKey(view.code))}</p>}
          <IssueList issues={view.issues} total={view.total} />
        </Frame>
      )
    case "choice":
      return <Choice flow={flow} preview={view.preview} />
    case "cancelled":
      return (
        <Frame title={t("settingsPage.data.cancelled.title")} description={t("settingsPage.data.nothingChanged")}
          actions={close} />
      )
    case "confirm":
      return view.mode === "replace"
        ? <ConfirmReplace flow={flow} preview={view.preview} />
        : <ConfirmAppend flow={flow} preview={view.preview} />
    case "writing":
      return <Writing job={view.job} />
    case "success":
      return <Success job={view.job} close={flow.close} />
    case "failure":
      return (
        <Frame title={t("settingsPage.data.failure.title")} description={t("settingsPage.data.failure.intact")}
          actions={<>{close}<Button variant="tonal" onClick={() => { if (!flow.retry()) pickFile() }}>{t("settingsPage.data.failure.retry")}</Button></>}>
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm break-words">
            {view.message || t(importErrorKey(view.code))}
          </p>
          <IssueList issues={view.issues} total={view.issues.length} />
        </Frame>
      )
  }
}

function Choice({ flow, preview }: { flow: FullImport; preview: ImportPreview }) {
  const { t } = useTranslation()
  const { replace, append } = preview
  const nothingToAdd = append.allowed && totalCount(append.added) === 0
  return (
    <Frame title={t("settingsPage.data.choice.title")} description={t("settingsPage.data.choice.message")}
      actions={<>
        <Button variant="text" data-autofocus onClick={flow.cancel}>{t("settingsPage.data.choice.cancel")}</Button>
        <Button variant="outlined" disabled={!append.allowed || nothingToAdd} onClick={() => flow.confirm("append", preview)}>
          {t("settingsPage.data.choice.append")}
        </Button>
        <Button variant="outlined" className="border-destructive text-destructive" disabled={!replace.allowed}
          onClick={() => flow.confirm("replace", preview)}>
          {t("settingsPage.data.choice.replace")}
        </Button>
      </>}>
      <ul className="space-y-1 text-sm">
        <li>{t("settingsPage.data.choice.summaryReplace", {
          erased: t("settingsPage.data.append.items", { count: totalCount(replace.erased) }),
          added: t("settingsPage.data.append.items", { count: totalCount(replace.added) }),
        })}</li>
        <li>{t("settingsPage.data.choice.summaryAppend", {
          added: t("settingsPage.data.append.items", { count: totalCount(append.added) }),
          skipped: t("settingsPage.data.append.duplicates", { count: append.skipped_count }),
        })}</li>
      </ul>
      <CountList title={t("settingsPage.data.choice.content")} counts={replace.added} group="added" />
      {!replace.allowed && <p role="alert" className="text-sm">{t(importErrorKey(replace.blocked_code))}</p>}
      {nothingToAdd && <p className="text-sm">{t("settingsPage.data.choice.nothingToAdd")}</p>}
      {!append.allowed && <>
        <p role="alert" className="text-sm">{t("settingsPage.data.choice.appendBlocked")}</p>
        <IssueList issues={append.issues} total={append.issues.length} />
      </>}
    </Frame>
  )
}

function ConfirmReplace({ flow, preview }: { flow: FullImport; preview: ImportPreview }) {
  const { t } = useTranslation()
  const id = useId()
  const [word, setWord] = useState("")
  const { erased } = preview.replace
  const ready = word === CONFIRMATION_WORD
  return (
    <Frame title={t("settingsPage.data.replace.title")}
      description={totalCount(erased) === 0 ? t("settingsPage.data.replace.empty") : t("settingsPage.data.replace.warning", {
        products: t("settingsPage.data.replace.products", { count: erased["catalogue.product"] ?? 0 }),
        sales: t("settingsPage.data.replace.sales", { count: erased["commandes.donneevente"] ?? 0 }),
      })}
      actions={<>
        <Button variant="text" data-autofocus onClick={() => flow.back(preview)}>{t("settingsPage.data.back")}</Button>
        <Button variant="destructive" disabled={!ready} onClick={() => { void flow.execute(preview, "replace", word) }}>
          {t("settingsPage.data.replace.submit")}
        </Button>
      </>}>
      <p className="text-sm">{t("settingsPage.data.replace.kept")}</p>
      <CountList title={t("settingsPage.data.replace.erased")} counts={erased} group="erased" />
      <div className="space-y-2">
        <Label htmlFor={id}>{t("settingsPage.data.replace.typeWord", { word: CONFIRMATION_WORD })}</Label>
        <Input id={id} value={word} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          onChange={event => setWord(event.target.value)} />
      </div>
    </Frame>
  )
}

function ConfirmAppend({ flow, preview }: { flow: FullImport; preview: ImportPreview }) {
  const { t } = useTranslation()
  const { added, skipped_count } = preview.append
  return (
    <Frame title={t("settingsPage.data.append.title")}
      description={t("settingsPage.data.append.warning", {
        added: t("settingsPage.data.append.items", { count: totalCount(added) }),
        skipped: t("settingsPage.data.append.duplicates", { count: skipped_count }),
      })}
      actions={<>
        <Button variant="text" data-autofocus onClick={() => flow.back(preview)}>{t("settingsPage.data.back")}</Button>
        <Button variant="tonal" onClick={() => { void flow.execute(preview, "append", "") }}>{t("settingsPage.data.append.submit")}</Button>
      </>}>
      <CountList title={t("settingsPage.data.append.added")} counts={added} group="added" />
    </Frame>
  )
}

function Writing({ job }: { job: ImportJob | null }) {
  const { t } = useTranslation()
  const percent = job?.percent ?? 0
  const step = t(`settingsPage.data.writing.steps.${job?.step ?? "waiting"}`)
  return (
    <Frame title={t("settingsPage.data.writing.title")} description={t("settingsPage.data.writing.keepOpen")}>
      <div className="space-y-2">
        <p aria-live="polite" className="text-sm font-medium">{step}</p>
        <div role="progressbar" aria-label={t("settingsPage.data.writing.progress")} aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={percent} aria-valuetext={`${percent} % — ${step}`} className="h-2 overflow-hidden rounded-full bg-secondary">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-right text-xs text-muted-foreground tabular-nums" aria-hidden="true">{percent} %</p>
        {job?.waiting_worker && <p role="alert" className="text-sm">{t("settingsPage.data.writing.noWorker")}</p>}
      </div>
    </Frame>
  )
}

function Success({ job, close }: { job: ImportJob; close: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const skipped = job.result.skipped_count ?? 0

  const download = async () => {
    try {
      const url = URL.createObjectURL(await skippedCsv(job.job_id, t("fileNames.skippedItems")))
      const link = document.createElement("a")
      link.href = url
      link.download = reportFilename(t("fileNames.skippedItems"), "csv")
      link.click()
      URL.revokeObjectURL(url)
    } catch {
      toast.error(t("settingsPage.data.success.downloadFailed"))
    }
  }

  return (
    <Frame title={t("settingsPage.data.success.title")}
      description={job.mode === "replace" ? t("settingsPage.data.success.replaced") : t("settingsPage.data.success.appended")}
      actions={<>
        <Button variant="text" data-autofocus onClick={close}>{t("settingsPage.data.close")}</Button>
        <Button variant="tonal" onClick={() => { close(); navigate("/dashboard") }}>{t("settingsPage.data.success.dashboard")}</Button>
      </>}>
      <CountList title={t("settingsPage.data.success.added")} counts={job.result.added} group="added" />
      {totalCount(job.result.added) === 0 && <p className="text-sm">{t("settingsPage.data.success.nothing")}</p>}
      {job.result.backup_name && (
        <p className="text-sm break-all">{t("settingsPage.data.success.backup", { name: job.result.backup_name })}</p>
      )}
      {skipped > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{t("settingsPage.data.success.skipped", { count: skipped })}</span>
          <Button type="button" variant="outlined" size="sm" onClick={() => { void download() }}>
            <Download aria-hidden="true" />{t("settingsPage.data.success.download")}
          </Button>
        </div>
      )}
    </Frame>
  )
}
