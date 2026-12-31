# AI StudyMate – Document Q&A + Learning Companion

> **Learn Smarter. Practice Better. Achieve More.**

AI StudyMate is a full-stack academic learning platform built with **React + TypeScript + Tailwind CSS**, an authenticated **Express + TypeScript API server**, **Google Gemini API (`gemini-helium` & `gemini-embedding-2`)**, **page-wise PDF text extraction & vector RAG retrieval**, **Firebase Authentication & Firestore**, and **Capacitor** configuration for Android packaging.

Repository: https://github.com/sathish1818sathish/AI-Study-Mate

## Features

- **Authentication**: Google Sign-In, Email/Password sign-up & login, password reset, and per-student data isolation via Firebase Authentication & hardened Firestore security rules.
- **Student Dashboard**: KPI summary strip, Recharts score progression, weak topic revision insights, recent documents, and recent activity feed.
- **PDF Document Management**: Drag-and-drop and multi-file PDF upload (20 MB limit), magic-byte validation, page-wise text extraction (`unpdf`), OCR-required detection for scanned PDFs, live search, preview modal, and deletion.
- **Grounded Document Q&A (RAG)**: Chunking, Gemini vector embeddings (`gemini-embedding-2`), hybrid cosine + lexical retrieval, verified source citations with page numbers and excerpts, and honest "Not found in uploaded documents" handling.
- **Concept Explainer**: Beginner, Intermediate, and Advanced explanations with simple examples, definitions, key takeaways, real-world applications, and save-to-notes.
- **Topic Summarizer**: Short summaries, detailed summaries, and revision notes with copy, Markdown download, and Firestore saving.
- **AI Quiz Generator & Grader**: Multiple Choice, True/False, Short Answer, and Mixed formats with interactive runner, deterministic + rubric grading, explanations, and topic analytics.
- **Flashcard Studio**: 3D flip animation, shuffle, mark as learned, bookmark favorites, filter tabs, and keyboard navigation (`Space`, `←`, `→`).
- **Learning Progress Tracker**: Quiz history table, score progression line chart, topic-wise bar chart, weak-topic recommendations, and saved notes viewer.
- **Light & Dark Mode**: Academic white & sky-blue light theme paired with deep slate dark mode.
- **Mobile & Android Ready**: Responsive layout, touch bottom navigation bar, safe-area padding, hardware back-button support, and `capacitor.config.ts`.

## Local Setup (Windows PowerShell)

```powershell
# 1. Clone the repository
git clone https://github.com/sathish1818sathish/AI-Study-Mate.git
cd AI-Study-Mate

# 2. Install dependencies
npm install

# 3. Copy environment template and add your GEMINI_API_KEY
Copy-Item .env.example .env

# 4. Run the full-stack development server (port 3000)
npm run dev
```

Open `http://localhost:3000` in your browser.

> **Note on Email/Password Login:** Google Sign-In works immediately. To also enable Email/Password registration, open the Firebase Console → **Authentication → Sign-in method** and enable **Email/Password**.

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health & AI readiness |
| `POST` | `/api/documents/upload` | Upload, validate, extract pages & embed PDF |
| `GET` | `/api/documents` | List authenticated student's indexed documents |
| `DELETE` | `/api/documents/:documentId` | Delete document vectors |
| `POST` | `/api/chat/ask` | Grounded RAG Q&A with verified page citations |
| `POST` | `/api/ai/explain` | Concept explainer (`beginner` / `intermediate` / `advanced`) |
| `POST` | `/api/ai/summarize` | Topic summarizer (`short` / `detailed` / `revision_notes`) |
| `POST` | `/api/ai/quiz/generate` | Generate quiz questions from PDF |
| `POST` | `/api/quiz/submit` | Evaluate MCQ, True/False & Short Answer quiz |
| `POST` | `/api/ai/flashcards/generate` | Generate flashcards from PDF |
| `GET` | `/api/progress` | Student indexed library stats |

All endpoints except `/api/health` require a valid Firebase ID token in the `Authorization: Bearer <token>` header.

## Android APK Packaging (Capacitor + Windows PowerShell)

```powershell
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

Then build the APK inside Android Studio (**Build → Build Bundle(s) / APK(s) → Build APK(s)**).

## Security Safeguards

- `GEMINI_API_KEY` stays strictly on the server inside `process.env` (never exposed in client bundles).
- Every protected `/api/*` route cryptographically verifies the caller's Firebase ID token against Google's public JWKS.
- Firestore security rules enforce strict per-user isolation, field validation, size caps, immutable ownership, and `request.time` timestamps.
- Uploaded PDFs are validated by extension, MIME type, size cap, and `%PDF-` magic header.
- `.env` and `data/` vector files are ignored in `.gitignore`.

# AI StudyMate

AI StudyMate is an AI-powered learning companion that helps students understand and revise academic materials using PDF documents.

## Features

- PDF document upload
- Page-wise text extraction
- Document processing using PyMuPDF
- Gemini AI integration
- Source-backed learning workflow

## Technologies

- Python
- Streamlit
- Google Gemini API
- PyMuPDF
- SQLite (planned)
- ChromaDB / FAISS (planned)

## Installation

1. Clone the repository.
2. Create a virtual environment.
3. Install dependencies:

   pip install -r requirements.txt

4. Configure GEMINI_API_KEY in the .env file.

5. Test Gemini:

   python test_gemini.py

6. Run the application:

   streamlit run main.py

## Security

Never upload API keys or the .env file to GitHub.