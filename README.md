# RouteGuard

Weather-aware truck routing and route risk assessment with React and Django.

RouteGuard uses one repository for both applications. Django is a modular monolith. The `config` package holds project settings and the root URL configuration, and the `routing` app is the home for route planning and risk assessment.

```text
backend/
  config/     Django project configuration
  routing/    Routing application
frontend/    React and TypeScript application
```

## Local development

Use Python 3.12 or newer and Node.js 22.12 or newer from a supported release line.

From the repository root, start Django:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
DJANGO_DEBUG=1 .venv/bin/python backend/manage.py runserver
```

In another terminal, start React:

```sh
cd frontend
npm ci
npm run dev
```

Open the address printed by Vite. Its development server forwards `/api/` requests to Django at `127.0.0.1:8000`. Open `/api/health/` on the same address to check the connection.

Run `npm run build` from `frontend/` to type-check and build React. Run `DJANGO_DEBUG=1 .venv/bin/python backend/manage.py check` from the repository root to check Django.
