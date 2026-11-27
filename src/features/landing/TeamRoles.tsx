import { ROLE_ROWS } from './team-roles';
import styles from './TeamRoles.module.css';

/** "Team and roles": a few plain lines and a text table of what each role can do. */
export function TeamRoles() {
  return (
    <section id="team" className={styles.section} aria-labelledby="team-title">
      <h2 id="team-title" className={styles.title}>
        Team and roles
      </h2>
      <div className={styles.layout}>
        <div className={styles.copy}>
          <p>Everyone in a workspace can see its work. What they can change depends on their role.</p>
          <p>The Owner invites people with a copyable link and sets their roles. Admins run customers, tasks and workflows. Members update the tasks assigned to them.</p>
          <p>The server checks the role on every request, not just the screen you are looking at.</p>
        </div>
        <table className={styles.table}>
          <caption className="sr-only">What each role can do</caption>
          <thead>
            <tr>
              <th scope="col">Can they…</th>
              <th scope="col">Owner</th>
              <th scope="col">Admin</th>
              <th scope="col">Member</th>
            </tr>
          </thead>
          <tbody>
            {ROLE_ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.owner}</td>
                <td>{row.admin}</td>
                <td>{row.member}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
