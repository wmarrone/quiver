# Sanitized data

A sanitized pack is a MySQL dump of a short-lived clone of production. The clone is unlinked from patients and staff, then destroyed. The pack is what an engineer restores on a local or isolated dev box. It is not a second production database, and it is not a refresh of the test Aurora cluster.

The classification rules live in `infra/ops/sanitize/classification-map.yaml`. This page does not copy the map. Each table is `safe`, `phi`, or `delete_rows`. Phi tables hold data about a person and keep a rule for every column. Safe tables are copied as stored, except listed contact fakes, free-text fakes, nulled secrets, and remapped keys. The coverage gate does not walk a `safe` table. A new column on a safe table stops a pack when it is absent from the image's baked column list. Regenerating that list is `pnpm --filter @quiver/sanitize generate:image-schema`, and it needs the database `migration:run` just applied. A database a later step has dropped is not that input. The continuous-integration failure line is `image schema drift: run pnpm --filter @quiver/sanitize generate:image-schema and commit the result`. There is no production migration-list check before the first start. A column whose name looks like a person field, and is not an id, slug, or foreign key, is logged during the run and fails the continuous-integration schema check. An unlisted id, slug, `_id`, `_slug`, or foreign key does stop a pack, because that column would copy a production number into the pack. `key_remap` and `key_path_remap` are closed lists. The procedure to produce, fetch, and restore a pack is one page: `docs/sanitized-data-operations.md`, also served in the app under Operations. This page is the short note for someone who only consumes a pack. The sanitize run itself has no new manual step.

## Acceptable use

A pack is for the named purpose on its audit record. It is not re-shared, and it is deleted when the purpose ends. The distribution bucket expires objects after 14 days. That lifecycle is not a substitute for deleting a local copy when the purpose ends.

The pack still contains environment-bound configuration (for example vendor URLs). It is for a local or isolated dev box. Disarming those values for a shared test cluster is a separate change and is not part of this pipeline.

A pack made with `transform --local` is labelled `local`, is for synthetic data only, and is never uploaded to the pack bucket or fetched from it.

## Production Protection Barriers (BH-19-13)

Five layers stand between the job and production:

1. **SG isolation.** The clone accepts MySQL only from the sanitize task security group. That task security group is not an ingress source on the production Aurora security group.
2. **Secrets Manager Deny.** The job role is denied `GetSecretValue` on production and test secrets. The clone's inherited master password is replaced with an ephemeral password before the first connection.
3. **RDS Deny.** The job role is denied modify, delete, reboot, failover, and database connect on production and test clusters and instances. Clone writes require the `quiver:sanitize-clone` tag. Each write statement carries one kind of tag condition.
4. **DescribeDBClusters gate.** Before any connection, the job describes clusters and refuses a target that is not a tagged sanitize clone.
5. **identity probe.** The job reads `@@aurora_server_id` and requires it to equal the clone's instance id. That probe is what proves the connection is the clone. The watermark only pins later phases to that connection.

CloneGroupId is not an independent barrier.

## What a restore contains

Tables marked `delete_rows` restore as empty `CREATE TABLE` bodies. `express_session` and `rate_limit_hit` exist and have no rows. The other `delete_rows` tables (`assistant_oauth_grant`, `assistant_oauth_transaction`, `auth_otp_attempt`, `guest_verification_attempt`, `marketing_guest_otp_attempt`, `rpt_org_cohort_recompute_lock`, and `cohort_recompute_receipt`) are empty the same way. Helper tables whose names start with `_sanitize_` are not in the pack.

Consent rows are in the pack. `consent_document` is safe, and its draft title, summary, and body are scrubbed. `consent_document_version` and `consent_approval` are safe: published title, summary, body, hashes, and dates stay as stored, and the ids are remapped. `consent_served`, `consent_decision`, and `consent_withdrawal` are phi: the decision, the question id, and the content hash stay, dates stay, the client address is a fake IP, and the user agent is null. No consent table is emptied. The dump includes the ten append-only triggers, an update trigger and a delete trigger on each of the five tables. A raw update of a restored consent evidence row still fails. The job drops those triggers only on the watermarked clone, for the remap, and puts the same trigger bodies back before the dump.

`typeorm_migrations` and `typeorm_metadata` rows are in the data dump. The migration ledger is what makes a restored copy match the schema the pack was built from. The metadata table stores expression-generated column definitions, not row values.

## Login on a restored copy

Two paths, and no others:

- Impersonation of any non-Platform staff user. Non-Platform auth domains are rewritten so impersonation can sign in on a dev or test configuration.
- `restore --dev-operator` for one local Platform operator. It runs only against a local host. It sets that user's email and clears the Cognito subject.
