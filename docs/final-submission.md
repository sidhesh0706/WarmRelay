# WarmRelay — final submission

## A. One-line description

WarmRelay helps winter relief teams prioritize scarce blankets, adapt to changing shelter needs and protect volunteer delivery commitments through verified AWS transactions.

## B. Official submission writeup

Winter relief teams must decide where scarce blankets go, even as shelter requests change and volunteers compete for the same supplies. WarmRelay helps coordinators prioritize feasible deliveries by urgency, intake deadline and travel time. Volunteers claim offers and track them from pickup to delivery. Coordinators can revise demand, withdraw obsolete offers and recover cancelled reservations while protecting committed deliveries.

Our React application is hosted on AWS Amplify. Cognito authenticates users and supplies role claims, API Gateway and Lambda validate operations, DynamoDB commits inventory changes and retry receipts atomically, and CloudWatch records backend logs. On genuine AWS infrastructure using synthetic fixtures, we observed both outcomes of a demand-update versus volunteer-claim race and audited 19 transaction receipts across four runs.

In 500 reproducible synthetic scenarios, priority planning allocated 6,100 urgent blankets versus 5,030 with first come, first served, a 21.3% improvement for 1.5% additional estimated travel. The password-free walkthrough simulates delivery recovery, and Scenario Lab exposes the benchmark.

Sidhesh Panda built the backend, AWS deployment, allocation evaluation and verification. Suyash Kumar built the frontend, dashboards, Scenario Lab and guided experience. We used ChatGPT for planning, Codex for assisted development and verification, and Adaption Invent-a-Dataset for a separate fictional pilot. React, AWS libraries, Lucide and Fontsource are credited with their licenses in the repository.

## C. Detailed writeup

Winter relief groups often face a coordination problem before any delivery begins. Limited donations sit at different collection points, shelters have different priorities and intake deadlines, and volunteers may respond to the same offer. A shelter's need can also change while a dispatch is being organized. WarmRelay helps coordinators plan the next feasible delivery and provides a traceable workflow until handoff.

The prototype ranks ten-blanket deliveries by urgency, deadline and estimated travel. Coordinators publish offers, volunteers claim them, and the application records pickup and delivery. If a volunteer cancels before pickup, the reservation is released and a replacement can be published. When a shelter changes its demand, WarmRelay replans the route recommendations, withdraws obsolete open offers and preserves deliveries already committed.

AWS Amplify hosts the React and TypeScript interface. Amazon Cognito authenticates coordinator and volunteer roles. API Gateway forwards authenticated requests to AWS Lambda, which enforces permissions and validates allocation and delivery transitions. DynamoDB atomically commits the board and an idempotency receipt using conditional transactions, while CloudWatch records backend logs.

We tested competing demand updates and claims against deployed AWS services using synthetic fixtures. Both outcomes were observed. When the edit committed first, the obsolete claim was rejected and the recommendation shifted to another shelter. When the claim committed first, the reservation was protected and the incompatible edit was rejected. Across four synthetic AWS runs, we independently audited 19 transaction receipts and verified delivery recovery and conservation. The public evidence panel presents those recorded outcomes.

Our separate deterministic evaluation compares priority planning against first come, first served across 500 synthetic scenarios. Priority allocated 6,100 urgent blankets, compared with 5,030, a 21.3% increase for 1.5% additional estimated travel. Eligible volunteer capacity is integrated into the offline Scenario Lab optimizer, which saved 147 estimated travel minutes across nine original cases relative to truncating the optimized plan while preserving allocation. The evaluation measures proposed dispatches and estimated travel. Real shelter data and field validation remain future work.

Sidhesh Panda built the backend, priority allocator, transactional and adaptive demand logic, AWS deployment, seeded evaluation and live verification. Suyash Kumar built the React dispatch network, coordinator and volunteer dashboards, Scenario Lab, guided walkthrough and adaptive activity experience. We used OpenAI ChatGPT for planning, OpenAI Codex for assisted coding, testing, review and documentation, and Adaption Invent-a-Dataset for a separate fictional pilot. React, AWS libraries, Lucide, Fontsource and other dependencies are credited with their licenses in the repository.

Judges can explore the public password-free guided workflow, benchmark and recorded AWS evidence through the hosted application. The authenticated workspace uses the deployed AWS backend.

## D. Submission links

| Resource | URL |
| --- | --- |
| Public repository | [WarmRelay](https://github.com/sidhesh0706/WarmRelay) |
| Hosted application and recorded race panel | [WarmRelay on AWS Amplify](https://main.d1ay6pr129wze4.amplifyapp.com/) |
| Guided demo | [Password-free walkthrough](https://main.d1ay6pr129wze4.amplifyapp.com/?guide=1) |
| Scenario Lab | [500-scenario benchmark](https://main.d1ay6pr129wze4.amplifyapp.com/?lab=1) |
| Genuine AWS evidence | [Adaptive demand verification](https://github.com/sidhesh0706/WarmRelay/blob/main/docs/adaptive-demand-verification.md) |
| Architecture | [Design and transaction details](https://github.com/sidhesh0706/WarmRelay/blob/main/docs/architecture.md) |
| Methodology | [Scenario Lab evaluation](https://github.com/sidhesh0706/WarmRelay/blob/main/docs/scenario-lab.md) |
| Team, AI disclosure and licenses | [Credits](https://github.com/sidhesh0706/WarmRelay/blob/main/docs/credits.md) |
| YouTube demo | [WarmRelay - Winter Hacks 2026](https://youtu.be/e4bL3H8PRMg) |

The [official rules](https://www.wemakedevs.org/aws/winter/rules) require a public repository, a short writeup and a YouTube demo under three minutes. According to the [event schedule](https://www.wemakedevs.org/aws/winter), submit by the end of 20 December 2026 (IST). The public rules give no numeric writeup limit. Check the authenticated form for any field limit. Follow the [submission checklist](submission-checklist.md) and [recording narrative](submission-narrative.md).
