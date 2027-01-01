import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const DEFAULT_BRANCH_ID = 'br_main';
const DEFAULT_BRANCH_NAME = 'Main Branch';

function parseArgs(argv: string[]) {
  let dryRun = false;
  let targetOrg: string | null = null;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--org=')) {
      const value = arg.slice('--org='.length).trim();
      if (value) targetOrg = value;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npx tsx scripts/ensureDefaultBranch.ts [--org=<orgId>] [--dry-run]',
          '',
          'Options:',
          '  --org=<orgId>   Only inspect/backfill a single organization (e.g. --org=Lumina)',
          '  --dry-run       Report changes without writing to Firestore',
          '',
          'Guarantees:',
          '  - Never deletes or overwrites existing documents or fields.',
          '  - Sets defaultBranchId: "br_main" on organizations/{orgId} only if missing.',
          '  - Creates organizations/{orgId}/branches/br_main only if missing.',
          '  - Does NOT create empty dummy docs in transactional subcollections.',
        ].join('\n')
      );
      process.exit(0);
    }
  }

  return { dryRun, targetOrg };
}

async function ensureDefaultBranch() {
  const { dryRun, targetOrg } = parseArgs(process.argv.slice(2));
  const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'my-fine-apps';

  initializeApp({
    credential: applicationDefault(),
    projectId,
  });

  const db = getFirestore();
  console.log(`Ensuring default branch (${DEFAULT_BRANCH_ID}) on project=${projectId} dryRun=${dryRun}`);

  const orgDocs = targetOrg
    ? [await db.collection('organizations').doc(targetOrg).get()]
    : (await db.collection('organizations').get()).docs;

  if (orgDocs.length === 0) {
    console.log('No organization documents found.');
    return;
  }

  let updatedOrgs = 0;
  let createdBranches = 0;
  let skippedMissingOrgs = 0;

  for (const orgSnap of orgDocs) {
    if (!orgSnap.exists) {
      console.log(`[SKIP] organizations/${orgSnap.id} does not exist (no new org created).`);
      skippedMissingOrgs += 1;
      continue;
    }

    const orgId = orgSnap.id;
    const orgData = orgSnap.data() || {};
    const nowMs = Date.now();

    if (!orgData.defaultBranchId) {
      console.log(`[${dryRun ? 'DRY-RUN' : 'UPDATE'}] organizations/${orgId}: set defaultBranchId="${DEFAULT_BRANCH_ID}"`);
      if (!dryRun) {
        await orgSnap.ref.set(
          {
            defaultBranchId: DEFAULT_BRANCH_ID,
            updatedAt: nowMs,
          },
          { merge: true }
        );
      }
      updatedOrgs += 1;
    } else {
      console.log(`[OK] organizations/${orgId}: defaultBranchId already set ("${orgData.defaultBranchId}")`);
    }

    const branchRef = orgSnap.ref.collection('branches').doc(DEFAULT_BRANCH_ID);
    const branchSnap = await branchRef.get();

    if (!branchSnap.exists) {
      console.log(`[${dryRun ? 'DRY-RUN' : 'CREATE'}] organizations/${orgId}/branches/${DEFAULT_BRANCH_ID}`);
      if (!dryRun) {
        await branchRef.set(
          {
            id: DEFAULT_BRANCH_ID,
            organizationId: orgId,
            name: DEFAULT_BRANCH_NAME,
            status: 'ACTIVE',
            isDefault: true,
            createdAt: nowMs,
            updatedAt: nowMs,
            createdBy: 'script:ensureDefaultBranch',
          },
          { merge: true }
        );
      }
      createdBranches += 1;
    } else {
      console.log(`[OK] organizations/${orgId}/branches/${DEFAULT_BRANCH_ID} already exists.`);
    }
  }

  console.log(
    `\nDone. orgsUpdated=${updatedOrgs}, branchesCreated=${createdBranches}, missingOrgsSkipped=${skippedMissingOrgs}, dryRun=${dryRun}`
  );
}

ensureDefaultBranch()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('ensureDefaultBranch failed:', err);
    process.exit(1);
  });
