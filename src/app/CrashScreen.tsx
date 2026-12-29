import styles from './CrashScreen.module.css';

export function CrashScreen() {
  return (
    <main className={styles.screen} role="alert">
      <h1 className={styles.title}>Something went wrong</h1>
      <p className={styles.text}>
        This page could not be displayed. Your documents and annotations are still saved on this
        device.
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.action} onClick={() => window.location.reload()}>
          Try again
        </button>
        {/* A full navigation, so the library starts from a clean state. */}
        <a href="/" className={styles.action}>
          Back to library
        </a>
      </div>
    </main>
  );
}
