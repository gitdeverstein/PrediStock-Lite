import { apiFetch } from '@/lib/api-client';

export interface AxiosResponseWithBlob {
	headers?: Record<string, string | number | undefined> | { get?(key: string): string | number | undefined };
	data: Blob;
}

export interface ParsedBlobResponse<T = unknown> {
	files: { blob: Blob; filename: string }[];
	json?: T;
	text?: string;
}

export async function parseAxiosBlobResponse(
	res: AxiosResponseWithBlob,
	titre = "report.pdf"
): Promise<ParsedBlobResponse> {
	const headers = res.headers || {};
	// Helper to get header value (supports both Record and AxiosResponseHeaders with get method)
	const getHeader = (key: string): string => {
		const h = headers as Record<string, unknown>;
		const val = h[key];
		if (typeof val === 'string') return val;
		if (typeof val === 'number') return String(val);
		if (val === undefined && typeof (headers as { get?: (key: string) => unknown }).get === 'function') {
			const resVal = (headers as {get: (key: string) => unknown}).get(key);
			return typeof resVal === 'string' ? resVal : typeof resVal === 'number' ? String(resVal) : '';
		}
		return '';
	};
	const contentType = getHeader('content-type') || getHeader('Content-Type') || '';
	const contentDisp = getHeader('content-disposition') || getHeader('Content-Disposition') || '';
	const files: { blob: Blob; filename: string }[] = [];

	// Si le serveur annonce JSON (même si responseType: 'blob')
	if (contentType.includes('application/json')) {
		const text = typeof res.data === 'string' ? res.data : await (res.data as Blob).text();
		try {
			return { files, json: JSON.parse(text) };
		} catch {
			return { files, text };
		}
	}

	// Détection de fichier (pdf / octet-stream / attachment)
	if (
		contentType.includes('application/pdf') ||
		contentType.includes('application/octet-stream') ||
		/attachment/i.test(contentDisp)
	) {
		let filename: string;
		const match = /filename\*=UTF-8''(.+)$/.exec(contentDisp) || /filename="?([^"]+)"?/.exec(contentDisp);
		if (match && match[1]) {
			filename = decodeURIComponent(match[1]);
		} else if (contentType.includes('pdf')) {
			filename = titre;
		} else {
			filename = 'file.bin';
		}

		const blob = res.data instanceof Blob ? res.data : new Blob([res.data as string], { type: contentType || 'application/octet-stream' });
		files.push({ blob, filename });
		return { files };
	}

	// Fallback : tenter de lire texte et JSON
	try {
		const text = typeof res.data === 'string' ? res.data : await (res.data as Blob).text();
		try {
			return { files, json: JSON.parse(text) };
		} catch {
			return { files, text };
		}
	} catch {
		return { files };
	}
}

export function downloadBlob(blob: Blob, filename: string) {
	const url = window.URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.setAttribute('download', filename);
	document.body.appendChild(link);
	link.click();
	link.remove();
	window.URL.revokeObjectURL(url);
}

export function downloadAll(files: { blob: Blob; filename: string }[]) {
	files.forEach(({ blob, filename }) => downloadBlob(blob, filename));
}

/**
 * Downloads a file the API serves from another origin (e.g. /media/... on the backend).
 * A plain <a download> link to another origin is followed as a navigation and leaves the app,
 * so the file is fetched as a blob first. If that fails, it opens in a new tab instead.
 */
export async function downloadFromUrl(url: string, filename: string): Promise<void> {
	try {
		const response = await apiFetch(url);
		if (!response.ok) throw new Error(String(response.status));
		downloadBlob(await response.blob(), filename);
	} catch (error) {
		console.error(error);
		window.open(url, '_blank', 'noopener');
	}
}
