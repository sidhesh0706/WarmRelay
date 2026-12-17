# WarmRelay frontend

Run from `frontend/` with Node.js 22 LTS and npm.

```powershell
npm ci
npm run dev
```

Vite serves the app at [http://localhost:5173](http://localhost:5173). To check the production bundle, run `npm run build`, stop the dev server, then run `npm run preview`.

## Local fixtures

Choose **Local fixtures** on the sign-in screen. Open separate tabs in the same browser profile and select Coordinator, Volunteer 1, and Volunteer 2. Each tab has its own identity and they share one synthetic scenario. Disable **Auto refresh** in the volunteer tabs to keep both views on the same open offer for a claim race. The coordinator can reset the browser fixture.

## AWS Cognito

Copy `.env.example` to `.env.local` if the local file is missing. It contains the public API and Cognito configuration. Choose **AWS Cognito** and enter privately shared demo credentials. Use separate browser profiles for the three AWS accounts. Coordinate live writes with Sidhesh before using the shared scenario.

A pending write survives a reload in its tab so it can be retried with the original idempotency key. After an operator resets the shared scenario, close the old tabs and start fresh sessions. See the [handover](../docs/frontend-handover.md) and [API contract](../docs/api-contract.md).
