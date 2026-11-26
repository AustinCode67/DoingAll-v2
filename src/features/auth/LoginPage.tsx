import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { LogIn } from 'lucide-react';
import { loginSchema } from '../../../shared/schemas/auth';
import { loadWorkspace } from '../../app/lazy';
import { Button } from '../../components/ui/Button';
import { ErrorSummary, type FormError } from '../../components/ui/ErrorSummary';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { safeNext } from '../../lib/safe-next';
import { landingPath, useLogin, useSession } from '../../lib/session';
import { useWarmDatabase } from '../../lib/warm';
import { DemoButton } from '../demo/DemoButton';
import { AuthShell } from './AuthShell';
import { fieldError, issuesToErrors, serverErrors } from '../../lib/form';
import styles from './Auth.module.css';

const FIELDS = ['email', 'password'] as const;

export function LoginPage() {
  useWarmDatabase();
  const [params] = useSearchParams();
  const next = params.get('next');
  const session = useSession();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormError[]>([]);
  // Local state, set inside the submit event, so the spinner renders on the same frame as the click.
  const [submitting, setSubmitting] = useState(false);

  // Signed in (already, or just now): go straight on. One redirect path for both cases.
  if (session.data) return <Navigate to={next ? safeNext(next) : landingPath(session.data)} replace />;

  const prefetch = () => void loadWorkspace(); // the browser caches the chunk; repeat calls are free

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues, 'login', FIELDS));
      return;
    }
    setErrors([]);
    setSubmitting(true);
    prefetch();
    login.mutate(parsed.data, {
      onError: (err) => {
        setSubmitting(false);
        setErrors(serverErrors(err, 'login', FIELDS));
      },
    });
  };

  return (
    <AuthShell
      title="Log in"
      intro="Welcome back. Log in to your DoingAll workspace."
      footer={
        <p>
          New here? <Link to={next ? `/register?next=${encodeURIComponent(next)}` : '/register'}>Create your workspace</Link>
        </p>
      }
    >
      <title>Log in | DoingAll</title>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <ErrorSummary errors={errors} />
        <Field id="login-email" label="Email" required error={fieldError(errors, 'login-email')}>
          {(props) => <Input {...props} type="email" name="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} onFocus={prefetch} />}
        </Field>
        <Field id="login-password" label="Password" required error={fieldError(errors, 'login-password')}>
          {(props) => (
            <PasswordInput
              {...props}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                prefetch();
              }}
            />
          )}
        </Field>
        <Button type="submit" size="lg" block icon={<LogIn size={18} aria-hidden="true" />} loading={submitting} loadingText="Signing in…">
          Log in
        </Button>
      </form>
      <p className={styles.divider}>or</p>
      <DemoButton size="md" variant="secondary" block />
    </AuthShell>
  );
}
