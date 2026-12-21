# Tuitioni · Planning Docs

Multi-institute SaaS for tracking **attendance** and **monthly fees** across batches. Target scale: ~10,000 students, 50 teachers, 200 batches.

| Doc | Contents |
|---|---|
| [01-product-vision.md](01-product-vision.md) | Goals, roles, core flows, MVP vs later |
| [02-requirements.md](02-requirements.md) | Functional and non-functional requirements, business rules |
| [03-data-model.md](03-data-model.md) | Tables, relations, status logic, tenant isolation, jobs |
| [04-architecture.md](04-architecture.md) | Stack, modules, authorization matrix, security |
| [05-api-design.md](05-api-design.md) | Draft REST endpoints per role |
| [06-roadmap.md](06-roadmap.md) | Phases, post-MVP backlog, risks |
| [07-open-questions.md](07-open-questions.md) | Decisions, assumptions, unresolved questions |
| [08-platform-billing.md](08-platform-billing.md) | Slab-based billing of institutes, super-admin console |
| [09-security-review.md](09-security-review.md) | Independent security review: findings, fixes, accepted risks, dependency audit |
| [10-performance.md](10-performance.md) | Load test at 10,000 students: results and how to re-run |
| [11-operations.md](11-operations.md) | Settings, deploying, backups and the restore drill, jobs, limits |
| [12-pilot-plan.md](12-pilot-plan.md) | Checklist and success criteria for the first 1–3 teachers |
| [13-design-guide.md](13-design-guide.md) | Phase 6: look and feel, shell, screens, shadcn components, folder structure, build order |
| [14 · Teacher app map](14-teacher-app-map.md) | One home for every screen: tabs, pages, flows, build order |
| [15 · A student in more than one tuition](15-multi-tuition-students.md) | One login, many tuitions: linking rules, switching, joining, combined view |
| [18 · UI test checklist](18-ui-test-checklist.md) | Repeatable smoke test and full manual regression by role, with demo accounts and expected results |
| [19 · Production readiness checklist](19-production-readiness.md) | Ordered tasks and verification steps for the first pilot and rollout to five institutes |

Start with 07 to confirm assumptions; those answers can change docs 01–05.
