import { createSyncVaultApp } from './app';
import { InMemorySyncVaultStore } from './store';

// Local/dev Worker entrypoint. For production deployment, wire a D1Store adapter
// implementing SyncVaultStore against migrations/0001_initial.sql after explicit owner approval.
const app = createSyncVaultApp(new InMemorySyncVaultStore());

export default app;
export { createSyncVaultApp } from './app';
export { InMemorySyncVaultStore, type SyncVaultStore } from './store';
