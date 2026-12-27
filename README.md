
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