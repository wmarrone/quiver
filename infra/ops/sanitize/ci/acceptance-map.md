# Acceptance criteria this change claims

| Criterion | Proved by                                                                            |
| --------- | ------------------------------------------------------------------------------------ |
| AC 3      | live run                                                                             |
| AC 5      | workflow contents: sanitize jobs assume only their own roles                         |
| AC 6      | live run                                                                             |
| AC 8      | sanitized-data-operations runbook and the operator-docs byte copy                    |
| AC 11     | workflow contents: no new account id, ARN, or production domain in the new workflow  |
| AC 13     | decideRelease: no image, digest mismatch, revision label                             |
| AC 14     | workflow contents: sanitize-build needs sanitize-integration                         |
| AC 15     | workflow contents: the pepper is not a GitHub secret                                 |
| AC 19     | evaluatePlan fixtures, including the scrubbed plan and the IAM diff                  |
| AC 21     | live run                                                                             |
| AC 24     | shaTagAllowed                                                                        |
| AC 26     | decideRelease: label-only, two candidates, ECR error                                 |
| AC 28     | formatGuardFailure                                                                   |
| AC 32     | live run                                                                             |
| AC 33     | decideRelease rollback fixtures                                                      |
| AC 39     | sanitize-image runs the round-trip gate; extractPack keeps its empty-report fallback |

Q13 has no acceptance criterion and no test. A release that pins while a run is live hands that clone to the new reaper's baked-in limits and may stop the run.
