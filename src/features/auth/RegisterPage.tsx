import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { UserPlus } from 'lucide-react';
import { PASSWORD_MIN_CHARS, registerSchema } from '../../../shared/schemas/auth';
import { loadWorkspace } from '../../app/lazy';
import { Button } from '../../components/ui/Button';
import { ErrorSummary, type FormError } from '../../components/ui/ErrorSummary';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { safeNext } from '../../lib/safe-next';
import { landingPath, useRegister, useSession } from '../../lib/session';
import { useWarmDatabase } from '../../lib/warm';
import { AuthShell } from './AuthShell';
import { fieldError, issuesToErrors, serverErrors } from '../../lib/form';
import styles from './Auth.module.css';

const FIELDS = ['fullName', 'email', 'password'] as const;

export function RegisterPage() {
  useWarmDatabase();
  const [params] = useSearchParams();
  const next = params.get('next');
  const session = useSession();
  const register = useRegister();
  const [values, setValues] = useState({ fullName: '', email: '', password: '' });
  const [errors, setErrors] = useState<FormError[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // A demo visitor may create a real account; anyone else signed in goes straight on.
  if (session.data && !session.data.user.isDemo) return <Navigate to={next ? safeNext(next) : landingPath(session.data)} replace />;

  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [key]: event.target.value }));
    void loadWorkspace();
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const parsed = registerSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues, 'register', FIELDS));
      return;
    }
    setErrors([]);
    setSubmitting(true);
    register.mutate(parsed.data, {
      onError: (err) => {
        setSubmitting(false);
        setErrors(serverErrors(err, 'register', FIELDS));
      },
    });
  };

  return (
    <AuthShell
      title="Create your workspace"
      intro="Free, no card. Create your account, then set up your first workspace."
      footer={
        <p>
          Already have an account? <Link to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}>Log in</Link>
        </p>
      }
    >
      <title>Create your workspace | DoingAll</title>
      {session.data?.user.isDemo ? (
        <p className={styles.notice} role="note">
          You are using the demo. Creating an account starts fresh; demo data is not copied.
        </p>
      ) : null}
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <ErrorSummary errors={errors} />
        <Field id="register-fullName" label="Full name" required error={fieldError(errors, 'register-fullName')}>
          {(props) => <Input {...props} name="fullName" autoComplete="name" value={values.fullName} onChange={set('fullName')} />}
        </Field>
        <Field id="register-email" label="Email" required error={fieldError(errors, 'register-email')}>
          {(props) => <Input {...props} type="email" name="email" autoComplete="email" inputMode="email" value={values.email} onChange={set('email')} />}
        </Field>
        <Field id="register-password" label="Password" required hint={`At least ${PASSWORD_MIN_CHARS} characters. A short sentence works well.`} error={fieldError(errors, 'register-password')}>
          {(props) => <PasswordInput {...props} name="password" autoComplete="new-password" value={values.password} onChange={set('password')} />}
        </Field>
        <Button type="submit" size="lg" block icon={<UserPlus size={18} aria-hidden="true" />} loading={submitting} loadingText="Creating your account…">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
