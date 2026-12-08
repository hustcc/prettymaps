export interface OverpassClientOptions {
  endpoint?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

