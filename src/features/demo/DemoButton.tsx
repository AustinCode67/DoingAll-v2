import { Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../lib/api';
import { landingPath, useStartDemo } from '../../lib/session';
import { warmOnIntent } from '../../lib/warm';
import { loadWorkspace } from '../../app/lazy';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toast';

/** "Try the live demo": one click, no sign-up. Creates a seeded demo workspace and opens it. */
export function DemoButton({ size = 'lg', label = 'Try the live demo', variant = 'primary', block }: { size?: 'sm' | 'md' | 'lg'; label?: string; variant?: 'primary' | 'secondary'; block?: boolean }) {
  const start = useStartDemo();
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <Button
      size={size}
      variant={variant}
      block={block}
      icon={<Sparkles size={18} aria-hidden="true" />}
      loading={start.isPending}
      loadingText="Starting your demo…"
      {...warmOnIntent}
      onClick={() => {
        void loadWorkspace(); // start downloading the workspace screens in parallel
        start.mutate(undefined, {
          onSuccess: (session) => navigate(landingPath(session)),
          onError: (err) => {
            const message =
              err instanceof ApiError && err.code === 'DEMO_CAPACITY_REACHED'
                ? 'The live demo is very busy right now. Please try again in a few minutes.'
                : err instanceof ApiError && err.code === 'RATE_LIMITED'
                  ? 'Too many demo starts from this connection. Please wait a minute and try again.'
                  : 'The demo could not start. Please try again in a moment.';
            toast(message, 'error');
          },
        });
      }}
    >
      {label}
    </Button>
  );
}
