JOLT — GITHUB UPLOAD PACKAGE

This ZIP contains the coordinated Jolt files in the existing project folder structure.

IMPORTANT:
1. Download and extract this ZIP on your Mac.
2. Open the extracted folder.
3. Upload/copy the CONTENTS into your existing GitHub repository, preserving the folders:
   - Jolt-Backend 2/
   - Jolt-App 2/
4. Do not upload this ZIP as a single file and expect GitHub or Netlify to deploy it.
5. Do not upload .env files, Firebase service-account JSON, Groq keys, or admin tokens.

RAILWAY:
The Railway service root directory was previously configured as /Jolt-Backend 2.
Keep that setting. The backend package.json and server/index.js are inside that folder.

NETLIFY:
Set the publish directory to the folder containing the frontend index.html:
Jolt-App 2/public

The frontend references /manifest.json and /app.js; both are included in this package.

Read README-FIRST.txt for required Railway Volume, Firebase Admin, shared textbook upload, and deployment steps.
