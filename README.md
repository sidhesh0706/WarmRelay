# WarmRelay

Winter relief coordination for collection points, shelters, and volunteer deliveries.

The prototype focuses on priority-based allocation, atomic AWS DynamoDB claims, and cancellation recovery for a synthetic ten-blanket shipment.

- Sidhesh owns the Python backend, AWS infrastructure, and integration tests.
- Suyash owns `frontend/`, the browser flow, and the demo recording.
- Both work from the [API contract](docs/api-contract.md).

AWS × WeMakeDevs Winter Hacks, December 17–20, 2026. Implementation started on December 17.

## Backend design

```mermaid
flowchart LR
    Browser[Coordinator and volunteer browser] -->|Sign in| Cognito[Cognito user pool]
    Browser -->|JWT + request| Gateway[API Gateway HTTP API]
    Gateway --> Lambda[Python Lambda]
    Lambda -->|Consistent read| Table[(DynamoDB)]
    Lambda -->|Atomic state and receipt transaction| Table
    Lambda --> Logs[CloudWatch Logs]
```

The deterministic allocator filters out short-stock hubs, satisfied shelters, and destinations whose intake cutoff cannot be met. It then ranks feasible offers by priority, intake cutoff, estimated minutes, and stable identifiers. A comparison reruns the allocation for the same initial scenario using first-come-first-served. The scenario uses a fixed synthetic clock and a supplied travel matrix, so its demonstration remains reproducible after the event.

The small scenario's inventory, demand, and runs form a single strongly consistent DynamoDB snapshot. Each mutation compares the snapshot revision and atomically writes the new snapshot plus an immutable operation receipt. Competing requests that lose the transaction re-read and re-evaluate the current snapshot. A receipt binds an operation key to its actor, request fingerprint, response, and revision. Real-time state is authoritative in DynamoDB. This aggregate is intentionally bounded to the demo, and a larger deployment would partition inventory and runs across independently contended records.

## Local development and deployment

Requirements: Python 3.13, AWS CLI v2, SAM CLI, and an AWS profile with permissions to deploy the stack. The Lambda is a ZIP package, so Docker is optional for the build.

```powershell
python -m unittest discover -s tests -v
sam validate --lint --region ap-south-1 --profile warmrelay
sam build
sam deploy --stack-name warmrelay-dev --region ap-south-1 --profile warmrelay --resolve-s3 --capabilities CAPABILITY_IAM
```

For operator scripts, install the pinned SDK in a development virtual environment with `pip install -r backend/requirements.txt`. Seed the synthetic state and create the three private Cognito demo accounts. Specify a credentials file outside the repository, in the operator's private user directory. The script prints the public API and Cognito app settings, while passwords stay in the local file.

```powershell
python -m scripts.setup_demo --credentials-file "$env:USERPROFILE\WarmRelay-private\demo-accounts.json"
python -m scripts.check_live --credentials-file "$env:USERPROFILE\WarmRelay-private\demo-accounts.json"
```

The live check needs a freshly seeded scenario and uses three real Cognito sign-ins, a two-thread HTTP claim race, a replay, authorization failures, cancellation, and replacement delivery. Coordinate with any active demo users before resetting the scenario with `scripts.setup_demo --reset`. Reset rotates the scenario generation so old operation receipts cannot affect the fresh demo. User registration is administrator-only.

For local browser integration use `http://localhost:5173` or `http://127.0.0.1:5173`; set the API base URL and Cognito public app settings in the frontend. Add the deployed frontend origin to the stack's `FrontendOrigins` parameter when hosting is ready.
