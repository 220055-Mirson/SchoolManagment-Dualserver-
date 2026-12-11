const TOKEN_KEY = "sss_token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fieldErrors: { field: string; message: string }[] = []
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

const BASE = import.meta.env.VITE_API_URL ?? "/api";

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("Não foi possível contactar o servidor.", 0);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Sessão expirada: termina a sessão (o login falhado não tem token, por isso não entra aqui)
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(data?.message ?? "Erro inesperado.", res.status, data?.errors ?? []);
  }
  return data as T;
}


export const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "Erro inesperado.");

export const fieldErrorOf = (err: unknown, field: string) =>
  err instanceof ApiError ? err.fieldErrors.find((f) => f.field === field)?.message : undefined;