# ChatGPT Clone — Instructor package

This archive is prepared so the instructor can run the project after unzipping and installing dependencies.

Instructions (Windows / PowerShell):

1. Unzip the provided archive (e.g. `ChatGPT-Clone-Instructor-Package-v1.zip`) to a folder.
2. Open PowerShell and change directory to the unzipped project root (where `backend/` and `chatgpt-clone/` are located):

```powershell
cd "C:\path\to\unzipped\folder"
```

3. Install dependencies (run in both service folders):

```powershell
cd backend
npm i
cd ..\chatgpt-clone
npm i
```

4. Start backend and frontend (in two terminals):

Terminal 1 (backend):
```powershell
cd backend
node index.js
# Server runs on port 5000
```

Terminal 2 (frontend):
```powershell
cd chatgpt-clone
npm start
# React dev server runs on port 3000
```

Notes about API keys:
- The file `backend/.env.local` included in this package contains the demo OpenRouter API key so the project will work after `npm i` and `node index.js`.
- Do not publish or push `.env.local` to a public repo.

If anything fails, send me the terminal output and I will help fix it.

Archive filename: `ChatGPT-Clone-Instructor-Package-v1.zip`
