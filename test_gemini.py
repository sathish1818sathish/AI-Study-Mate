import os
from dotenv import load_dotenv
from google import genai

# Load environment variables
load_dotenv()

# Get Gemini API key
api_key = os.getenv("GEMINI_API_KEY")

if not api_key:
    print("ERROR: Gemini API key not found!")
    exit()

try:
    # Initialize Gemini client
    client = genai.Client(api_key=api_key)

    # Send a test prompt
    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents="Introduce yourself as an AI StudyMate learning assistant."
    )

    print("\n========== GEMINI AI RESPONSE ==========")
    print(response.text)
    print("========================================")

except Exception as e:
    print("Gemini API Error:", e)