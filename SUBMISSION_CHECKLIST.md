# E-Serbisyo submission checklist

## Reviewer

Requirements: Windows 10/11, Git, Node.js 24.10 or newer, XAMPP MySQL on port 3306, and internet for initial npm installation. After cloning, run:

```bat
start.bat --reviewer
```

Open http://127.0.0.1:3457. Save the generated demo account passwords shown once in the console. Reviewer mode is synthetic and separate from production. Use the sample Resident to request a document, Secretary to process resident and request records, Treasurer to record fees, Captain to approve eligible documents, and Super Admin to inspect system administration. The sample documents are not valid official documents. Live email verification requires your own Brevo configuration; no external emails are sent in reviewer mode.

The required SQL is `database/eserbisyo_db.sql`. Source code is in `client/src` and `server`. Both npm lockfiles and all configuration examples are included. Manual SQL import is optional; the launcher initializes the database.

## Maintainer release procedure

1. Build and test locally:

   ```bat
   node scripts/export-schema.js --check
   npm --prefix server test
   npm --prefix client run lint
   npm --prefix client run build
   node scripts/test-ui.js
   npm --prefix server run test:integration
   ```

   Stop any normal XAMPP MySQL instance before the isolated integration suite. The test uses a disposable database, not real records.
2. Ensure no real .env files, uploads, backups, tokens or data dumps are tracked. Check `git ls-files`. Git ignores do not affect previously tracked files. For the legacy tracked paths, remove only from the index (retain the local copies):

   ```bat
   git rm --cached -- server/.env client/.env eserbisyo_db.sql
   git rm -r --cached -- server/backups
   ```

   **Important:** This does not erase historical copies. If real personal records or credentials were ever committed, do not submit the existing history. Create a new history-free repository from the sanitized source snapshot; revoke exposed API keys/passwords, and privately preserve existing database encryption keys for recovery.
3. Stage reviewed source, examples, clean SQL and docs; inspect `git status --short` and `git diff --cached --name-status` before committing. Commit and push the intended submission branch.
4. Run `node scripts/check-submission.js` after committing. It checks tracked source, configuration examples, clean SQL and known unsafe paths. It does not inspect Git history or replace runtime tests.
5. Clone the final remote branch into a fresh directory on another PC, run `start.bat --reviewer`, and verify all demo accounts and workflows. Send the link to the exact branch that contains the tested commit (or merge the verified branch into the default branch first).
 
## Safe new GitHub repository (if legacy history contains personal records)

From the original project root run:

```bat
node scripts/export-submission.js
cd submission-clean
git init -b main
git add .
git status --short
git commit -m "Initial sanitized E-Serbisyo submission"
```

Create a **new empty** GitHub repository, then add its remote and push:

```bat
git remote add origin https://github.com/YOUR_USERNAME/YOUR_NEW_REPOSITORY.git
git push -u origin main
node scripts/check-submission.js
```

The export excludes known private paths, old test artifacts, cached dependencies and local build output; it copies reviewed current source paths, not the original Git history. Review the exported contents and document attachments before publishing. If a clean export already exists, rename it before exporting again.
