import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionResponse } from '../../shared/api';
import type { LoginInput, RegisterInput } from '../../shared/schemas/auth';
import { api, ApiError } from './api';

export const SESSION_KEY = ['session'] as const;

/** The signed-in user and their workspaces, or null when signed out. */
export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        return await api<SessionResponse>('/api/v1/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Where to land after signing in: straight into the only workspace, else the picker. */
export function landingPath(session: SessionResponse): string {
  return session.workspaces.length === 1 ? `/app/w/${session.workspaces[0]!.id}` : '/app';
}

function useSessionMutation<TInput>(request: (input: TInput) => Promise<SessionResponse>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (session) => {
      // Login returns user + workspaces, so no extra /me round trip is needed.
      qc.setQueryData(SESSION_KEY, session);
    },
  });
}

export const useLogin = () => useSessionMutation((input: LoginInput) => api<SessionResponse>('/api/v1/auth/login', { method: 'POST', body: input }));
export const useRegister = () => useSessionMutation((input: RegisterInput) => api<SessionResponse>('/api/v1/auth/register', { method: 'POST', body: input }));
export const useStartDemo = () => useSessionMutation(() => api<SessionResponse>('/api/v1/demo/start', { method: 'POST' }));

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/api/v1/auth/logout', { method: 'POST' }),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(SESSION_KEY, null);
    },
  });
}

/** Friendly text for any API error shown in a form or toast. */
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (err.code === 'RATE_LIMITED') return 'Too many attempts. Please wait a minute and try again.';
  return err.message;
}
