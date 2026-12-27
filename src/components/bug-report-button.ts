import '../lib/bug-report-log';
export const bugReportingEnabled = import.meta.env.MODE !== 'desktop';
let loading = false;
export async function openBugReport() {
  if (!bugReportingEnabled) return;
  if (loading) return;
  loading = true;
  try {
    const { openDialog } = await import('./bug-report-modal');
    openDialog();
  } catch {
    window.alert('The bug report form could not load. Please try again.');
  } finally {
    loading = false;
  }
}
