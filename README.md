# mini-khub-plan
```markdown
# Mini K-Hub Plan

Mini K-Hub Plan is a specification-driven, practice task-management web application designed for focused team collaboration. It allows users to create, view, edit, filter, search, and permanently delete tasks with data persisted in MySQL 8 via a FastAPI REST API.

## Technology Stack

### Frontend
- **Framework:** React + Vite + TypeScript
- **Styling:** Tailwind CSS

### Backend
- **Framework:** Python + FastAPI
- **Database ORM:** SQLAlchemy

### Database
- **DBMS:** MySQL 8

### Testing
- **Backend:** Pytest
- **Frontend:** Vitest / React Testing Library

### API Documentation
- FastAPI OpenAPI / Swagger UI

---

## Getting Started

### Prerequisites
- Node.js (v18+)
- Python (v3.10+)
- MySQL 8

### 1. Clone the Repository
```bash
git clone [https://github.com/Aditya-Kumar-Sah-CSE/mini-khub-plan.git](https://github.com/Aditya-Kumar-Sah-CSE/mini-khub-plan.git)
cd mini-khub-plan
```

### 2. Environment Configuration
Create a `.env` file in the root directory by copying the example template:

```bash
cp .env.example .env
```

Update the `.env` file with your actual MySQL database credentials and configuration.

### 3. Backend Setup & Run
Navigate to the backend directory, set up the virtual environment, install dependencies, and start the server:

```bash
cd backend
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

The FastAPI Swagger documentation will be available at `http://localhost:8000/docs`.

### 4. Frontend Setup & Run
In a new terminal window, navigate to the frontend directory, install dependencies, and start the development server:

```bash
cd frontend
npm install
npm run dev
```

---

## Running Tests

### Backend Tests
```bash
cd backend
pytest -v
```

### Frontend Tests
```bash
cd frontend
npm test
```
```