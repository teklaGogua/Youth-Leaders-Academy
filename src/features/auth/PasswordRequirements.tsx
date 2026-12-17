import { getPasswordRequirements } from './auth.schemas';
import styles from './PasswordRequirements.module.scss';

/** Live checklist displaying password rules and highlighting satisfied conditions. */
export function PasswordRequirements({ password }: { password: string }) {
  return (
    <ul className={styles.list} aria-label="პაროლის მოთხოვნები">
      {getPasswordRequirements(password).map((rule) => (
        <li key={rule.key} className={rule.met ? styles.met : styles.pending}>
          {rule.met ? '✓ ' : '• '}
          {rule.label}
        </li>
      ))}
    </ul>
  );
}
