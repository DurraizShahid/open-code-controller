# HelpTribe AI Onboarding Product Manager — Next.js Integration Notes

## What this n8n workflow does

It creates two webhook endpoints:

1. `POST /webhook/pm-onboarding/start`
   - Called when the user clicks **New Project** and submits the first dashboard form.
   - Creates a session.
   - Generates the first PM interview question using the uploaded `interview-me` style: hypothesis, confidence, one question, and a guess.

2. `POST /webhook/pm-onboarding/message`
   - Called every time the user replies.
   - Continues the interview until confidence is high enough.
   - Produces a confirmed intent summary.
   - When the user explicitly replies `yes`, `approved`, `go ahead`, etc., creates a GitHub repository and writes many small Markdown files.

## Required n8n environment variables

```bash
OPENAI_API_KEY=sk-...
GITHUB_TOKEN=github_pat_...
GITHUB_OWNER=DurraizShahid
GITHUB_OWNER_TYPE=user
OPENAI_PM_MODEL=gpt-4.1-mini
NEXTJS_PROJECT_CALLBACK_URL=https://your-dashboard.com/api/n8n/project-onboarding/callback
DASHBOARD_CALLBACK_SECRET=replace-with-a-random-secret
```

### Analytics service URLs (shared Railway infrastructure)

```bash
SWETRIX_BASE_URL=https://swetrix-proxy-production.up.railway.app
SWETRIX_API_URL=https://swetrix-proxy-production.up.railway.app/backend
GLITCHTIP_BASE_URL=https://glitchtip-web-production-8fd0.up.railway.app
```

These are the global shared analytics instances. Per-project projects are created inside them via their APIs (see [Railway Analytics Infrastructure](#railway-analytics-infrastructure-shared-one-time-setup)).

Optional:

```bash
OPEN_CODE_CONTROLLER_API_URL=http://host.docker.internal:4097
OPEN_CODE_PM_AGENT=
OPEN_CODE_PM_MODEL=
```

Use `OPEN_CODE_CONTROLLER_API_URL` only if your n8n instance can reach the OpenCode Controller REST API. Your repo already exposes an embedded REST API on port `4097`.

## Start request from Next.js

```ts
await fetch(`${process.env.N8N_WEBHOOK_BASE_URL}/webhook/pm-onboarding/start`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    userId,
    dashboardProjectId,
    projectName,
    productBrand: "Dilivygo", // or Marlin / Terro / Haigo
    customerName,
    customerCompany,
    targetIndustry,
    targetUsers,
    problemStatement,
    desiredOutcome,
    roughFeatures,
    constraints,
    repoVisibility: "private",
    githubOwner: "DurraizShahid",
    githubOwnerType: "user",
    callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/n8n/project-onboarding/callback`
  })
});
```

## Continue request from Next.js

```ts
await fetch(`${process.env.N8N_WEBHOOK_BASE_URL}/webhook/pm-onboarding/message`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sessionId,
    message: userReply
  })
});
```

## Final confirmation

When n8n returns `type: "intent_confirmation"`, show the summary in the dashboard and ask the user to approve.

Then send:

```ts
await fetch(`${process.env.N8N_WEBHOOK_BASE_URL}/webhook/pm-onboarding/message`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sessionId,
    message: "yes"
  })
});
```

n8n will then create the GitHub repo and return:

```json
{
  "ok": true,
  "type": "repo_created",
  "repo": {
    "fullName": "...",
    "repoUrl": "...",
    "files": ["README.md", "docs/index.md"]
  }
}
```

## Recommended dashboard UX

Use these states:

- `idle`
- `starting`
- `interviewing`
- `awaiting_confirmation`
- `creating_repo`
- `repo_created`
- `error`

Store `sessionId`, `confidence`, `message`, `confirmedIntent`, and `repoUrl` on your dashboard project record.

## Railway Analytics Infrastructure (Shared, One-Time Setup)

The Swetrix and GlitchTip instances on Railway are **global shared infrastructure** — provisioned once, used by all customer projects. The n8n workflow does **not** spin up new instances per project.

### Architecture

```
┌──────────────────────────────────────────────────────┐
│  Railway Project: analytics-system                    │
│                                                      │
│  Swetrix (shared instance)     GlitchTip (shared)    │
│  ├─ Project: Customer A        ├─ Project: Cust A   │
│  ├─ Project: Customer B        ├─ Project: Cust B   │
│  └─ Project: ...               └─ Project: ...      │
│                                                      │
│  Backing services (Postgres, Redis, ClickHouse)      │
└──────────────────────────────────────────────────────┘
```

### One-Time Provisioning (Manual / Not in Workflow)

These services are already deployed and running. Only done once:

| Service | Image | Purpose | Public URL |
|---------|-------|---------|------------|
| **GlitchTip** | `glitchtip/glitchtip:6` | Sentry-compatible error tracking | `https://glitchtip-web-production-8fd0.up.railway.app` |
| **Swetrix** | `swetrix/swetrix-fe:v5.3.1` + `swetrix/swetrix-api:v5.3.1` | Privacy-first web analytics | `https://swetrix-proxy-production.up.railway.app` |
| **PostgreSQL** | `postgres-ssl:18` | GlitchTip database | Internal |
| **Redis** | `redis:8.2.1` | Caching & queues (shared) | Internal |
| **ClickHouse** | `clickhouse-server:25.8-alpine` | Swetrix analytics data | Internal |

### Per-Project Onboarding (What the Workflow Does)

When a new customer project is created, the workflow calls each service's REST API to create a **project within the existing shared instance**:

**1. Create a Swetrix project**
```
POST https://swetrix-proxy-production.up.railway.app/backend/api/v1/projects
Authorization: Bearer <admin-api-key>
{
  "name": "<customer-project-name>",
  "sharePassword": "<optional>"
}
```
Response includes a `projectId`. Generate the tracking snippet:
```html
<script defer src="https://swetrix-proxy-production.up.railway.app/backend/lib/swetrix.js"></script>
<script>
  document.addEventListener("DOMContentLoaded", function() {
    swetrix.init("<projectId>");
    swetrix.trackViews();
  });
</script>
```

**2. Create a GlitchTip project**
```
POST https://glitchtip-web-production-8fd0.up.railway.app/api/0/projects/
Authorization: Bearer <admin-auth-token>
{
  "name": "<customer-project-name>",
  "organization": "<organization-slug>"
}
```
Response includes the project's DSN. Drop it into the customer's app config:
```ts
Sentry.init({
  dsn: "https://<public-key>@glitchtip-web-production-8fd0.up.railway.app/<project-id>",
  // ...
});
```

**3. Store the following on the customer project record:**
- `swetrixProjectId` — used in tracking snippet
- `glitchtipDsn` — used in Sentry init
- `trackingSnippetHtml` — full `<script>` tag for the customer to embed

### Health Checks

Run these to verify the analytics infrastructure is operational:

```bash
# HTTP-level health checks (service endpoints)
npm run check:analytics

# Railway infrastructure status (service pods)
npm run check:railway

# Both in sequence
npm run check:all
```

The analytics health check verifies:
- GlitchTip dashboard returns `200`
- Swetrix FE loads (redirect chain to `200`)
- Swetrix API `/backend/ping` returns `200`
- Swetrix API `/backend/` is reachable

The Railway infra check verifies all 7 services are in `SUCCESS` status with running replicas.

### Important Notes

- GlitchTip is Sentry SDK-compatible: just change the DSN URL — no code changes needed.
- Swetrix tracking script is cookieless and privacy-first (GDPR-compliant).
- Both services share the same Redis instance (separate namespaces).
- Registration is disabled on Swetrix — admin must create users or use API keys.
- No SMTP configured — `SMTP_MOCK=true` for Swetrix; GlitchTip runs without email.
- Railway Hobby plan (~$5-10/month) covers all services for unlimited projects.

## Important production note

This workflow uses n8n workflow static data for session state. That is okay for a first working version. Long-term, move sessions into Postgres/Supabase/your dashboard database so sessions survive workflow resets and can be searched from the UI.