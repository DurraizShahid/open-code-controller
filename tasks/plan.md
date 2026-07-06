# Implementation Plan: PM Quality Upgrades

## Overview
Address the 6 remaining gaps to bring the PM onboarding system closer to "best on planet" quality. Each upgrade is independent enough to implement and verify separately.

## Architecture Decisions
- All changes stay within `src/lib/pm-onboarding.ts` and `src/app/api/pm-onboarding/` — no new services
- Prompt-driven approach: most changes are additions to the FEATURE_BREAKDOWN_PROMPT or reviewer prompts
- Session-based: domain detection and cost tiers are stored in InternalSession
- Backward-compatible: existing sessions continue working without new fields

## Task List

### Task 1: Cost tiers (#6) — XS
Add a `tier` field to the prompt: "v1" (MVP depth, skip competitive research, 1-2 searches per feature) vs "v2" (full depth, 5+ searches, competitive landscape). Default to v2.

**Files:** `pm-onboarding.ts` (prompt + session field)

### Task 2: Domain-adaptive prompts (#4) — S
Detect product domain from interview (B2B SaaS, consumer, fintech, health, etc.) and adjust the research protocol and KPI emphasis accordingly. A fintech app needs more error state depth; a consumer app needs more UX state depth.

**Files:** `pm-onboarding.ts` (domain detection + prompt variation)

### Task 3: Competitive landscaping (#5) — M
Add a new prompt-driven phase before feature breakdowns: research competitors and write `docs/roadmap/competitors.md` with a comparison table covering approach, pricing, permissions, and key differentiators.

**Files:** `pm-onboarding.ts` (new prompt section + process step)

### Checkpoint 1: After Tasks 1-3
- [ ] `tsc --noEmit` passes
- [ ] Prompt reads naturally with all three additions

### Task 4: Multi-model consensus (#2) — M
Modify `reviewFeatureBreakdowns` to call the reviewer with 2 different OpenAI model configs (or temperature settings) and compare results. Only flag gaps that both reviewers agree on (consensus) or that the higher-confidence reviewer flags strongly.

**Files:** `pm-onboarding.ts` (review logic)

### Task 5: Diff-aware remediation (#3) — S
After fix prompts, compare old vs new file content to verify the specific gaps were actually addressed. If the file didn't change relevant sections, flag as "stuck" per-file instead of globally.

**Files:** `pm-onboarding.ts` (snapshot comparison logic)

### Checkpoint 2: After Tasks 4-5
- [ ] `tsc --noEmit` passes
- [ ] Review loop handles multi-model output correctly

### Task 6: Runtime verification examples (#1) — M
Add a new section to the spec format: "Verification" — for each feature, include concrete API call examples (curl or pseudo-code) that test the key behaviors described. The review checks for the presence of these examples.

**Files:** `pm-onboarding.ts` (prompt addition + structural check)

### Checkpoint 3: Complete
- [ ] All 6 tasks implemented
- [ ] `tsc --noEmit` passes
- [ ] Review endpoint returns expected response shapes

## Risks and Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
| Multi-model consensus doubles API cost | Med | Only use 2 models for review, not for initial generation. Cost tiers can turn it off for v1. |
| Domain detection may be inaccurate | Low | Default to balanced/general if uncertain. Store detected domain for human review. |
| Competitive landscape prompt adds ~30% to prompt length | Low | Stay within OpenCode's context limits by keeping competitor research as a separate phase. |

## Open Questions
- Should competitive landscape be a separate `.md` file or embedded in the feature files? **Decision: separate file** — `docs/roadmap/competitors.md`
- Should multi-model consensus always run or only for v2 tier? **Decision: only for v2 tier** — v1 uses single model for speed/cost.
