import api, { apiFetch } from '@/lib/api-client';
import { toast } from 'sonner';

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
export async function waitForJob(id: string): Promise<Job> {
  const deadline = Date.now() + 20 * 60 * 1000;
  try {
    while (Date.now() < deadline) {
      const { data: job } = await api.get<Job>(`/core/jobs/${id}/`);
      if (job.status === 'DONE' || job.status === 'NEEDS_REVIEW') return job;
      if (job.status === 'FAILED' || job.status === 'PARTIAL') {
        throw new Error(job.error || `${job.result.message || 'Traitement incomplet.'} ${job.result.data?.fail ?? job.result.errors?.length ?? ''} erreur(s).`);
      }
      toast.loading(job.status === 'QUEUED' ? 'En attente de traitement…' : 'Traitement en cours…', { id });
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    throw new Error('Le traitement se poursuit. Son état reste disponible dans « Traitements ».');
  } finally { toast.dismiss(id); }
}
export async function runForecast(): Promise<{ message: string }> {
  const { data } = await api.post<{ job_id: string }>('/forecasting/predict/', {});
  await waitForJob(data.job_id);
  return { message: 'Prévisions calculées.' };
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
