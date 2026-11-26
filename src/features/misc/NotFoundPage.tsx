import { Compass } from 'lucide-react';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/Display';
import styles from './NotFoundPage.module.css';

export function NotFoundPage() {
  return (
    <div className={styles.wrap}>
      <title>Page not found | DoingAll</title>
      <meta name="robots" content="noindex" />
      <h1 className={styles.title}>Page not found</h1>
      <EmptyState titleAs="h2" icon={<Compass size={28} aria-hidden="true" />} title="This page does not exist" action={<ButtonLink to="/">Go to the home page</ButtonLink>}>
        The link may be mistyped, or the page may have moved.
      </EmptyState>
    </div>
  );
}
