# Jolt — complete coordinated update

This update preserves your current Jolt design and 20 chapter catalogue. It adds server-side Google sign-in verification, a shared fixed STP textbook, private per-student PDFs, and disk-based PDF uploads.

## Files to replace
- `Jolt-Backend 2/package.json` → backend `package.json`
- `Jolt-Backend 2/server/index.js` → backend `server/index.js`
- `Jolt-App 2/public/index.html` → frontend `public/index.html`
- `Jolt-App 2/public/app.js` → frontend `public/app.js`
- There is no separate `style.css`; styles remain inside `index.html`.

Extract this ZIP and copy the files into the matching folders in your existing GitHub project. Do not upload the ZIP itself as the website.

## Railway setup (before deploying)
1. Add a Railway Volume to the backend service, mounted at `/app/data`.
2. Add these Railway Variables:
   - `DATA_DIR` = `/app/data`
   - `ALLOWED_ORIGINS` = `https://luxury-gumption-92086c.netlify.app`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = complete Firebase Admin service-account JSON
   - `JOLT_ADMIN_UPLOAD_TOKEN` = a long random secret you create and keep private
3. Keep your existing `GROQ_API_KEY`, `GROQ_MODEL`, and `JOLT_MAX_COMPLETION_TOKENS`.

### Firebase Admin key
Firebase Console → Project settings → Service accounts → Generate new private key. Put the complete JSON into Railway's `FIREBASE_SERVICE_ACCOUNT_JSON` variable. Never put this JSON in GitHub, Netlify, the frontend, or this chat. Google sign-in must remain enabled in Firebase Authentication, and the Netlify domain must be in Authentication → Settings → Authorized domains.

## Dependency lockfile
The backend now uses `firebase-admin` and Multer 2. Remove the old backend `package-lock.json` when replacing these files, so Railway can resolve a fresh lockfile from the new `package.json`. Do not keep the previous lockfile unchanged.

## Upload the shared STP book
The shared STP Mathematics 9 Third Edition PDF is not embedded in this package. After deployment, upload the correct PDF to this protected endpoint:
- URL: `https://jolt-ai-production.up.railway.app/api/admin/fixed-textbook`
- Method: POST
- Multipart form field: `file`
- Header: `X-Jolt-Admin-Token: YOUR_SECRET_TOKEN`

Example (run on your own computer; replace the token and PDF path):
```bash
curl -X POST "https://jolt-ai-production.up.railway.app/api/admin/fixed-textbook" \
  -H "X-Jolt-Admin-Token: YOUR_SECRET_TOKEN" \
  -F "file=@/path/to/STP-Mathematics-9.pdf"
```
Keep the admin token private. Do not add it to `app.js`. The normal “Add textbook PDF” button is for each student's own private PDFs and cannot overwrite the shared book.

## About the 350 MB limit
The backend accepts PDF uploads up to 350 MB and writes them to disk instead of Multer memory storage. Actual success still depends on Railway request limits, Volume space, available RAM/CPU, and processing time. `pdf-parse` reads the PDF into memory while indexing, so 350 MB is a configured maximum, not a guarantee that every 350 MB PDF will process on every Railway plan. Scanned PDFs without selectable text need OCR before indexing.

## Deployment order
1. Configure the Railway Volume and Variables.
2. Replace the backend files and remove the old backend lockfile.
3. Replace the frontend `public/index.html` and `public/app.js`.
4. Commit and push the complete set to GitHub once.
5. Wait for Railway and Netlify to finish deploying.
6. Upload the fixed STP PDF to the protected admin endpoint.
7. Open the Netlify site, sign in with Google, and test a maths question and a personal PDF upload.

## Privacy behavior
- The fixed STP textbook index is shared by all signed-in students.
- Each student's PDF files and indexes are stored under that student's Firebase UID on the Railway Volume.
- Chat retrieval combines the shared book with only the signed-in student's own PDFs.
- Student API routes require a valid Firebase ID token.
