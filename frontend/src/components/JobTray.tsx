import { useEffect, useRef, useState } from 'react';
import api from '@/lib/api-client';
import { useAuth } from '@/contexts/auth-context';
import type { Job, Proposal } from '@/services/jobService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { ListChecks } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const JOB_KINDS = ['ocr', 'forecast'] as const;
/** Translation key of a job kind; anything else is an import. */
const kindKey = (kind: string) => `jobs.kinds.${(JOB_KINDS as readonly string[]).includes(kind) ? kind : 'import'}`;
export default function JobTray({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return <JobTrayContent key={user.id} open={open} onOpenChange={onOpenChange} />;
}

function JobTrayContent({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => { if (open) panelRef.current?.focus(); }, [open]);
  const close = () => { onOpenChange(false); setReview(null); triggerRef.current?.focus(); };
  const [jobs, setJobs] = useState<Job[]>([]);
  const [review, setReview] = useState<Job | null>(null);
  const [items, setItems] = useState<Proposal[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      try { const { data } = await api.get<Job[]>('/core/jobs/'); if (mounted) setJobs(data); } catch { /* session may be closed */ }
    };
    void refresh(); const timer = window.setInterval(refresh, 2500);
    const show = () => { onOpenChange(true); void refresh(); };
    window.addEventListener('predistock:jobs', show);
    return () => { mounted = false; clearInterval(timer); window.removeEventListener('predistock:jobs', show); };
  }, [onOpenChange]);
  const choose = (job: Job) => { setReview(job); setItems(job.result.proposals || []); };
  const update = (index: number, changes: Partial<Proposal>) => setItems(current => current.map(row => row.index === index ? { ...row, ...changes } : row));
  const confirm = async () => {
    if (!review) return;
    setSaving(true);
    try {
      await api.post(`/core/jobs/${review.id}/confirm/`, { items });
      setJobs(current => current.map(job => job.id === review.id ? { ...job, status: 'DONE' } : job));
      setReview(null); toast.success(t('jobs.confirmed'));
      window.dispatchEvent(new Event('predistock:inventory'));
    } catch (error) { toast.error(error instanceof Error ? error.message : t('jobs.confirmFailed')); }
    finally { setSaving(false); }
  };
  const reviewCount = jobs.filter(j => j.status === 'NEEDS_REVIEW').length;
  return <div>
    <Button ref={triggerRef} variant="outline" className="min-h-11" aria-label={reviewCount ? t('jobs.buttonPending', { count: reviewCount }) : t('jobs.button')} aria-expanded={open} aria-controls={open ? 'jobs-panel' : undefined} onClick={() => open ? close() : onOpenChange(true)}><ListChecks aria-hidden="true" /><span className="hidden sm:inline">{t('jobs.button')}</span>{reviewCount > 0 && <span className="ops-count">{reviewCount}</span>}</Button>
    {open && <section id="jobs-panel" ref={panelRef} tabIndex={-1} className="absolute right-3 top-full z-50 mt-2 max-h-[min(65dvh,600px)] w-[min(calc(100vw-1.5rem),560px)] overflow-auto rounded-lg border bg-card p-4 shadow-xl" aria-label={t('jobs.panel')} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <div className="flex justify-between"><h2 className="font-semibold">{t('jobs.title')}</h2><Button variant="ghost" onClick={close}>{t('jobs.close')}</Button></div>
      {jobs.length === 0 && <p>{t('jobs.empty')}</p>}
      {jobs.map(job => <div key={job.id} className="border-b py-3">
        <p>{t(kindKey(job.kind))} — {t(`jobs.status.${job.status}`)}</p>
        {(job.error || job.result.message) && <p className="text-sm text-muted-foreground">{job.error || job.result.message}</p>}
        {job.status === 'NEEDS_REVIEW' && <Button onClick={() => choose(job)}>{t('jobs.review')}</Button>}
        {['FAILED', 'PARTIAL'].includes(job.status) && <Button variant="outline" onClick={async () => {
          try { await api.post(`/core/jobs/${job.id}/retry/`); toast.message(t('jobs.retried')); }
          catch { toast.error(t('jobs.retryFailed')); }
        }}>{t('jobs.retry')}</Button>}
      </div>)}
      {review && <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">{t('jobs.reviewTitle')}</h3>
        <p className="text-sm">{t('jobs.reviewHint')}</p>
        {items.map(row => <div key={row.index} className="space-y-2 rounded border p-3">
          <p>{t('jobs.match', { label: row.label, percent: Math.round(row.confidence * 100) })}</p>
          <select className="w-full rounded border bg-background p-2" aria-label={t('jobs.product', { label: row.label })}
            value={row.product_id ? `${row.product_id}:${row.variant_id ?? ''}` : ''}
            onChange={event => { const [product, variant] = event.target.value.split(':'); update(row.index, { product_id: Number(product) || null, variant_id: Number(variant) || null }); }}>
            <option value="">{t('jobs.choose')}</option>
            {row.candidates.map(candidate => <option key={`${candidate.product_id}:${candidate.variant_id}`} value={`${candidate.product_id}:${candidate.variant_id ?? ''}`}>{candidate.label}</option>)}
          </select>
          <Input aria-label={t('jobs.quantity', { label: row.label })} type="number" min="0" step="0.001" value={row.quantity} onChange={event => update(row.index, { quantity: event.target.value })} />
          <label><input type="checkbox" checked={!!row.skip} onChange={event => update(row.index, { skip: event.target.checked })} /> {t('jobs.skip')}</label>
        </div>)}
        <Button disabled={saving || items.some(row => !row.skip && !row.product_id)} onClick={confirm}>{t('jobs.confirm')}</Button>
      </div>}
    </section>}
  </div>;
}
