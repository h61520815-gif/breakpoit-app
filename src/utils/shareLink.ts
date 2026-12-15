import { SavedAnalysis } from '../engines/analysisTypes';
import { normalizeAnalysisRecord } from '../engines/evaluateAnalysis';

export interface SharedAnalysisPayload {
  v: 1;
  analysis: SavedAnalysis;
  sharedAt: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildViewOnlyShareUrl(analysis: SavedAnalysis): string {
  const payload: SharedAnalysisPayload = {
    v: 1,
    analysis,
    sharedAt: new Date().toISOString(),
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  const token = toBase64Url(bytes);
  const url = new URL(window.location.href);
  url.searchParams.set('share', token);
  return url.toString();
}

export function parseShareFromLocation(): SharedAnalysisPayload | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('share');
    if (!token) return null;
    const bytes = fromBase64Url(token);
    const decoded = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(decoded) as SharedAnalysisPayload;
    if (parsed && parsed.v === 1 && parsed.analysis && typeof parsed.analysis === 'object') {
      return {
        ...parsed,
        analysis: normalizeAnalysisRecord(parsed.analysis),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function clearShareFromLocation(): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}
