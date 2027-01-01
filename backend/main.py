import os
import sys

# Ensure backend root is in Python sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.main import app

if __name__ == "__main__":
    import uvicorn
    host = os.getenv("BACKEND_HOST", "127.0.0.1")
    is_dev = os.getenv("APP_ENV", "development").lower() == "development"
    uvicorn.run("app.main:app", host=host, port=8000, reload=is_dev)

