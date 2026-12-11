import api, { apiFetch } from '@/lib/api-client';
import { toast } from 'sonner';
import i18next from 'i18next';

export interface Proposal {
  index: number; label: string; quantity: string; product_id: number | null; variant_id: number | null;
  confidence: number; skip?: boolean;
  candidates: { label: string; product_id: number; variant_id: number | null }[];
}
export interface Job {
  id: string; kind: string; status: 'QUEUED' | 'RUNNING' | 'NEEDS_REVIEW' | 'DONE' | 'PARTIAL' | 'FAILED';
  progress: number; error: string;
  result: { message?: string; proposals?: Proposal[]; errors?: unknown[]; data?: { success?: number; fail?: number } };
}
/** Un traitement terminé en échec ou en partie : porte le job pour que l'appelant distingue « partiel » de « échoué ». */
export class JobFailedError extends Error {
  job: Job;
  constructor(message: string, job: Job) {
    super(message);
    this.name = 'JobFailedError';
    this.job = job;
  }
}
export async function waitForJob(id: string, onUpdate?: (job: Job) => void): Promise<Job> {
  const deadline = Date.now() + 20 * 60 * 1000;
  try {
    while (Date.now() < deadline) {
      const { data: job } = await api.get<Job>(`/core/jobs/${id}/`);
      onUpdate?.(job);
      if (job.status === 'DONE' || job.status === 'NEEDS_REVIEW') return job;
      if (job.status === 'FAILED' || job.status === 'PARTIAL') {
        throw new JobFailedError(job.error || i18next.t('jobs.incompleteDetail', { message: job.result.message || i18next.t('jobs.incomplete'), errors: job.result.data?.fail ?? job.result.errors?.length ?? '' }), job);
      }
      toast.loading(i18next.t(job.status === 'QUEUED' ? 'jobs.waitingToast' : 'jobs.runningToast'), { id });
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    throw new Error(i18next.t('jobs.continues'));
  } finally { toast.dismiss(id); }
}
export async function runForecast(onUpdate?: (job: Job) => void): Promise<{ message: string }> {
  const { data } = await api.post<{ job_id: string }>('/forecasting/predict/', {});
  await waitForJob(data.job_id, onUpdate);
  return { message: i18next.t('jobs.forecastDone') };
}
export async function jobFetch(url: string, init: RequestInit): Promise<Response> {
  const response = await apiFetch(url.replace('/api/execution-pipeline/', '/api/forecasting/execution-pipeline/'), init);
  if (response.status !== 202) return response;
  const body = await response.json();
  const job = await waitForJob(body.job_id ?? body.data?.job_id);
  return new Response(JSON.stringify({ status: 'success', data: job.result.data, message: job.result.message }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}
